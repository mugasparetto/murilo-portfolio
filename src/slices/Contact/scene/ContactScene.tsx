"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";

import HullOutline from "@/app/components/HullOutline";
import { useScrollY } from "@/app/hooks/ScrollY";
import { afterLoad, intro } from "@/app/loading/intro";
import SceneErrorBoundary from "@/app/components/SceneErrorBoundary";
import CircularText from "@/slices/Hero/scene/CircularText";
import { flight } from "@/slices/Works/scene/flight";
import {
  doorPatternUniforms,
  washWindowChunk,
} from "@/slices/Works/scene-core/tunnelShader";

import { useBandTexture } from "./bandTexture";

import {
  AVAILABLE,
  contactArrived,
  contactEntrance,
  contactUnder,
  readContactSlot,
  pointCount,
  type ContactSlot,
} from "./contactSlots";
import { publishFigureHit, swap } from "./swap";

/**
 * The contact section's canvas half: a human facing the visitor, black with
 * the hero's white rim, and the hero's circular "available for new projects"
 * beside him, like what he is saying. Both are drawn over the Works
 * wash, in the boxes ./ContactContent lays out for them (see ./contactSlots),
 * so they scroll with the page like the copy around them. The title is not
 * here: it is the hero name's block, in the DOM.
 *
 * They are there exactly while the copy is (`contactArrived`, any water over
 * the section), and come and go with it: each is shown as far as the water
 * shows the section (`contactUnder`), times how far its own entrance has got
 * (`contactEntrance`, played by ./arrival with the copy's). The figure rises
 * from under the screen's edge (below `lg`, the column's foot) as his
 * entrance, and fades with the water like the copy, rim and all (one layer of
 * him: see `depthOnly`); the ring spins up from nothing. The band has no
 * entrance: it runs, and fades with the water.
 *
 * ── Hung off the camera ────────────────────────────────────────────────────
 *
 * Everything here is in the camera's own space: the group takes the camera's
 * pose every frame and its children sit straight ahead of it, at depths
 * between the near plane (50) and the wash (120 — see `WASH_DIST` in
 * ../../Works/scene/Scene). A box's screen rect becomes a rect on the plane at
 * that depth by plain proportion, with no projection to invert.
 *
 * It runs at {@link PRIORITY}, between the two writes it depends on: while
 * the Works section holds the camera, the camera is the tunnel's only from
 * 0.5, where ../../Works/scene/Scene puts it, until the composer draws at 1.
 * Outside it (`flight.active` false) nothing here is drawn.
 *
 * ── Drawn after the wash ───────────────────────────────────────────────────
 *
 * The wash is transparent, tests no depth and is drawn at renderOrder 20, and
 * three draws every opaque object before any transparent one whatever its
 * renderOrder says. So every material here is transparent, even at full
 * opacity, and sorted after it: his depth alone at 21, the fill at 22, its
 * rim at 23, the ring and the band at 24.
 *
 * They are an overlay on the screen, and must never be hidden by the scene
 * behind. But the pool's disc writes depth, and the section now shows from
 * the very start of the crossing (see `CONTACT_WATER`), with the surface still
 * ahead of the camera and nearer than they hang: going back and forth through
 * it, they blinked in and out against it. So the depth buffer is cleared just
 * before them, at 20.5, after the wash ({@link useDepthReset}): their own is
 * then the only depth they test against.
 *
 * ── What he does ───────────────────────────────────────────────────────────
 *
 * The contact model (its own file, not the hero's) carries three clips. He
 * breathes on a loop; every so often (see {@link WAVE}) he waves once; when the
 * form has sent (`pointAtVisitor`) he points. With reduced motion he only
 * breathes, and still points on a send, since that answers something the
 * visitor did.
 *
 * The three clips each stand him differently: against the breathing, the
 * waving's shoulders sit 9–14° off, its knees 21–26°, its hips 3 units lower;
 * the pointing holds the left arm 56° away. Cross-faded, the whole body slid
 * from one stance to the other and back. So the one-shots are not blended in
 * as poses but layered on as *changes*: each is made additive against its own
 * first frame (see `additive` in the component), so what it adds is only how
 * it moves away from where it began, and the stance stays the breathing's
 * throughout. Each one ends where it began (checked: first and last frames
 * match to 0.1°), so the layer adds nothing at either end and needs no fade.
 * One that is cut off by a newer one (a send mid-wave) is faded out over
 * {@link FADE} instead (see {@link shotWeight}). The breathing never stops
 * under them, at full weight.
 *
 * ── Trading places with the wash ───────────────────────────────────────────
 *
 * Clicked, he takes the wash's fluid and the wash goes black (./swap). The
 * fluid in him is the wash's own at that point of the screen, not a pattern
 * laid on his body: he is a window onto what was behind him. The ring and the
 * band, black on the fluid, turn white on the black.
 */

/** ../../Works/scene/Scene writes the tunnel camera at 0.5; the composer draws at 1. */
const PRIORITY = 0.55;

/** The ring's own frame loop (spin, hover, magnet): just after this places it. */
const BADGE_PRIORITY = 0.56;

/** The contact's own model: Breathing, Waving and Pointing clips. */
const MODEL = "/models/contact-model.glb";

/** How far ahead of the camera each is hung, in world units (near 50, wash 120). */
const FIGURE_DEPTH = 80;
const BADGE_DEPTH = 65;

/**
 * The figure's turn about its own vertical, in radians. 0 faces the camera;
 * more turns it towards its left. `lg` from `lg` up, where it stands left of
 * the copy and turns a little towards it; `sm` below, where it is the
 * column's last block, centred. Picked per frame by whether there is a `cut`
 * box (it is `lg:hidden`).
 */
const FIGURE_YAW = { lg: 0.7, sm: 0.1 };

/** The clips' names in the file. */
const CLIP = {
  breathe: "Breathing",
  wave: "Waving",
  point: "Pointing",
} as const;

/** When he waves, in seconds: once soon after he has risen, then now and then. */
const WAVE = {
  /** after his rise ends, before the first */
  first: 0.2,
  /** the quiet between the end of one and the start of the next: min, max */
  gap: [4, 7] as const,
};

/** Seconds a one-shot takes to fade out once a newer one cuts in. */
const FADE = 0.75;

/**
 * The hero's ring (../../Hero/scene/Scene), but in the title's black face:
 * the hero's regular one, shrunk this far, thins out to grey. The extended
 * caps are wider, so they are set smaller to keep the letters apart.
 */
const BADGE = {
  text: AVAILABLE,
  radius: 270,
  size: 44,
  font: "/fonts/PPMonumentExtended-Black.woff2",
};

/**
 * How fast the band below `lg` runs, right to left, in its own heights a
 * second (~82px/s on a phone). Reduced motion holds it still.
 */
const BAND_SPEED = 2.35;

/**
 * How far round the ring starts, in radians, turned against its spin, so its
 * entrance reads as a spin that winds down to its own.
 */
const RING_SPIN = 1.6;

/** The ring's quad is this wide at scale 1: see `extent` in CircularText. */
const BADGE_SPAN = 2 * (BADGE.radius + BADGE.size);

type FigureGLTF = {
  nodes: { Cube: THREE.SkinnedMesh; mixamorigHips: THREE.Bone };
  animations: THREE.AnimationClip[];
};

/**
 * The figure, rebuilt from its parts with a skeleton of its own.
 *
 * Not the glTF's scene mounted as is: useGLTF caches it, so a remount (strict
 * mode, a jump away and back) would find its hips bone still parented to the
 * last tree. Copying the bones themselves, and a skeleton over the copies in
 * the original's order, holds either way. The geometry is shared; only tracks
 * for bones that exist are kept.
 */
function useFigureRig() {
  const { nodes, animations } = useGLTF(MODEL) as unknown as FigureGLTF;

  const rig = useMemo(() => {
    const hips = nodes.mixamorigHips.clone(true);
    const byName = new Map<string, THREE.Bone>();
    hips.traverse((o) => {
      if ((o as THREE.Bone).isBone) byName.set(o.name, o as THREE.Bone);
    });

    const source = nodes.Cube.skeleton;
    const bones = source.bones.map((b) => byName.get(b.name));
    if (bones.some((b) => !b)) return null;

    const skeleton = new THREE.Skeleton(
      bones as THREE.Bone[],
      source.boneInverses.map((m) => m.clone()),
    );

    const clip = (name: string) => {
      const found = animations.find((a) => a.name === name);
      return found
        ? new THREE.AnimationClip(
            found.name,
            found.duration,
            found.tracks.filter((t) => byName.has(t.name.split(".")[0])),
          )
        : null;
    };

    return {
      hips,
      skeleton,
      geometry: nodes.Cube.geometry,
      clips: {
        breathe: clip(CLIP.breathe),
        wave: clip(CLIP.wave),
        point: clip(CLIP.point),
      },
    };
  }, [nodes, animations]);

  useEffect(() => () => rig?.skeleton.dispose(), [rig]);

  return rig;
}

type Shot = {
  action: THREE.AnimationAction;
  /** its weight when a newer one-shot cut in, and the action time it did; else null */
  cut: { weight: number; at: number } | null;
};

/**
 * A one-shot's weight as a layer over the breathing: whole while it runs (it
 * adds nothing at its ends anyway, see the header), and once something newer
 * has cut in, down from where it was over {@link FADE}. Read off the action's
 * own time, so it follows the mixer exactly.
 */
function shotWeight({ action, cut }: Shot) {
  if (!cut) return 1;
  const w = Math.max(0, cut.weight * (1 - (action.time - cut.at) / FADE));
  return w * w * (3 - 2 * w);
}

/** Seconds of quiet before the next idle wave. */
function nextGap() {
  const [min, max] = WAVE.gap;
  return min + Math.random() * (max - min);
}

/**
 * The fill's own uniforms, shared by reference with its compiled program (see
 * `onBeforeCompile` in the component). Module-level: there is one contact
 * figure.
 */
const fillUniforms = {
  uCutY: { value: -1e6 },
  uCutBand: { value: 1 },
  /** how far he is faded in: the water's, as the copy's */
  uFade: { value: 1 },
  /** how far he has the wash's fluid in him: see ./swap */
  uSwap: { value: 0 },
  /** the frame, in device px, and the wash's clock: see `washWindowChunk` */
  uScreen: { value: new THREE.Vector2(1, 1) },
  uTime: { value: 0 },
  ...doorPatternUniforms(),
};

/** Turns everything drawn under `object` to `ink`: the ring and its centre. */
function setInk(object: THREE.Object3D, ink: THREE.Color) {
  object.traverse((o) => {
    const material = (o as THREE.Mesh).material as
      | THREE.MeshBasicMaterial
      | undefined;
    material?.color?.copy(ink);
  });
}

/** No bound at all, for a raycast that has to test the pose itself. */
const UNBOUNDED = new THREE.Sphere(new THREE.Vector3(), Infinity);

/**
 * Readies the figure and the ring for their first frame, long before it: their
 * programs compiled and linked, their textures on the GPU. Left to the frame
 * they first show on, that work landed on the plunge's last frames (shader
 * programs and the ring's texture, ~50ms of main thread on a laptop, several
 * times that on a phone) and on the ring's first scroll into view, and with
 * the scroll driven by the frame loop the page stalled with it.
 *
 * Done once, as soon as both are loaded, which is normally while the page is
 * still coming in. `compile` takes hidden objects too, so nothing is drawn.
 * Returns false while something is still loading, to be tried again.
 */
function warmUp(
  group: THREE.Object3D,
  gl: THREE.WebGLRenderer,
  camera: THREE.Camera,
  scene: THREE.Scene,
) {
  const maps = new Set<THREE.Texture>();
  group.traverse((o) => {
    const material = (o as THREE.Mesh).material;
    for (const m of Array.isArray(material) ? material : [material]) {
      const map = (m as THREE.MeshBasicMaterial | undefined)?.map;
      if (map) maps.add(map);
    }
  });

  // the ring's face and the band are drawn into textures once their font is
  // in; until then only the ring's centre star has one
  if (maps.size < 3) return false;

  maps.forEach((map) => gl.initTexture(map));
  // in the scene it is drawn in, so the programs are the ones it will use
  void gl.compileAsync(group, camera, scene);
  return true;
}

/**
 * Something drawn at nothing but a depth clear: an empty mesh whose
 * `onBeforeRender` clears the depth buffer of whatever is being drawn into,
 * at the point in the transparent pass its `renderOrder` puts it. See "Drawn
 * after the wash" in the header. The mask is turned on first: three's clear
 * leaves it as the last material set it, and the wash before it writes none.
 */
function useDepthReset() {
  return useMemo(() => {
    // one triangle with no area: an ordinary draw of nothing, so the mesh
    // goes through the render list like any other
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(9), 3),
    );
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        depthTest: false,
        transparent: true,
      }),
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 20.5;
    mesh.onBeforeRender = (renderer) => {
      renderer.state.buffers.depth.setMask(true);
      renderer.clearDepth();
    };
    return mesh;
  }, []);
}

/** Whether any of `slot` is inside a viewport `height` tall at `scroll`. */
function onScreen(slot: ContactSlot | null, scroll: number, height: number) {
  if (!slot) return false;
  const top = slot.pageTop - scroll;
  return top < height && top + slot.height > 0;
}

export default function ContactScene() {
  const { scrollY } = useScrollY();
  const rig = useFigureRig();

  const root = useRef<THREE.Group>(null);
  const figure = useRef<THREE.Group>(null);
  const skin = useRef<THREE.SkinnedMesh>(null);
  const badge = useRef<THREE.Group>(null);
  const band = useRef<THREE.Mesh>(null);
  const bandMat = useRef<THREE.MeshBasicMaterial>(null);
  const bandTexture = useBandTexture(BADGE.text, BADGE.font);
  /** how far the band has run, in lines */
  const bandRun = useRef(0);
  const anim = useRef<{
    mixer: THREE.AnimationMixer;
    breathe: THREE.AnimationAction | null;
    wave: THREE.AnimationAction | null;
    point: THREE.AnimationAction | null;
  } | null>(null);

  /** the one-shots over the breathing, oldest first: at most a fading one and a new one */
  const shots = useRef<Shot[]>([]);

  /** the figure's height and the height of its feet, at scale 1 — measured once */
  const fit = useRef<{ height: number; foot: number } | null>(null);

  /** seconds since the section arrived; when the next idle wave is due; the sends seen */
  const clock = useRef({ here: 0, nextWave: WAVE.first, points: pointCount() });

  /** the figure's cut below `lg`, in device px up from the bottom — see <HullOutline cut /> */
  const cut = useRef({ y: -1e6, band: 1 });

  /** the frame he was last drawn in, for the hit test: its size, in CSS px, and tan(fov / 2) */
  const view = useRef({ width: 1, height: 1, tanHalf: 1 });

  /** whether {@link warmUp} has run, and whether `fit` was tried ahead of time */
  const warmed = useRef(false);
  const fitTried = useRef(false);

  const reduced = useRef(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => {
      reduced.current = mq.matches;
    };
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);

  // A point of the viewport against him as he was last drawn, triangle by
  // triangle, so his waving hand counts and the gaps round him don't. Not
  // R3F's events: those cast from the pose the camera holds between frames,
  // which isn't the tunnel's. The group has that pose, so the ray is made in
  // its space. Under a thousand triangles, so it is cheap enough to ask on
  // every pointer move; his cached bounds are of some earlier pose, so they
  // are taken off first.
  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const { ray } = raycaster;

    return publishFigureHit((x, y) => {
      const group = root.current;
      const mesh = skin.current;
      if (!group?.visible || !figure.current?.visible || !mesh) return false;

      const { width, height, tanHalf } = view.current;
      ray.origin.setFromMatrixPosition(group.matrixWorld);
      ray.direction
        .set(
          ((2 * x - width) / height) * tanHalf,
          (1 - (2 * y) / height) * tanHalf,
          -1,
        )
        .transformDirection(group.matrixWorld);

      Object.assign(mesh, { boundingBox: null, boundingSphere: UNBOUNDED });
      return raycaster.intersectObject(mesh, false).length > 0;
    });
  }, []);

  // The fill, black or the wash's fluid (./swap), and cut like the rim:
  // everything under the cut line fades out, over the band above it. The
  // uniforms are this component's, so the frame loop writes them straight onto
  // the compiled program.
  const fill = useMemo(() => {
    const material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, fillUniforms);
      shader.fragmentShader =
        /* glsl */ `
          uniform float uCutY;
          uniform float uCutBand;
          uniform float uFade;
          uniform float uSwap;
          uniform vec2 uScreen;
          ${washWindowChunk}
        ` +
        shader.fragmentShader.replace(
          "#include <dithering_fragment>",
          /* glsl */ `
            #include <dithering_fragment>
            if (uSwap > 0.0) {
              gl_FragColor.rgb = uSwap
                * washAt(gl_FragCoord.xy / uScreen, uScreen.x / uScreen.y);
            }
            gl_FragColor.a *= uFade
              * smoothstep(0.0, 1.0, (gl_FragCoord.y - uCutY) / uCutBand);
          `,
        );
    };
    return material;
  }, []);
  useEffect(() => () => fill.dispose(), [fill]);

  // His depth alone, drawn just before the fill (21, after the wash at 20),
  // so that a fill below full opacity is one layer of him: only the nearest
  // surface passes the depth test, and an arm across his chest isn't the
  // darker for being drawn over it. The same material type as the fill, so
  // the same skinning program places both at the same depths.
  const depthOnly = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        transparent: true,
      }),
    [],
  );
  useEffect(() => () => depthOnly.dispose(), [depthOnly]);

  const depthReset = useDepthReset();
  useEffect(
    () => () => {
      depthReset.geometry.dispose();
      (depthReset.material as THREE.Material).dispose();
    },
    [depthReset],
  );

  /** how far he is faded in, written each frame for his rim — see <HullOutline fade /> */
  const rimFade = useRef(1);

  // the clips, on their own mixer over the copied bones: the breathing always
  // playing, the one-shots started by the frame loop
  useEffect(() => {
    if (!rig) return;

    const m = new THREE.AnimationMixer(rig.hips);
    // a one-shot as a layer: the clip made additive against its own first
    // frame, on a copy, since that rewrites the tracks' values in place
    const once = (clip: THREE.AnimationClip | null) => {
      if (!clip) return null;
      const additive = THREE.AnimationUtils.makeClipAdditive(clip.clone(), 0);
      const a = m.clipAction(
        additive,
        undefined,
        THREE.AdditiveAnimationBlendMode,
      );
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      return a;
    };

    const breathe = rig.clips.breathe ? m.clipAction(rig.clips.breathe) : null;
    breathe?.play();

    // measured again off these bones, in this breathing: see the frame loop
    fit.current = null;
    fitTried.current = false;

    anim.current = {
      mixer: m,
      breathe,
      wave: once(rig.clips.wave),
      point: once(rig.clips.point),
    };

    return () => {
      m.stopAllAction();
      m.uncacheRoot(rig.hips);
      anim.current = null;
      shots.current = [];
    };
  }, [rig]);

  const scratch = useMemo(
    () => ({
      box: new THREE.Box3(),
      toFigure: new THREE.Matrix4(),
      ink: new THREE.Color(),
    }),
    [],
  );

  useFrame((state, delta) => {
    const group = root.current;
    if (!group) return;

    const c = clock.current;

    // Its height, measured off the breathing alone, at scale 1 and square to
    // the group: the skinned box in the mesh's own space, carried into the
    // figure's. Any one-shot is taken off for it (weight 0 and the pose
    // re-applied, then put back): a raised hand would count as his height and
    // shrink him for good. Left unset if it came out empty.
    //
    // `updateMatrixWorld`, not `updateWorldMatrix`: only the former is the
    // skinned mesh's override, which is what refreshes its bind inverse. The
    // box is in the space that inverse leaves it in, so a stale one (identity,
    // before the first render) hands back a box in world units instead. The
    // skinning reads the bones' own world matrices, so it holds before the
    // figure has ever been drawn.
    //
    // It skins every vertex in script, ~15ms on a laptop, so it is done ahead
    // of the figure's first frame, with {@link warmUp}; here as well, for a
    // rig that arrives once he is already showing.
    const measureFit = (
      f: THREE.Group,
      mesh: THREE.SkinnedMesh,
      mixer: THREE.AnimationMixer,
    ) => {
      const layered = shots.current.length > 0;
      if (layered) shots.current.forEach((s) => s.action.setEffectiveWeight(0));
      mixer.update(0);

      f.position.set(0, 0, 0);
      f.scale.setScalar(1);
      group.updateMatrixWorld(true);
      mesh.computeBoundingBox();
      scratch.toFigure.copy(f.matrixWorld).invert().multiply(mesh.matrixWorld);
      scratch.box.copy(mesh.boundingBox!).applyMatrix4(scratch.toFigure);

      if (layered) {
        shots.current.forEach((s) =>
          s.action.setEffectiveWeight(shotWeight(s)),
        );
        mixer.update(0);
      }

      const height = scratch.box.max.y - scratch.box.min.y;
      if (height > 0) fit.current = { height, foot: scratch.box.min.y };
    };

    // Readied while out of sight, so his first frame costs no more than any
    // other. Not before his mixer is up (an effect, so a frame can come
    // first): the programs are compiled against the skeleton they will draw
    // with, and the height is the breathing's rather than the file's rest
    // pose, which stands him 0.2 lower.
    if (skin.current && figure.current && anim.current) {
      if (!warmed.current) {
        warmed.current = warmUp(group, state.gl, state.camera, state.scene);
      }
      // once: should it come out empty, his first frame tries again
      if (!fit.current && !fitTried.current) {
        fitTried.current = true;
        measureFit(figure.current, skin.current, anim.current.mixer);
      }
    }

    // Only under the water, where the camera is the tunnel's and the wash is
    // behind, and only once the copy is showing. Off it the clock is dropped,
    // so a jump away and back comes in fresh.
    if (!flight.active || !contactArrived()) {
      c.here = 0;
      c.nextWave = WAVE.first;
      c.points = pointCount();
      if (shots.current.length) {
        shots.current.forEach((s) => s.action.stop());
        shots.current = [];
      }
      group.visible = false;
      return;
    }

    const dt = Math.min(delta, 0.1);
    c.here += dt;

    // how much of the section the water shows: the copy's opacity, and here
    // what each piece's entrance is scaled by — see the header
    const under = contactUnder(flight.submersion);
    const entry = contactEntrance;

    // the first wave waits for him to be up
    if (entry.figure < 1 && shots.current.length === 0) {
      c.nextWave = Math.max(c.nextWave, c.here + WAVE.first);
    }

    const scroll = scrollY.current;
    const { width: W, height: H } = state.size;

    const figureSlot = readContactSlot("figure");
    const badgeSlot = readContactSlot("badge");
    const bandSlot = readContactSlot("band");
    const cutSlot = readContactSlot("cut");

    const showFigure = onScreen(figureSlot, scroll, H);
    const showBadge = onScreen(badgeSlot, scroll, H);
    const showBand = onScreen(bandSlot, scroll, H);

    group.visible = showFigure || showBadge || showBand;
    if (!group.visible) return;

    const camera = state.camera as THREE.PerspectiveCamera;
    group.position.copy(camera.position);
    group.quaternion.copy(camera.quaternion);

    // world units per CSS pixel on the plane `depth` ahead
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const perPx = (depth: number) => (2 * depth * tanHalf) / H;
    view.current = { width: W, height: H, tanHalf };

    // black on the fluid, white once the wash is black, in step with the copy
    const ink = scratch.ink.setRGB(
      swap.amount,
      swap.amount,
      swap.amount,
      THREE.SRGBColorSpace,
    );

    /* ---- the ring ----------------------------------------------------- */

    const b = badge.current;
    if (b) {
      // grown from nothing, past its size and back (the entrance's ease
      // overshoots), turned back from further round
      const grown = entry.ring * under;
      b.visible = showBadge && grown > 0.001;

      if (b.visible && badgeSlot) {
        const k = perPx(BADGE_DEPTH);
        const cx = badgeSlot.left + badgeSlot.width / 2 - W / 2;
        const cy = badgeSlot.pageTop - scroll + badgeSlot.height / 2;

        b.scale.setScalar(((badgeSlot.width * k) / BADGE_SPAN) * grown);
        b.position.set(cx * k, (H / 2 - cy) * k, -BADGE_DEPTH);
        b.rotation.z = (1 - entry.ring) * RING_SPIN;
        setInk(b, ink);
      }
    }

    /* ---- the band, below `lg` ----------------------------------------- */

    const strip = band.current;
    if (strip && bandTexture) {
      strip.visible = showBand;

      if (showBand && bandSlot) {
        const k = perPx(BADGE_DEPTH);
        const cx = bandSlot.left + bandSlot.width / 2 - W / 2;
        const cy = bandSlot.pageTop - scroll + bandSlot.height / 2;

        strip.scale.set(bandSlot.width * k, bandSlot.height * k, 1);
        strip.position.set(cx * k, (H / 2 - cy) * k, -BADGE_DEPTH);
        if (bandMat.current) {
          bandMat.current.opacity = under;
          bandMat.current.color.copy(ink);
        }

        // the box's width in lines, and the run: a texture unit is one line,
        // so a growing offset slides the words left
        const { texture, aspect } = bandTexture;
        texture.repeat.x = bandSlot.width / bandSlot.height / aspect;
        if (!reduced.current) {
          bandRun.current = (bandRun.current + (BAND_SPEED / aspect) * dt) % 1;
        }
        texture.offset.x = bandRun.current;
      }
    }

    /* ---- the figure --------------------------------------------------- */

    const f = figure.current;
    const mesh = skin.current;
    if (!f || !mesh) return;

    // Not before its mixer is up (an effect, so a frame can come first: a
    // reload straight onto the section mounts it already arrived). Until then
    // the bones are in the file's rest pose, which stands him 0.2 lower than
    // the breathing does, and the fit below would be measured off that.
    const a = anim.current;
    // he fades with the water as the copy does; his rise is his entrance's
    const risen = entry.figure;
    fillUniforms.uFade.value = under;
    fillUniforms.uSwap.value = swap.amount;
    fillUniforms.uTime.value = flight.fluidTime;
    state.gl.getDrawingBufferSize(fillUniforms.uScreen.value);
    rimFade.current = under;
    f.visible = showFigure && a !== null && risen > 0.001 && under > 0.001;
    if (!f.visible || !figureSlot || !a) return;

    // what he does: see the header. Decided before the mixer steps, so a
    // one-shot started here is posed from its first frame.
    const start = (action: THREE.AnimationAction | null) => {
      if (!action) return;
      const list = shots.current;
      for (const s of list) {
        if (!s.cut && s.action !== action) {
          s.cut = { weight: shotWeight(s), at: s.action.time };
        }
      }
      shots.current = list.filter((s) => s.action !== action);
      action.reset().play();
      shots.current.push({ action, cut: null });
    };

    if (c.points !== pointCount()) {
      c.points = pointCount();
      start(a.point);
    } else if (
      !reduced.current &&
      shots.current.length === 0 &&
      c.here >= c.nextWave
    ) {
      start(a.wave);
    }

    a.mixer.update(dt);

    // weights after the step, off the times it just set; a one-shot that
    // has run out, or faded out under a newer one, is stopped, and the next
    // wave counted from then. The breathing stays at full weight under them.
    shots.current = shots.current.filter((s) => {
      const w = shotWeight(s);
      const ended = s.action.time >= s.action.getClip().duration;
      if (w <= 0 || ended) {
        s.action.stop();
        return false;
      }
      s.action.setEffectiveWeight(w);
      return true;
    });

    if (shots.current.length > 0) c.nextWave = c.here + nextGap();

    // normally measured long before (see `measureFit` above)
    if (!fit.current) measureFit(f, mesh, a.mixer);
    if (!fit.current) return;

    // Risen from under the edge that cuts him (the screen's from `lg` up, the
    // column's foot below): all the way down, his head is a little under it.
    // His box's top is his head.
    const top = figureSlot.pageTop - scroll;
    const edge = cutSlot ? cutSlot.pageTop - scroll + cutSlot.height : H;
    const sunk = (1 - risen) * Math.max(0, edge - top) * 1.08;

    const k = perPx(FIGURE_DEPTH);
    const scale = (figureSlot.height * k) / fit.current.height;
    const cx = figureSlot.left + figureSlot.width / 2 - W / 2;
    const feet = top + figureSlot.height + sunk;

    f.rotation.y = cutSlot ? FIGURE_YAW.sm : FIGURE_YAW.lg;
    f.scale.setScalar(scale);
    f.position.set(
      cx * k,
      (H / 2 - feet) * k - fit.current.foot * scale,
      -FIGURE_DEPTH,
    );

    // the cut, below `lg`: sharp, at the bottom of its box, as the screen's
    // edge cuts him from `lg` up
    const dpr = state.gl.getPixelRatio();
    if (cutSlot) {
      const bottom = cutSlot.pageTop - scroll + cutSlot.height;
      cut.current.y = (H - bottom) * dpr;
      cut.current.band = 1;
    } else {
      cut.current.y = -1e6;
      cut.current.band = 1;
    }
    fillUniforms.uCutY.value = cut.current.y;
    fillUniforms.uCutBand.value = Math.max(1, cut.current.band);
  }, PRIORITY);

  return (
    // the geometry is cached by useGLTF: never disposed from here
    <group ref={root} visible={false} dispose={null}>
      <primitive object={depthReset} />
      {rig && (
        <group ref={figure} rotation={[0, FIGURE_YAW.lg, 0]} visible={false}>
          <group rotation={[Math.PI / 2, 0, 0]} scale={0.01}>
            <skinnedMesh
              ref={skin}
              geometry={rig.geometry}
              material={fill}
              skeleton={rig.skeleton}
              renderOrder={22}
              frustumCulled={false}
            >
              <HullOutline
                thickness={3.5}
                overlay
                cut={cut}
                fade={rimFade}
                renderOrder={23}
              />
            </skinnedMesh>
            <skinnedMesh
              geometry={rig.geometry}
              material={depthOnly}
              skeleton={rig.skeleton}
              renderOrder={21}
              frustumCulled={false}
            />
            <primitive object={rig.hips} />
          </group>
        </group>
      )}

      {bandTexture && (
        <mesh ref={band} visible={false} renderOrder={24}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial
            ref={bandMat}
            map={bandTexture.texture}
            color="#000"
            transparent
            depthWrite={false}
          />
        </mesh>
      )}

      <group ref={badge} visible={false}>
        <SceneErrorBoundary name="The contact ring">
          <CircularText
            text={BADGE.text}
            radius={BADGE.radius}
            fontSize={BADGE.size}
            font={BADGE.font}
            centerImageSize={110}
            color="#000"
            renderOrder={24}
            // after this places it, so the magnet and the hover read the
            // tunnel's camera and this frame's badge: see `framePriority`
            framePriority={BADGE_PRIORITY}
            frameHover
          />
        </SceneErrorBoundary>
      </group>
    </group>
  );
}

// fetched early so it is in by the end of the tunnel, but not ahead of what the
// page opens on
if (intro.at === "contact") useGLTF.preload(MODEL);
else void afterLoad().then(() => useGLTF.preload(MODEL));
