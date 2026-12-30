"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import { hexToLinearVec3 } from "@/app/components/fluidShader";
import { ABOUT_POSE } from "@/app/components/poses";
import { useCoarsePointer } from "@/app/hooks/pointer";
import { useScrollY } from "@/app/hooks/ScrollY";
import { defaultParams } from "@/slices/Hero/scene-core/params";

import { visibleRange } from "../scene-core/geometry";
import {
  frameAt,
  makeFrame,
  smoothstep,
  submersion as submersionAt,
} from "../scene-core/path";
import {
  flightDistance,
  TUNNEL,
  wallColumnCount,
  wallHandoverVh,
  WASH_FULL,
  worksSectionVh,
} from "../scene-core/presets";
import { tunnelResources } from "../scene-core/resources";
import {
  CALM,
  POOL_REFLECTION,
  WASH_OVERSCAN,
} from "../scene-core/tunnelShader";
import { flight } from "./flight";
import { useCompactFlight } from "./flightPace";
import HudDriver from "./HudDriver";
import Paper from "./Paper";
import PoolFluid from "./PoolFluid";
import Posters from "./Posters";
import Scrim from "./Scrim";
import { washCalm } from "./washCalm";
import WorksTitle from "./WorksTitle";
import type { WorkImages } from "./works";
import { worksProgress } from "./worksScroll";

/**
 * The Works section: a wall that curls into a tunnel, and a flight down it.
 *
 * The shape and the arithmetic are in ../scene-core/path — read that first, it
 * is where the one idea lives. This file is the wiring: once a frame it turns
 * the section's scroll into a distance along the spine, and everything else
 * follows from that number.
 *
 * ── The camera, and who is holding it ─────────────────────────────────────
 *
 * Every other section is placed by <ScrollRig /> lerping between two poses.
 * This one cannot be: the camera has to follow an arc-length parameterised
 * spine, and it *rolls* — a banked turn is a segment property here — which a
 * `lookAt` and a world up vector cannot express at all. So while the section is
 * on screen this takes the camera directly.
 *
 * The priority is load-bearing, and 0.5 is not arbitrary. <EffectComposer />
 * renders at 1, so anything that wants to be *in* the frame it draws has to run
 * below that; <Posters /> follows at 0.6 and places the posters' buttons by
 * projecting against the camera this leaves, which is the same camera the
 * composer is about to use. Written after the composer instead — where
 * <ParallaxRig /> sits, at 10 — the DOM would be a frame ahead of the wall it
 * is anchored to, and on a fast scroll that reads as the buttons swimming
 * against it. The posters themselves are part of this group, so the composer
 * draws them with the same camera as the rest of the tunnel.
 *
 * Nothing has to hand the camera back, either. <ParallaxRig /> keeps writing it
 * at 10 whether this ran or not, so the last thing to touch the camera in any
 * frame is always the pose the rest of the site is held at — which means that
 * on the first frame this stops writing, that pose is already there and the
 * section leaves without a jump. Below `md`, where no parallax rig is mounted,
 * <ScrollRig /> does the same job from the other side: it runs at -1, ahead of
 * this, and writes the pose every frame whether this overwrites it or not.
 *
 * The handover the other way is seamless for a different reason: TUNNEL_ORIGIN
 * puts the far end of the lead-in exactly on ABOUT_POSE, so progress 0 *is*
 * where the rig left off, pointed the same way.
 */

/** the camera at aim 0 is the spine frame pitched back: facing the wall */
const ROT_X90 = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  Math.PI / 2,
);

/** where a camera looks in its own frame */
const LOOK = new THREE.Vector3(0, 0, -1);

/**
 * The pose the rest of the page is looked at from, as a point to measure the
 * pointer sway against — see the frame loop, which takes the sway rather than
 * inventing one.
 */
const ABOUT_EYE = new THREE.Vector3(...ABOUT_POSE.position);

/** how far in front of the camera the submerged wash hangs — well clear of `near` */
const WASH_DIST = 120;

const BLACK = new THREE.Color(0x000000);

/**
 * The pool glowing back up the last stretch of tunnel: the door's pink
 * (`color3`), which is what the middle of its pattern settles on, taken down
 * to the brightness of a glow — its brightest channel at 0.045 linear, where
 * the old water's blue sat.
 */
const POOL_TINT = (() => {
  const pink = hexToLinearVec3(defaultParams.color3);
  const k = 0.045 / Math.max(pink.x, pink.y, pink.z, 1e-6);
  return new THREE.Color(pink.x * k, pink.y * k, pink.z * k);
})();

/**
 * `count` is how many works Prismic sent: the tunnel is built for exactly that
 * many works — see `tunnelPath` in ../scene-core/presets. `images` are each
 * work's pictures, in the same order.
 */
export default function Scene({
  count,
  images,
}: {
  count: number;
  images: readonly WorkImages[];
}) {
  // shared with the About section, which rules its grid on the same lattice
  const radial = wallColumnCount();

  // Not a hook: see ../scene-core/resources, which is where the geometry, the
  // materials and the reason they live outside React all are.
  const compact = useCompactFlight();
  const res = tunnelResources(radial, count, compact);

  // the pool's surface takes the pointer as the door does: not to a finger,
  // and not below `lg` — see ./PoolFluid
  const coarse = useCoarsePointer();
  const stirPool = !compact && !coarse;

  const { scrollY } = useScrollY();
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);

  /**
   * The window the wall's grid comes up over, and this section's own scroll in
   * the units that window is quoted in.
   *
   * Both off `wallHandoverVh`, which is also what ../../About/scene/Scene runs
   * its half of the same fade from — see there, and see the write in the frame
   * loop for what the two halves are actually crossing.
   */
  const flightVh = useMemo(
    () => Math.max(1, worksSectionVh(count, compact) - 100),
    [count, compact],
  );
  const handover = useMemo(
    () => Math.max(0, wallHandoverVh(count, compact)),
    [count, compact],
  );

  const root = useRef<THREE.Group>(null);
  const wash = useRef<THREE.Mesh>(null);
  const disc = useRef<THREE.Mesh>(null);
  /** the tunnel itself, which the whole wash hides — see `WASH_FULL` in ../scene-core/presets */
  const behind = useRef<THREE.Group>(null);
  const tinted = useRef(false);

  /**
   * The fluid's own clock, in seconds, and how far the wash's calm patch and
   * its typing calm are in, 0..1 — see ./washCalm. A clock of its own rather
   * than the frame clock, so it can slow down while someone types.
   */
  const fluid = useRef({ time: 0, calm: 0, typing: 0 });

  const scratch = useMemo(
    () => ({
      frame: makeFrame(),
      rig: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      fwd: new THREE.Vector3(),
      qWall: new THREE.Quaternion(),
      qSway: new THREE.Quaternion(),
      qTurn: new THREE.Quaternion(),
      clear: new THREE.Color(),
    }),
    [],
  );

  // The fluid is written in screen space, so the pane needs the shape of the
  // screen. The disc is a circle and keeps 1.
  useEffect(() => {
    const live = tunnelResources(radial, count, compact);
    if (!live) return;

    live.washMat.uniforms.uAspect.value = size.width / Math.max(1, size.height);
  }, [radial, count, compact, size]);

  // Whatever the section did to the clear colour, undo it on the way out.
  useEffect(
    () => () => {
      if (tinted.current) gl.setClearColor(BLACK, 1);
    },
    [gl],
  );

  useFrame((state, delta) => {
    const group = root.current;
    // Looked up here rather than closed over from render: a Map hit, and the
    // one shape React's compiler will let a frame callback write to. Everything
    // below writes — uniforms, draw ranges, a clear colour.
    const live = tunnelResources(radial, count, compact);
    if (!group || !live) return;

    const { path, build } = live;
    const progress = worksProgress(scrollY.current);

    // Above the section, or before it has been measured. Nothing is drawn and
    // nothing is written — the camera is already where the rigs put it, because
    // they run every frame whether this does or not.
    const active = progress > 0;

    group.visible = active;
    flight.active = active;

    if (!active) {
      if (tinted.current) {
        gl.setClearColor(BLACK, 1);
        tinted.current = false;
      }
      return;
    }

    const t = progress > 1 ? 1 : progress;
    const s = flightDistance(count, t, compact);
    const fr = frameAt(path, s, scratch.frame);

    // ── The wall's grid, coming up as the About section's goes out ────────
    //
    // The two are one lattice on one plane at one level — see {@link WALL_Z} —
    // so the handover is a cross-fade or it is nothing. Drawn at full strength
    // from the first frame, this one is simply laid on top of the copy that is
    // still going out, and the grid is half as bright again for as long as
    // that takes: a flare in the middle of the move the fade exists to hide.
    //
    // Safe to run on the whole material rather than on the opening stretch of
    // it, and that is the draw range's doing rather than luck: everything the
    // frame can see for the whole of this window is flat wall, because the
    // preset is held to a run long enough to keep it so, and everything past
    // the throat is behind the shell.
    live.gridMat.uniforms.uOpacity.value =
      handover <= 0 ? 1 : smoothstep((t * flightVh) / handover);

    /* ---- the camera ------------------------------------------------- */

    const camera = state.camera;

    // ── The sway, taken rather than invented ─────────────────────────────
    //
    // Both halves of it, read before anything is written, because what is on
    // the camera right now *is* the sway. <ParallaxRig /> runs at priority 10 —
    // after this and after the composer — and <ScrollRig /> parks its pose on
    // ABOUT_POSE for the whole of the page below the About section, so what the
    // rig has left on the camera is that pose plus its offset. At that pose the
    // un-swayed orientation is the identity quaternion, which is what makes the
    // rotation readable the same way the position is: it is the whole of what
    // is there. (Below `md` no rig is mounted and <ScrollRig /> writes the pose
    // itself, so both come out as nothing — which is also right, since nothing
    // else sways down there either.)
    //
    // Taking them is the point. The wall this section opens on is the About
    // section's grid, so a sway of its own — of any size — would slide that
    // grid sideways on the frame the flight took it over and keep sliding it as
    // its own settled in. And the turn matters as much as the shift: the rig
    // looks at a target that moves a fraction of the offset with it, which is
    // only a few thousandths of a radian but lands three pixels out at the edge
    // of the frame and nothing at all in the middle — a mismatch shaped exactly
    // like the pointer, and so one you find by moving the mouse. The rig's own
    // damping is already in both numbers, so there is nothing left to ease.
    scratch.rig.subVectors(camera.position, ABOUT_EYE);

    // Unless the rig has not run yet: on the first frame after a reload deep
    // enough in the page to start inside this section, the camera is still
    // wherever the canvas made it and the difference is a hundred times a sway.
    // Nothing to be continuous with on that frame anyway.
    if (scratch.rig.lengthSq() > (fr.tube * 0.25) ** 2) {
      scratch.rig.setScalar(0);
      scratch.qSway.identity();
    } else {
      scratch.qSway.copy(camera.quaternion);
    }

    // The spine frame IS the down-the-tunnel orientation, and facing the wall
    // is that same frame pitched back 90 degrees — so the blend between them is
    // a pure pitch about a shared right vector, and the slerp is exact rather
    // than merely short.
    scratch.qWall.copy(fr.quat).multiply(ROT_X90);
    const aim = smoothstep(fr.aim);
    camera.quaternion.copy(scratch.qWall).slerp(fr.quat, aim);

    // ── …and then made the tunnel's own ──────────────────────────────────
    //
    // Taken as-is, the sway all but vanishes once the camera is looking down
    // the tube — see `TUNNEL.sway` for the arithmetic. So as the camera pitches
    // off the wall, the shift grows and the rig's turn gives way to one about
    // the tunnel's own pivot, both on the same ease: facing the wall `aim` is 0
    // and this is the rig's camera exactly, which is the handover above left
    // untouched. The rig's damping is still in the offset, and `aim` is a
    // function of the scroll, so neither end of this can step.
    scratch.rig.multiplyScalar(1 + (TUNNEL.sway - 1) * aim);

    // The turn that keeps the pivot where it was on the screen, in the
    // camera's own frame: it sat straight ahead, and the shift has left it
    // `-rig` to the side of where the camera now is. The shortest arc between
    // the two adds a roll only in the second order, which at a hundredth of a
    // radian is nothing.
    if (aim > 0) {
      const pivot: number = TUNNEL.swayPivot * TUNNEL.scale;
      if (Number.isFinite(pivot)) {
        scratch.fwd.set(-scratch.rig.x, -scratch.rig.y, -pivot).normalize();
        scratch.qTurn.setFromUnitVectors(LOOK, scratch.fwd);
      } else {
        scratch.qTurn.identity();
      }
      scratch.qSway.slerp(scratch.qTurn, aim);
    }

    // Taken off the un-swayed orientation, which is the basis the rig measured
    // its offset in — reading them here rather than after the turn below is the
    // difference between a handover that is exact and one that is merely close.
    scratch.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    scratch.up.set(0, 1, 0).applyQuaternion(camera.quaternion);

    // and now the sway's turn, in the camera's own frame so that it still means
    // left/right and up/down on the screen once the tunnel has rolled
    camera.quaternion.multiply(scratch.qSway);
    scratch.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);

    // The offset in that same basis rather than the world's. At the pose the
    // rig holds the two are the same pair of axes, so at the handover this is
    // the rig's camera exactly — position and orientation both.
    camera.position
      .copy(fr.pos)
      .addScaledVector(scratch.right, scratch.rig.x)
      .addScaledVector(scratch.up, scratch.rig.y);

    // <Posters /> projects against this a fraction of a priority later, and
    // three only refreshes the inverse of its own accord at render time
    camera.updateMatrixWorld();

    /* ---- how much of the tunnel to draw ------------------------------ */

    // One object spans the whole flight, so frustum culling can never help: the
    // visible stretch is a range of the index buffer instead. See
    // ../scene-core/geometry, which is what orders the indices to make it one.
    const reach = TUNNEL.fogFar * TUNNEL.scale;
    const [i0, i1] = visibleRange(build.sList, s, reach);

    const lineFrom = build.rowStartLine[i0];
    build.grid.setDrawRange(lineFrom, build.rowStartLine[i1 + 1] - lineFrom);

    const triFrom = build.rowStartTri[i0];
    build.shell.setDrawRange(triFrom, build.rowStartTri[i1 + 1] - triFrom);

    /* ---- the fluid --------------------------------------------------- */

    // eased towards what the contact says, over about a third of a second
    const dt = Math.min(delta, 0.1);
    const ease = Math.min(1, dt * 3);
    const f = fluid.current;
    f.calm += ((washCalm.on && washCalm.box ? 1 : 0) - f.calm) * ease;
    f.typing += ((washCalm.on && washCalm.typing ? 1 : 0) - f.typing) * ease;
    f.time += dt * (1 - (1 - CALM.typingPace) * f.typing);

    live.poolMat.uniforms.uTime.value = f.time;
    live.washMat.uniforms.uTime.value = f.time;
    live.washMat.uniforms.uDark.value = washCalm.dark;
    flight.fluidTime = f.time;

    let submersion = 0;

    if (live.poolFrame && path.pool != null) {
      const scale = TUNNEL.scale;
      const dPool = path.pool - s;

      submersion = submersionAt(dPool, scale);
      live.washMat.uniforms.uFade.value = submersion;

      // The pool's picture, for the walls to mirror: from when the first of
      // them it lights comes out of the fog until the wash hides them all.
      // The clock is set above, and the pointer's field was at 0, so it is the
      // picture the disc is drawn with this frame.
      const lit = POOL_REFLECTION.reach * fr.tube;
      if (live.poolImage && dPool < reach + lit && submersion < WASH_FULL) {
        gl.setRenderTarget(live.poolImage.target);
        gl.render(live.poolImage.scene, live.poolImage.camera);
        gl.setRenderTarget(null);
      }

      // The disc itself needs nothing here: it is always all there, and the
      // tunnel's fog takes it into the distance — see `FOG` in
      // ../scene-core/tunnelShader.

      // the water glows back up the last stretch of tunnel. The clear colour is
      // safe to take: this section is the only thing on screen while it holds
      // the camera, and the effect is undone the moment it lets go.
      const tint = (1 - smoothstep(dPool / (90 * scale))) * 0.8;
      gl.setClearColor(scratch.clear.copy(BLACK).lerp(POOL_TINT, tint), 1);
      tinted.current = true;
    }

    const pane = wash.current;
    if (pane) {
      pane.visible = submersion > 0.002;

      if (pane.visible) {
        const cam = camera as THREE.PerspectiveCamera;
        const h =
          2 * Math.tan((cam.fov * Math.PI) / 360) * WASH_DIST * WASH_OVERSCAN;

        pane.position
          .copy(camera.position)
          .addScaledVector(scratch.fwd, WASH_DIST);
        pane.quaternion.copy(camera.quaternion);
        pane.scale.set(h * cam.aspect, h, 1);

        // The calm patch, from the page box the contact published to the
        // pane's own uv: the pane is the screen, WASH_OVERSCAN bigger each way
        // about its middle, and its v runs up.
        const u = live.washMat.uniforms;
        const box = washCalm.box;
        const amount = f.calm * (CALM.amount + CALM.typing * f.typing);
        u.uCalmAmt.value = box ? amount : 0;

        if (box && amount > 0) {
          const { width: W, height: H } = state.size;
          const top = box.pageTop - scrollY.current;
          const toU = (x: number) => 0.5 + (x / W - 0.5) / WASH_OVERSCAN;
          const toV = (y: number) => 0.5 - (y / H - 0.5) / WASH_OVERSCAN;

          u.uCalm.value.set(
            toU(box.left),
            toV(top + box.height),
            toU(box.left + box.width),
            toV(top),
          );
          u.uCalmSoft.value = CALM.soft / WASH_OVERSCAN;
        }
      }
    }

    // Under the whole wash, the tube, its grid, the wall title and the disc
    // are out of sight and would still cost a draw each, over the whole
    // screen for the tube, every frame someone spends on the contact. The
    // posters and the pool's sim already stand down well before this.
    if (behind.current) behind.current.visible = submersion < WASH_FULL;

    flight.s = s;
    flight.progress = t;
    flight.submersion = submersion;
  }, 0.5);

  if (!res) return null;

  return (
    <group ref={root} visible={false}>
      <group ref={behind}>
        {/* the shell first: it writes depth, which is what stops the grid being
          an X-ray of every turn at once */}
        <mesh
          geometry={res.build.shell}
          material={res.shellMat}
          renderOrder={0}
          frustumCulled={false}
          // the geometry and the material outlive this node — see ../scene-core/resources
          dispose={null}
        />

        <lineSegments
          geometry={res.build.grid}
          material={res.gridMat}
          renderOrder={1}
          frustumCulled={false}
          dispose={null}
        />

        <WorksTitle count={count} />

        {res.poolFrame && (
          // a disc filling the tube's cross-section. It writes depth too, so it
          // hides the tunnel beyond it while near rings still draw in front of it
          <mesh
            ref={disc}
            material={res.poolMat}
            position={res.poolFrame.position}
            quaternion={res.poolFrame.quaternion}
            scale={res.poolFrame.radius}
            renderOrder={0}
            frustumCulled={false}
          >
            <circleGeometry args={[1, 96]} />
          </mesh>
        )}
      </group>

      {/* Once through the surface the same material takes the whole frame. A
          pane held in front of the camera rather than a fullscreen pass,
          because a pass would have to run outside <EffectComposer /> and so
          outside the bloom and the grain the rest of the page is graded
          through. */}
      <mesh
        ref={wash}
        material={res.washMat}
        renderOrder={20}
        frustumCulled={false}
        visible={false}
      >
        <planeGeometry args={[1, 1]} />
      </mesh>

      {stirPool && res.poolFrame && (
        <PoolFluid radial={radial} count={count} disc={disc} />
      )}

      <Posters radial={radial} count={count} images={images} />
      <Scrim />
      <Paper radial={radial} count={count} />
      <HudDriver count={count} />
    </group>
  );
}
