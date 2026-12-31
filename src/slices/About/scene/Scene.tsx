import * as THREE from "three";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  Suspense,
  useState,
  useCallback,
} from "react";
import { ThreeElements, useFrame, useThree } from "@react-three/fiber";
import SceneErrorBoundary from "@/app/components/SceneErrorBoundary";
import { BREAKPOINTS, useBreakpoints } from "@/app/hooks/breakpoints";
import { useCoarsePointer } from "@/app/hooks/pointer";
import Head, { FACE_HOME, FacePictures } from "./Head";
import Title from "./Title";
import { readFaceSlot } from "./faceSlot";
import { aboutExitProgress } from "./aboutExit";
import { publishBackdrop } from "@/app/helpers/backdrop";
import {
  terrainCutChunk,
  terrainCutUniforms,
} from "@/slices/Hero/scene-core/terrainField";
import { useScrollY } from "@/app/hooks/ScrollY";
import {
  ABOUT_EXIT_LIFT,
  ABOUT_POSE,
  FOV,
  poseFrame,
} from "@/app/components/poses";
import { smoothstep } from "@/slices/Works/scene-core/path";
import {
  worksFlightVh,
  worksHandoverVh,
  worksProgress,
} from "@/slices/Works/scene/worksScroll";
import {
  aboutGridLiftCells,
  TUNNEL,
  WALL_DEPTH,
  WALL_Z,
  wallCell,
  wallColumnCount,
  wallColumns,
  wallRows,
  worksOverlapVh,
} from "@/slices/Works/scene-core/presets";
import AfterIntro from "@/app/loading/AfterIntro";
import GpuHold from "@/app/loading/gpuHold";
import Pending from "@/app/loading/Pending";

type LinePosition = {
  x: number;
  y: number;
};

/**
 * A radial falloff applied to the grid's own alpha, so the lines don't just
 * stop dead at the ends of their span.
 *
 * It lives on the lines rather than on a black plane laid over them, which is
 * the other way to get the same picture. Masking at the source is exact — the
 * falloff is on the thing being faded, not on whatever happens to sit in front
 * of it — it can't be undone by transparency sort order, and it leaves the
 * backdrop behind free for anything else. A wash could only ever paint over
 * that too.
 *
 * Measured in world units, because the ellipse is a *screen* measurement: see
 * {@link poseFrame} for how the two are bridged.
 */
type RadialMask = {
  /** world x/y the ellipse is centred on */
  center: [number, number];
  /** the ellipse's half-width and half-height, in world units */
  radius: [number, number];
  /**
   * Where the fade starts and finishes, as fractions of the ellipse. A ramp
   * run across the whole of it (0 -> 1) spends nearly all its range out at the
   * margins where the lines are already at full strength, so the visible part
   * of the grid barely moves; pulling the stops in concentrates the whole
   * falloff into a band you can actually see.
   */
  stops?: [number, number];
};

type LinesProps = {
  lines: LinePosition[];
  span: number; // height if vertical, width if horizontal
  mask: RadialMask;
  orientation?: "vertical" | "horizontal";
  /**
   * Line width, or `[start, end]` to have it walked from one to the other
   * across the exit — on the same `exit` the opacity is, so the grid arrives
   * at the wall's width on the frame the wall takes it over.
   */
  thickness?: number | [number, number];
  /**
   * Run each line's top up to the hero ground's cut wherever the cut is higher
   * — verticals only. See {@link LINE_VERTEX}.
   */
  toCut?: boolean;
  z?: number;
  color?: THREE.ColorRepresentation;
  /**
   * How opaque the lines are at each end of the mask's falloff, as
   * `[centre, edges]`. Neither end is special — swapping the two is what
   * inverts the effect, so it replaces the old "which end is solid" flag
   * rather than sitting alongside it. Holding the centre a little above zero
   * leaves a ghost of the grid there instead of a hole.
   */
  opacity?: [number, number];
  /**
   * How far through the section's exit the scene is, 0 to 1 — see the exit in
   * <Scene />, which is what writes it.
   *
   * A uniform object rather than a number, shared by both grids: the exit is
   * read every frame off a scroll React never sees, and handing it over this
   * way keeps it that way. Setting `.value` is the entire update.
   */
  exit: { value: number };
  /**
   * The flat alpha the grid arrives at when `exit` reaches 1 — see
   * {@link GRID_EXIT_OPACITY}, which is the one this is set from.
   */
  exitOpacity: number;
  /**
   * Whether this grid is still the one carrying the wall, 1 to 0 — see
   * {@link handover}. A uniform object for `exit`'s reason: it is written
   * every frame off a scroll React never sees.
   */
  live: { value: number };
} & Omit<ThreeElements["instancedMesh"], "args">;

/**
 * World position is the one thing the mask needs and the only reason this
 * isn't a MeshBasicMaterial. Three declares `instanceMatrix` and defines
 * USE_INSTANCING for any non-raw shader drawn by an InstancedMesh, but a
 * hand-written vertex shader still has to apply it.
 *
 * The columns' tops come up to the hero ground's cut, too. The cut is where
 * the terrain stops at the wall, and on a wide, short window the bowl and the
 * edge ridges lift it above the backdrop's top edge out at the sides. The hero
 * fills the gap between with the cut's own face (see `terrainCurtainVertex`),
 * black like the plane. A column that stopped at the plane would end in the
 * middle of it, on that side only, since the ridges aren't symmetric and the
 * pointer sway opens one side more. The cut moves with the ground's scroll,
 * so it's worked out here every frame from the terrain's own uniforms.
 */
const LINE_VERTEX = /* glsl */ `
  // x at the start of the exit, y at its end
  uniform vec2 uThickness;
  // 1 on the axis the line is thin along, 0 on the one it runs along
  uniform vec2 uAcross;
  uniform float uExit;
  // 1 to run the top of the line up to the ground's cut — see LinesProps
  uniform float uToCut;

  varying vec2 vWorld;

${terrainCutChunk}

  void main() {
    // the geometry is a unit wide, so this is the width outright
    float width = mix(uThickness.x, uThickness.y, uExit);
    vec4 local = vec4(position.xy * mix(vec2(1.0), vec2(width), uAcross), position.z, 1.0);

    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
    #endif

    vec4 world = modelMatrix * local;

    // the line's top end, while there's a ground for it to meet
    if (uToCut > 0.5 && uCutLive > 0.5 && position.y > 0.0) {
      world.y = max(world.y, uCutOrigin + terrainCutHeight(world.x));
    }

    vWorld = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const LINE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  // x at the centre of the falloff, y at its edges
  uniform vec2 uOpacity;
  uniform vec2 uCenter;
  uniform vec2 uRadius;
  uniform vec2 uStops;
  uniform float uExit;
  uniform float uExitOpacity;
  uniform float uLive;

  varying vec2 vWorld;

  void main() {
    // an ellipse inscribed in the viewport: 0 at the centre and 1 on all four
    // edges whatever the aspect is
    float d = length((vWorld - uCenter) / uRadius);

    // smoothstep rather than the raw distance: it clamps at both ends, so the
    // parts of a line that run off screen stay pinned at full strength, and it
    // eases in and out instead of kinking where the ramp starts
    float t = smoothstep(uStops.x, uStops.y, d);

    float alpha = mix(uOpacity.x, uOpacity.y, t);

    // The exit, in one mix, because the two halves of it are the same move.
    // The vignette is anchored to the screen while the lines rise through it,
    // so once the section is moving that hole in the middle stops reading as
    // depth and starts reading as a mark on the glass — a still shape over
    // travelling content. Both ends of the falloff are walked onto a single
    // value as the lift runs, which is what takes the mask off; that the value
    // is a level of its own is what carries the grid up to (or down to) it on
    // the way. So the grid leaves the top of the screen even, at whatever
    // uExitOpacity is set to.
    alpha = mix(alpha, uExitOpacity, uExit);

    // And then out altogether, once the wall itself is drawing this lattice —
    // see {@link handover}. Two copies of one grid is one grid too many, and
    // the copy that has to go is the one with edges.
    gl_FragColor = vec4(uColor, alpha * uLive);
  }
`;

function Lines({
  lines,
  span,
  mask,
  orientation = "vertical",
  thickness = 0.02,
  toCut = false,
  z = 0.001,
  color = "white",
  opacity = [0, 0.05],
  exit,
  exitOpacity,
  live,
  ...props
}: LinesProps) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // `mask` only changes on resize, so this is nowhere near per-frame work
  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color(color) },
      uOpacity: { value: new THREE.Vector2(...opacity) },
      uCenter: { value: new THREE.Vector2(...mask.center) },
      uRadius: { value: new THREE.Vector2(...mask.radius) },
      uStops: { value: new THREE.Vector2(...(mask.stops ?? [0, 1])) },
      uExit: exit,
      uExitOpacity: { value: exitOpacity },
      uLive: live,
      uThickness: {
        value: new THREE.Vector2(
          ...(typeof thickness === "number"
            ? [thickness, thickness]
            : thickness),
        ),
      },
      uAcross: {
        value:
          orientation === "vertical"
            ? new THREE.Vector2(1, 0)
            : new THREE.Vector2(0, 1),
      },
      // shared objects, written by <Terrain /> every frame
      ...terrainCutUniforms,
      uToCut: { value: toCut ? 1 : 0 },
    }),
    [
      color,
      opacity,
      mask,
      exit,
      exitOpacity,
      live,
      thickness,
      orientation,
      toCut,
    ],
  );

  // Through the constructor, not the `uniforms` prop: R3F copies what that prop
  // is given (since 9.6), and `uExit`, `uLive` and the terrain's cut are shared
  // objects that somebody else writes to.
  const materialArgs = useMemo(
    (): [THREE.ShaderMaterialParameters] => [{ uniforms }],
    [uniforms],
  );

  // a unit across — the shader sets the width, see uThickness
  const geoArgs: [number, number] =
    orientation === "vertical" ? [1, span] : [span, 1];

  useLayoutEffect(() => {
    if (!ref.current) return;

    lines.forEach(({ x, y }, i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      ref.current.setMatrixAt(i, dummy.matrix);
    });

    ref.current.instanceMatrix.needsUpdate = true;
  }, [lines, z, dummy]);

  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, lines.length]}
      {...props}
    >
      <planeGeometry args={geoArgs} />
      <shaderMaterial
        args={materialArgs}
        vertexShader={LINE_VERTEX}
        fragmentShader={LINE_FRAGMENT}
        transparent
        // The wall these are ruled on carries its own lines a tenth of a unit
        // behind them — see {@link WALL_Z} — and a transparent line that wrote
        // depth would reject every one of those along its whole length.
        depthWrite={false}
      />
    </instancedMesh>
  );
}
// --- NEW: curved plane geometry (U-curve along TOP edge) ---
/**
 * Returns the mesh geometry *and* the shape's outline, both off the same
 * `THREE.Shape`. The hero's DOM overlays clip themselves against that outline,
 * so taking it from here rather than rebuilding it from the numbers is what
 * keeps the mask and the plane from drifting apart.
 */
function useUCurvePlane(
  width: number,
  height: number,
  curveDepth: number, // how far down the U dips at center
  segments = 64, // curve smoothness
  reach = width / 2, // half the plane's full width; flat past the U
) {
  return useMemo(() => {
    const w = width;
    const h = height;

    const left = -w / 2;
    const right = w / 2;
    const bottom = -h / 2;
    const top = h / 2;
    const outer = Math.max(reach, right);

    // Clamp so you don't invert the shape accidentally
    const d = THREE.MathUtils.clamp(curveDepth, 0, h * 0.95);

    const shape = new THREE.Shape();

    // Start bottom-left, go clockwise. The shoulders out to `outer` are flat
    // at the corners' height; with no reach past the U they collapse to nothing
    // and the shape is the plain U it always was.
    shape.moveTo(-outer, bottom);
    shape.lineTo(outer, bottom);
    shape.lineTo(outer, top);
    if (outer > right) shape.lineTo(right, top);

    // Top edge: go from (right, top) to (left, top) with a U dip
    // Using a cubic Bezier where both control points are lower than the top.
    const cx1 = right - w * 0.25;
    const cy1 = top - d;
    const cx2 = left + w * 0.25;
    const cy2 = top - d;
    shape.bezierCurveTo(cx1, cy1, cx2, cy2, left, top);

    if (outer > right) shape.lineTo(-outer, top);
    shape.lineTo(-outer, bottom);
    shape.closePath();

    const geometry = new THREE.ShapeGeometry(shape, segments);

    // Optional: give it plane-like UVs (helps if you later use textures)
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox!;
    const size = new THREE.Vector2(bb.max.x - bb.min.x, bb.max.y - bb.min.y);
    const uv: number[] = [];
    const pos = geometry.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.push((x - bb.min.x) / size.x, (y - bb.min.y) / size.y);
    }
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));

    // `closePath` leaves the start point repeated at the end; drop it, the
    // consumers close the loop themselves
    const outline = shape.getPoints(24);
    if (outline.length > 1 && outline[outline.length - 1].equals(outline[0])) {
      outline.pop();
    }

    return { geometry, outline };
  }, [width, height, curveDepth, segments, reach]);
}

/**
 * How far the plane's top edge has dipped by the time it reaches `x`.
 *
 * The same cubic {@link useUCurvePlane} cuts the shape with, asked the other
 * way round: the curve is written in `t` and the grid wants the depth at a
 * given x. x(t) runs monotonically from one side to the other, so a bisection
 * inverts it exactly; the y half collapses to `3 * d * t * (1 - t)`, both
 * control points being the same depth down.
 */
function topEdgeDip(x: number, width: number, depth: number) {
  // out on the flat shoulders — see {@link PLANE_REACH}
  if (Math.abs(x) >= width / 2) return 0;

  let lo = 0;
  let hi = 1;

  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2;
    const u = 1 - t;
    const at =
      width *
      (0.5 * u * u * u + 0.75 * u * u * t - 0.75 * u * t * t - 0.5 * t * t * t);

    if (at > x) lo = t;
    else hi = t;
  }

  const t = (lo + hi) / 2;
  return 3 * depth * t * (1 - t);
}

/**
 * How far behind the wall the black plane hangs.
 *
 * The depth is not this section's to pick any more: the grid is ruled on the
 * Works tunnel's opening wall — see {@link WALL_Z}, where the reasoning is —
 * and the backdrop is what stands behind it. It has to stand *clear* of it,
 * because two opaque coplanar planes z-fight across the whole screen the moment
 * the tunnel is drawn. Ten units is invisible at this distance and settles it.
 *
 * For the flat wall, that is. It settles nothing at all for a wall that has
 * started to turn, which swings back through ten units of clearance almost at
 * once — so the plane is retired rather than merely offset, on the frame the
 * flight takes the wall over. See the backdrop's line in the frame loop.
 */
const BACKDROP_BEHIND = 10;

/** depth the backdrop plane sits at */
const BACKDROP_Z = WALL_Z - BACKDROP_BEHIND;

/** how far in front of the wall the grid sits, clear of z-fighting */
const GRID_OFFSET = 0.1;

/** the backdrop plane's span, and how deep its top edge dips at the centre */
const PLANE_W = 2000;
const PLANE_H = 2000;
const PLANE_CURVE = 60;

/**
 * How far the plane reaches either side of centre, past the {@link PLANE_W} the
 * U is cut across. Beyond the U it carries on flat at the corners' height.
 *
 * 2000 units is narrower than the screen at this depth once the viewport is
 * wider than about 2.3:1. On a short desktop window or a 21:9 monitor, the hero
 * showed down both sides of About — its terrain in the 3D, its headline in the
 * DOM, which clips itself to this outline — and the grid stopped short of the
 * edges. The U stays 2000 across, so nothing narrower than that moves.
 *
 * Out to the tunnel wall's own half-width, because this is that wall (see
 * {@link WALL_Z}). Past it there are no columns left to rule, and it already
 * covers a viewport of about 8.5:1.
 */
const PLANE_REACH = Math.max(PLANE_W / 2, Math.PI * WALL_DEPTH);

/**
 * World y of the plane's top corners, below `md` and from `md` up. The curve
 * dips {@link PLANE_CURVE} below this at the centre.
 */
const PLANE_TOP = { base: -205, md: -5 };

/**
 * How far the About column starts above the hero's foot between `md` and
 * `lg`, in vh. It is {@link PLANE_TOP}'s `md` step measured on screen at the
 * plane's depth, so it is about 23.
 *
 * The step is the hero's and has to stay at `md`. The hero group drops 250
 * units below `md` (see ../../Hero/scene/Scene), and the edge drops with it to
 * keep covering the ground. Below `md` the edge leaves the hero's ground
 * hidden. From `md` up it would show the ground's underside as a band above the
 * black. The column only splits at `lg`, though. From `lg` up the giant
 * <Title /> fills the band the higher edge opens above the copy. Between the
 * two, on an iPad in portrait, nothing does: the edge cleared the screen two
 * fifths ahead of the headline, against about a sixth on a phone. So that range
 * moves the column instead of the edge, and by exactly the edge's step, which
 * leaves the headline the same distance behind the edge as on a phone.
 *
 * Vertical-only, because the fov is: the step is the same share of the screen
 * at any aspect, so a vh figure is the whole of it.
 */
export const PLANE_LEAD_MD_VH =
  ((PLANE_TOP.md - PLANE_TOP.base) /
    poseFrame(ABOUT_POSE, FOV, 1, BACKDROP_Z).height) *
  100;

/**
 * The grid's alpha at each end of the falloff, `[centre, edges]`.
 *
 * This pair is the entire range the effect has to work in, so it's worth
 * spending: the two numbers being close together is what makes a falloff read
 * as nothing at all, especially under a Noise pass running at 0.4. Reverse
 * them to fade the grid out into the margins instead of into the middle.
 */
const GRID_OPACITY: [number, number] = [0, 0.03];

/**
 * Where the fade runs, as fractions of the viewport ellipse: nothing at all
 * until a quarter of the way out, all of it done by three quarters. That keeps
 * the transition inside the part of the screen you're looking at instead of
 * spreading it out to the corners.
 */
const GRID_FADE: [number, number] = [0.65, 1];

/**
 * The flat alpha the grid lands on once the section has fully left, reached
 * over the same screen the lift takes.
 *
 * It used to be the knob here. It isn't one any more, and it can't be: the grid
 * does not end when the section does — the Works tunnel's wall carries the same
 * lattice on the same plane, see {@link WALL_Z} — so this is that wall's own
 * level, read off it. Set the two apart and the background changes brightness
 * on the frame the flight takes it over, which is the one thing the whole
 * arrangement exists to avoid. The knob moved with it: it is TUNNEL.level.
 *
 * One number and not a pair, because the falloff is the other thing the exit is
 * spending: both ends of {@link GRID_OPACITY} converge here as it runs, so the
 * grid goes out the top of the screen even, with the vignette gone. Which end
 * of GRID_OPACITY it lands against is still the character of the move — above
 * the edge figure (0.07) the grid comes up out of the vignette as it leaves, at
 * it the mask simply dissolves at the strength it already had.
 */
const GRID_EXIT_OPACITY = TUNNEL.level;

/**
 * The grid's line width, `[start, end]` of the exit: a touch heavier while it
 * is the section's backdrop, and down to the wall's own by the time the wall
 * takes it over — see {@link handover}.
 */
const GRID_THICKNESS: [number, number] = [1.5, 1];

/**
 * The plane the face is authored on, as a plane the pointer maths can hit.
 * `n dot p + c = 0` with n = +Z solves to `p.z = -c`, so the constant is the
 * depth negated.
 */
const facePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -FACE_HOME.z);

/**
 * How far the whole scene rises as the section leaves.
 *
 * One screen at the face's depth, so that what the exit spends is one screen
 * *for the head* — which sends it up the page at exactly the rate the column
 * beside it goes. The figure itself is worked out in {@link ABOUT_EXIT_LIFT},
 * which is shared: the Works section starts its flight at the speed this ends
 * on, because the two sections are moving the same wall.
 *
 * The whole group moves rather than the camera, and the two are the same
 * picture: the camera holds ABOUT_POSE looking straight down -Z, so translating
 * everything up by `d` and dropping the camera by `d` put every pixel in the
 * same place. What differs is what else is in the frame. The camera is shared
 * with the section below, which has its own geometry and no reason to be looked
 * at from lower down; the group is this section's alone.
 *
 * A rigid translation, so the depths sort themselves out: a share of the screen
 * is a *smaller* distance the nearer a thing is to the camera, so the same
 * world units the face spends crossing one screen carry the grid and the
 * backdrop 800 units behind it about two thirds of one. The scene comes apart
 * with depth as it goes, which is the parallax a camera move has and a page
 * scrolling away does not — and it is why the head, not the grid, is the piece
 * the figure is taken at. It is the one the column is built around.
 */
const exitLift = ABOUT_EXIT_LIFT;

/**
 * How much of its authored size the face keeps between `lg` and `xl`, where
 * the copy column beside it is at its narrowest — see the placement in
 * `useFrame`.
 */
const LG_FACE_SCALE = 0.8;

/**
 * How far above its authored spot the face sits from `lg` up, in world units.
 * Below `lg` the #head-target box places it instead, so this doesn't apply.
 */
const FACE_LIFT = 25;

/**
 * How big the face is below `lg`, as a share of the authored face, scaled
 * about FACE_HOME (at 1 it covers ~88% of the viewport height). Only its size:
 * where it sits on the page comes from the #head-target box in
 * <AboutContent />. See the placement in `useFrame`.
 */
const MOBILE_FACE_SCALE = 0.635;

/**
 * The viewport aspect the `lg`-and-up placement is authored at, and the widest
 * the face is ever allowed to be relative to the screen.
 *
 * The camera's fov is vertical and the face sits at a fixed depth, so at a
 * fixed scale it covers a fixed share of the viewport's *height* — about 88% —
 * whatever shape the window is. The copy around it is placed the other way
 * round: everything in <AboutContent /> is positioned in percentages of the
 * layer's width. On a 16:10 window those two agree, and the face stops a few
 * pixels short of the column at 64.8%. Stand the same window on its end — an
 * iPad Pro in portrait is 0.75 — and the height the face is claiming buys it
 * far more of the width than the layout left for it, so it grows straight
 * across the description.
 *
 * So below this aspect the face is scaled by however much narrower the window
 * is, which holds its *width* share at what it is here instead of its height
 * share. 16:10 rather than 16:9 because it's the shallower of the two shapes
 * the section is actually laid out in, and the cap has to leave both alone.
 */
const FACE_FIT_ASPECT = 16 / 10;

const faceRay = new THREE.Raycaster();
const faceNdc = new THREE.Vector2();
const slotMid = new THREE.Vector3();

/**
 * Where a point on the screen lands on {@link facePlane}, written into `out`.
 *
 * A ray through the live camera rather than a formula off the fov, because the
 * camera is only square-on to the plane at the rest pose: it is still pitching
 * on its way into the section, and the parallax rig sways it about at `md` and
 * up. A ray is right in every one of those states, which is what keeps the face
 * *in* its hole rather than near it.
 */
function screenToFacePlane(
  x: number,
  y: number,
  camera: THREE.Camera,
  width: number,
  height: number,
  out: THREE.Vector3,
) {
  faceNdc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
  faceRay.setFromCamera(faceNdc, camera);

  return faceRay.ray.intersectPlane(facePlane, out);
}

export default function Scene() {
  const { up } = useBreakpoints(BREAKPOINTS, { clientOnly: true });
  const coarsePointer = useCoarsePointer();
  const root = useRef<THREE.Group | null>(null);
  const grid = useRef<THREE.Group | null>(null);
  const head = useRef<THREE.Group | null>(null);
  // the page's scroll this frame, read once Lenis has moved the page — the
  // offset the column the head is fitted into is painted at
  const { scrollY } = useScrollY();

  /**
   * The exit progress the two grids are drawn through — see the `exit` prop.
   * Written in the frame loop right beside the lift it is taken from, so the
   * fade and the movement can't end up a frame apart.
   */
  const gridExit = useMemo(() => ({ value: 0 }), []);

  /**
   * And whether it is still the grid being looked at, or the wall is — see
   * {@link handover}. Written in the same place and for the same reason.
   */
  const gridLive = useMemo(() => ({ value: 1 }), []);

  /**
   * How long the handover gets, in vh of the flight below.
   *
   * From the frame that flight starts, the tunnel draws this same lattice on
   * this same plane — so this grid is a second copy of it, and a copy that
   * stops at the edges of the plane where the wall carries on. Left
   * drawn, that edge sweeps up the screen as the camera falls, which is a seam
   * in a surface that is supposed to be continuous. So it goes out over the
   * opening instead, while the wall's own copy comes up in its place.
   *
   * The figure is `wallHandoverVh`'s and not this file's, because the other
   * half of the fade is run off it too — ../../Works/scene/Scene brings the
   * tunnel's grid up over exactly this window. Two windows that disagree are a
   * brightness step in the middle of the handover, which is the thing being
   * hidden.
   *
   * Zero is a real answer and the arithmetic below takes it. A preset whose
   * wall is shorter than half a frame has no flat surface to hand anything
   * across, so everything of this section's that is drawn on that plane has to
   * go on the frame the flight starts rather than over a screen that isn't
   * there — and `flown <= 0` being checked first is what keeps that a hand over
   * rather than a divide by zero. The preset warns about it in development;
   * there is nothing this side can do about it.
   *
   * Read every frame from the section below rather than worked out here once:
   * this figure, and the length of flight it is quoted against, both depend on
   * how many works Prismic sent, which only that section knows. It publishes
   * them through ../../Works/scene/worksScroll, beside its position.
   */
  const handover = worksHandoverVh;

  const [grabbing, setGrabbing] = useState<null | "head" | "eyes" | "mouth">(
    null,
  );
  const timeRef = useRef(0);
  const shouldFloat = useRef(true);

  const { geometry: planeGeo, outline: planeOutline } = useUCurvePlane(
    PLANE_W,
    PLANE_H,
    PLANE_CURVE, // 👈 increase/decrease this for a deeper/shallower U
    96, // 👈 smoothness
    PLANE_REACH,
  );

  const planePos = useMemo<[number, number, number]>(
    () => [
      0,
      (up.md ? PLANE_TOP.md : PLANE_TOP.base) - PLANE_H / 2,
      BACKDROP_Z,
    ],
    [up.md],
  );

  /**
   * How many columns the wall is ruled into: the tunnel's own count, because
   * this grid is that wall. Fixed, and fixed by something neither section
   * owns — see {@link wallColumnCount}, where the hero's ground turns out to
   * have the casting vote.
   */
  const columns = wallColumnCount();

  /**
   * The verticals.
   *
   * Their x is the wall's rather than a table of this section's, so what the
   * flight opens on is the grid already on screen instead of a second one laid
   * over it — see {@link WALL_Z}. Where each line *hangs from* is still this
   * section's: the tops are set on the U the plane is cut with, so the grid
   * ends along that curve rather than straight across it.
   */
  const lines = useMemo(
    () =>
      wallColumns(columns, PLANE_REACH).map((x) => ({
        x,
        y: planePos[1] - topEdgeDip(x, PLANE_W, PLANE_CURVE),
      })),
    [columns, planePos],
  );

  /**
   * And the rows, which are the wall's rings. In world y, not against the
   * plane: the plane drops at `md` and the tunnel does not, and a grid that
   * went with it would be off the rings by that much.
   *
   * One row further down than the plane's own bottom edge, because the section
   * rises a screen as it leaves (see {@link exitLift}) and the grid rises
   * with it — that last row is the one that comes up into the empty band the
   * lift would otherwise open at the foot of the screen.
   *
   * And at the top, one row *short* of it. A row is a single bar right across
   * the plane and has no curve of its own to follow, so the U leaves a band
   * between its corners and its deepest point where a row is on the surface at
   * the ends and off it everywhere else — and a row that has run off the black
   * is a hairline drawn straight across the hero. Only the rows that clear the
   * dip at the centre can be drawn at all, which is what this asks for. The
   * cost is a top cell about four fifths taller than the rest, on a lattice
   * whose verticals already end on the curve; the alternative is a line in the
   * sky. Whether it bites at all is luck — the rings are the tunnel's and fall
   * where they fall, so whether one lands in that band is not anything either
   * side chose. At 37 columns it does, by two and a half units.
   */
  const hLines = useMemo(() => {
    const cell = wallCell(columns);

    return wallRows(
      columns,
      planePos[1] - PLANE_H / 2 - cell,
      planePos[1] + PLANE_H / 2 - topEdgeDip(0, PLANE_W, PLANE_CURVE),
    ).map((y) => ({ x: 0, y }));
  }, [columns, planePos]);

  const size = useThree((s) => s.size);
  const fov = useThree((s) => (s.camera as THREE.PerspectiveCamera).fov);

  /** see {@link FACE_FIT_ASPECT} — 1 on anything as wide as the design */
  const faceFit = useMemo(
    () => Math.min(1, size.width / size.height / FACE_FIT_ASPECT),
    [size.width, size.height],
  );

  /**
   * How far the *grid* rises over that same screen: the lift, snapped to a
   * whole number of cells.
   *
   * Snapped because the lattice has to still be the wall's on the frame the
   * flight takes it over. The grid is the only part of the scene the tunnel
   * also draws, and a rise of any old distance leaves its rows a fraction of a
   * cell off the rings — and a grid a fraction of a cell out is not one grid
   * slightly wrong, it is two grids. What the rounding costs is the difference
   * between the lift and the nearest whole number of cells: 33 world units,
   * around a thirtieth of a screen at this depth. Nobody can read that as the
   * background having risen the wrong distance. Two grids they can read.
   */
  const gridLift = useMemo(
    () => aboutGridLiftCells() * wallCell(columns),
    [columns],
  );

  /**
   * How far through the exit the flight takes over: short of the end by the
   * whole cells {@link worksOverlapVh} hands to it. With one of three, two
   * thirds of the way through, which is where the grid has risen exactly two
   * cells and is on the wall's lattice.
   *
   * Everything this section moves stops here and the camera's fall does the
   * rest — see the exit in the frame loop. 1 when nothing is handed over,
   * which is the exit running out on the frame the flight starts.
   */
  const exitAtFlight = useMemo(() => 1 - worksOverlapVh() / 100, []);

  /**
   * The falloff the grid is drawn through: an ellipse inscribed in the
   * viewport, sized at the grid's own depth so it tracks the screen edges
   * rather than the backdrop's arbitrary 2000-unit span. Resize work only.
   *
   * The pose's frustum and not the group's own position, so the vignette stays
   * where the *screen* is while the grid rises through it as the section leaves
   * — a falloff that travelled with the lift would be no falloff at all.
   *
   * Which is the same reason it doesn't survive the lift: being pinned to the
   * screen is exactly what makes it wrong once the scene is moving, so the
   * shader retires it over that screen. See LINE_FRAGMENT.
   */
  const gridMask = useMemo(() => {
    const frame = poseFrame(
      ABOUT_POSE,
      fov,
      size.width / size.height,
      WALL_Z + GRID_OFFSET,
    );

    return {
      center: frame.center,
      radius: [frame.width / 2, frame.height / 2] as [number, number],
      stops: GRID_FADE,
    };
  }, [fov, size.width, size.height]);

  // The plane is the only thing in the page that can occlude the hero's DOM
  // overlays, so publish where it is. Once is enough: the only thing that ever
  // moves it is the exit above, and by then the overlays reading this are three
  // sections up the page and have nothing left to hide behind.
  const plane = useRef<THREE.Mesh>(null);

  useLayoutEffect(() => {
    const mesh = plane.current;
    if (!mesh) return;

    mesh.updateWorldMatrix(true, false);
    publishBackdrop(
      planeOutline.map((p) =>
        new THREE.Vector3(p.x, p.y, 0).applyMatrix4(mesh.matrixWorld),
      ),
    );

    return () => publishBackdrop(null);
  }, [planeOutline, planePos]);

  useFrame((state, delta) => {
    // ── The exit ───────────────────────────────────────────────────────────
    //
    // The last screen of the section, where <AboutContent /> rides the wheel
    // off the top of the page — see ./aboutExit,
    // which is where the moment is decided, and {@link exitLift} for how far
    // this goes in that time. Set before the early return below, so the scene
    // still leaves on a frame where the head has not mounted.
    //
    // Every breakpoint, and the window is the same one at all of them: the last
    // screen before the section's foot leaves the top. Below `lg` that is not
    // the arbitrary choice it might look like, because down there the foot is
    // the meta list plus the clearance under it — so the window opens within
    // a nav's height of the moment the last block is fully on screen, which is
    // what the composition would ask for if it were asked. It has to be this
    // window and not that moment, though: the tunnel below launches at exactly
    // {@link exitLift} per screen so the background does not change pace on the
    // frame it takes over (see `slow` in ../../Works/scene-core/presets), and
    // only a lift that ends *on* the handover is going that speed when it gets
    // there. Cue it earlier and the background is standing still again by then.
    //
    // What differs below `lg` is what moves, not when. Up here the whole scene
    // goes, head included, because the section is one screen that is now
    // scrolling away and the head is part of the composition leaving with it. Down there the head is
    // placed *from the column* every frame and the column has been leaving all
    // along, so the head stays welded to its box and the lift is the backdrop
    // and the grid alone — see the placement below, which takes it back off.
    // Which is the whole of the picture that buys: a background that has been
    // nailed in place for the length of the section finally letting go of it.
    const exit = aboutExitProgress(scrollY.current);

    // Held where the flight takes over — see {@link exitAtFlight}. A lift of
    // the scene and a fall of the camera are the same picture, and the flight
    // launches at exactly this lift's speed, so from that frame the camera
    // carries on what the group was doing. Leaving the lift running as well
    // would be both at once: everything here going up the screen twice as fast
    // on the frame the flight starts.
    const held = exit < exitAtFlight ? exit : exitAtFlight;

    if (root.current) root.current.position.y = held * exitLift;
    // and the grid takes the group's lift back off and its own on, snapped to
    // whole cells — see {@link gridLift}. Unheld: it is retired on the frame
    // the flight starts, and until then the two are the same number.
    if (grid.current)
      grid.current.position.y = exit * gridLift - held * exitLift;

    // Handed over to the wall as the flight opens — see {@link handover}.
    // The Works section's own progress, read the way that section reads it, so
    // the two cannot disagree about when the flight has started.
    const flown = worksProgress(scrollY.current);
    gridLive.value =
      flown <= 0 ? 1 : 1 - smoothstep((flown * worksFlightVh()) / handover());

    // The backdrop goes on the frame the flight starts, and unlike the grid it
    // does not get a handover to do it in.
    //
    // {@link BACKDROP_BEHIND} buys it ten units of clearance behind the wall,
    // which is all a *flat* wall ever needs and nothing at all once the wall
    // starts to turn: the throat tips the surface back through this plane long
    // before it has finished curling, and an opaque black plane left standing
    // inside the tunnel wins the depth test in a band right across the frame.
    // How long that takes to happen is the preset's business and not this
    // section's — a short opening wall puts the throat on screen from the first
    // frame — so there is no length of handover that is safe for all of them.
    //
    // Nothing is spent going early, either, which is what makes this the exact
    // answer rather than a cautious one: from that same frame the tunnel draws
    // its own shell over the whole viewport in the same black, and that one
    // does not stop at an edge. The grid is the only part of this that has to
    // be eased across, because the grid is the only part you can see.
    if (plane.current) plane.current.visible = flown <= 0;

    // The grid leaves on the same figure, in both senses of leaving: its
    // vignette flattens out and the lines come up to {@link GRID_EXIT_OPACITY}
    // across that screen. See LINE_FRAGMENT, where the two are actually spent.
    //
    // Over the part of the exit before the flight rather than all of it, so it
    // has arrived on the wall's level and weight by the frame the wall takes
    // over.
    gridExit.value = exitAtFlight > 0 ? Math.min(1, exit / exitAtFlight) : 1;

    const group = head.current;
    if (!group) return;

    if (grabbing == null && shouldFloat.current) {
      timeRef.current += delta;
    }
    const float = Math.sin(timeRef.current * 0.35) * 10;

    // ── From `lg` up: the authored world placement, floating in place ───────
    //
    // The placement is authored at `xl` and up, where the column beside the
    // face has all the width it wants. Between `lg` and `xl` that column is
    // narrower and the face crowds it, so the face is stepped down a little —
    // scaled about FACE_HOME rather than about the group's own origin, which
    // is a long way below and in front of it, so it shrinks where it stands
    // instead of sliding towards the middle of the world. The float rides on
    // top scaled, same as below `lg`: a smaller face bobs by proportionally
    // less.
    //
    // `faceFit` is the other half of that: the step down handles the column
    // getting narrower at a fixed window shape, and the fit handles the window
    // itself getting narrower than the shape it was all drawn at.
    if (up.lg) {
      const scale = (up.xl ? 0.92 : LG_FACE_SCALE) * faceFit;

      group.scale.setScalar(scale);
      group.position.set(
        (1 - scale) * FACE_HOME.x,
        (1 - scale) * FACE_HOME.y + scale * float + FACE_LIFT,
        (1 - scale) * FACE_HOME.z,
      );
      group.visible = true;
      return;
    }

    // ── Below `lg`: on the #head-target box, wherever the page has got to ───
    //
    // <AboutContent /> reserves a box for the face in the column, and the face
    // is put on that box's vertical middle every frame, so it scrolls with the
    // copy rather than hanging in the scene behind it. Only the height is read
    // off the box. The size is still {@link MOBILE_FACE_SCALE}, and x and z
    // are the authored ones (FACE_HOME.x is 0, so the face stays centred).
    //
    // The box is ordinary page content, so its document position is fixed and
    // only the page moves under it — see ./faceSlot. One subtraction against
    // the scroll already read this frame, then a ray through the live camera
    // onto the face's plane, which stays right while the camera is still
    // pitching on its way in.
    // Gone once the flight has the camera. Its box is far off the top of the
    // screen by then, and the ray below is cast through a camera that is now
    // flying the tunnel: it crosses the face's plane partway down the throat,
    // and the last ray before that lands the face right on top of the lens.
    // This section stays drawn for a screen past its foot, and the flight now
    // starts before that foot, so the crossing is inside that window.
    if (flown > 0) {
      group.visible = false;
      return;
    }

    const slot = readFaceSlot();
    if (!slot) {
      // measured before the column has been laid out, or across a resize past
      // the breakpoint: better nowhere than a full-size face over the copy
      group.visible = false;
      return;
    }

    if (
      !screenToFacePlane(
        slot.left + slot.width / 2,
        slot.pageTop - scrollY.current + slot.height / 2,
        state.camera,
        size.width,
        size.height,
        slotMid,
      )
    ) {
      return; // the plane is behind the camera; keep the last good placement
    }

    // Scaled about FACE_HOME as it is from `lg` up, with y swapped for the
    // box's. The float rides on top, scaled too.
    //
    // And the exit comes back off. `slotMid` is in world space, but this
    // position is local to `root`, which the exit is lifting by
    // `exit * exitLift`. The box is already leaving with the page, so leaving
    // the lift on would carry the face out of its hole at twice the page's
    // speed. Down here the head belongs to the column, so it leaves with the
    // page and not with the scene behind it.
    const scale = MOBILE_FACE_SCALE;

    group.scale.setScalar(scale);
    group.position.set(
      (1 - scale) * FACE_HOME.x,
      slotMid.y - scale * FACE_HOME.y - held * exitLift,
      (1 - scale) * FACE_HOME.z,
    );
    group.visible = true;
  });

  const handleGrabbing = useCallback(
    (payload: null | "head" | "eyes" | "mouth") => {
      setGrabbing(payload);
    },
    [],
  );

  /**
   * The face has actually been disturbed — a piece moved, not merely pressed.
   *
   * This is what retires the float, rather than the grab itself: holding a
   * piece pauses the bob on its own (see the frame loop's `grabbing` check), so
   * a press that puts the piece straight back down leaves the scene exactly as
   * it found it and the bob picks up where it paused. Only a piece that has
   * actually gone somewhere stops it for good, because from then on the face is
   * something being played with rather than something sitting there.
   */
  const handleDisturbed = useCallback(() => {
    shouldFloat.current = false;
  }, []);

  /**
   * The part of the mount state that isn't <Head />'s to put back.
   *
   * The float is retired by the first piece that actually moves and never
   * started again, so a face returned to its home spot would otherwise sit
   * there dead still. Picked up
   * where it was left rather than rewound to the top of its cycle: the bob is a
   * sine of the accumulated time and the face has been sitting at whatever
   * height that sine was frozen at ever since, so starting the clock again from
   * zero would drop it up to the full amplitude in a single frame — which is
   * the one snap in a reset that is otherwise all easing. Nobody can tell which
   * part of a bob they are watching; they can tell it jumped.
   */
  const handleReset = useCallback(() => {
    setGrabbing(null);
    shouldFloat.current = true;
  }, []);

  return (
    /* The box the section leaves in — see {@link exitLift}. Everything the
       About scene is made of hangs off it, the backdrop included: the plane is
       what stands behind the grid, so leaving it where it was would be a lift
       that slid its own bottom edge up into frame. */
    <group ref={root}>
      <mesh ref={plane} position={planePos}>
        <primitive object={planeGeo} attach="geometry" />
        <meshBasicMaterial color="black" side={THREE.DoubleSide} />
      </mesh>

      {/* On the wall, not on the plane — see {@link WALL_Z}. The lines carry
          their own world y so the rows stay on the tunnel's rings; the only
          thing the group is for is the depth, and the rounding the exit rides
          off the rest of the scene. */}
      <group ref={grid} position-z={WALL_Z}>
        <GpuHold name="grid">
          <Lines
            lines={lines}
            span={PLANE_H}
            mask={gridMask}
            opacity={GRID_OPACITY}
            exit={gridExit}
            exitOpacity={GRID_EXIT_OPACITY}
            live={gridLive}
            thickness={GRID_THICKNESS}
            toCut
            z={GRID_OFFSET}
          />
          <Lines
            lines={hLines}
            span={PLANE_REACH * 2}
            mask={gridMask}
            opacity={GRID_OPACITY}
            exit={gridExit}
            exitOpacity={GRID_EXIT_OPACITY}
            live={gridLive}
            orientation="horizontal"
            thickness={GRID_THICKNESS}
            z={GRID_OFFSET}
          />
        </GpuHold>
      </group>

      {/* The mobile draft has no giant "ABOUT" behind the column, and there is
          nowhere for one to be: it is a fixed piece of world geometry, so it
          would hang in the middle of the screen while the column scrolled past
          it. The <h2> in <AboutContent /> is the heading either way. */}
      {up.lg && (
        <SceneErrorBoundary name="The About title">
          <Suspense fallback={<Pending />}>
            <Title />
          </Suspense>
        </SceneErrorBoundary>
      )}

      <SceneErrorBoundary name="The About head">
        <AfterIntro>
          <Suspense fallback={<Pending />}>
            {/* no hands on it under a finger — see the prop */}
            <FacePictures>
              <GpuHold name="head">
                <Head
                  ref={head}
                  onGrabbing={handleGrabbing}
                  onDisturbed={handleDisturbed}
                  onReset={handleReset}
                  still={coarsePointer || !up.lg}
                />
              </GpuHold>
            </FacePictures>
          </Suspense>
        </AfterIntro>
      </SceneErrorBoundary>
    </group>
  );
}
