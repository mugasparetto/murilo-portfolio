"use client";

import { RefObject, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { SceneParams } from "../scene-core/params";
import { introWaveUniforms } from "../scene-core/introWave";
import { useThree, useFrame } from "@react-three/fiber";

import OutlinedSolid from "@/app/components/OutlinedSolid";
import {
  stepReflectFragment,
  stepReflectVertex,
} from "../scene-core/reflectionShader";
import { TERRAIN_GRID } from "../scene-core/gridShader";
import { SPOT, gridSpotUniforms } from "@/app/helpers/gridSpotlight";
import { groundSpotUniforms, registerStepSolids } from "../scene-core/groundSpot";
import {
  FIGURE_SHADOW,
  figureShadowUniforms,
  shadeLines,
} from "../scene-core/figureShadowShader";

import {
  VhWindow,
  useScrollVhAbsolute,
  progressInVhWindow,
} from "@/app/helpers/scroll"; // <- adjust path

import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { BREAKPOINTS, useBreakpoints } from "@/app/hooks/breakpoints";

import { introParts } from "@/app/loading/intro";
import type { DoorProjection } from "../scene-core/doorProjection";
import type { DoorImage } from "../scene-core/doorImage";
import { STEPS } from "../scene-core/doorRest";

// shared with doorRest, which works out where these stairs cut the door
const {
  width: stepWidth,
  height: stepHeight,
  depth: stepDepth,
  count: stepCount,
} = STEPS;

/**
 * Scroll progress past which the figure, and then the staircase itself, leave
 * the scene.
 *
 * Both are hidden, never unmounted. Unmounting is the only exit that doesn't
 * survive a scroll wobbling over the line: every crossing re-ran the figure's
 * mount (its material clones, the animation mixer's setup, the first skinned
 * draw's program) and back-and-forth scrolling near the threshold hitched.
 * Hidden, a crossing is one boolean.
 *
 * `visible = false` only skips the draw, though: R3F raycasts every object
 * that carries a handler and pays no attention to it. The figure is the one
 * interactive thing in here, so it switches its own pointer target off — once
 * it has walked through the door, which is well before this, and whenever
 * anything above it is hidden. See <HumanDestruction />.
 *
 * The staircase has no handler anywhere in <OutlinedSolid />, so there's no
 * phantom hit area to leave behind, and everything it costs per frame is gated
 * behind `active` below — the draw is the smaller half of that bill.
 */
const HUMAN_EXIT = 0.955;
/** the outlines' opacity, once the page's loader has let them in */
const LINE_OPACITY = 0.2;
const STEPS_EXIT = 0.999;

type Props = {
  params: SceneParams;
  /** the door's baked picture — the steps reflect it */
  doorImage: DoorImage;
  /** live door quad, written by <Door /> every frame */
  doorProjectionRef: RefObject<DoorProjection>;
  children?: React.ReactNode;
  scrollWindow: VhWindow;

  /** optional: if you scroll inside an element */
  scrollContainerRef?: RefObject<HTMLElement | null>;
};

export default function Steps({
  params,
  doorImage,
  doorProjectionRef,
  children,
  scrollWindow,
  scrollContainerRef,
}: Props) {
  const { size, gl } = useThree();
  const dpr = gl.getPixelRatio();

  const stepsRoot = useRef<THREE.Group>(null);
  const stepsPivot = useRef<THREE.Group>(null);
  const steps = useRef<THREE.Group>(null);

  /** Wraps the children (the figure) so the gate below can hide them. */
  const human = useRef<THREE.Group>(null);

  /**
   * Whether the staircase is still on screen. A ref, not state: the whole
   * point of hiding rather than unmounting is that a crossing costs nothing,
   * and re-rendering this component on each one would put the cost back.
   */
  const active = useRef(true);

  /** Window progress, read once a frame by the gate below and reused. */
  const progress = useRef(0);

  const scrollVh = useScrollVhAbsolute(scrollContainerRef);

  const { up } = useBreakpoints(BREAKPOINTS, { clientOnly: true });


  const stepScale = !up.md ? STEPS.scale.compact : STEPS.scale.md;

  // Shared geometry (fill)
  const stepGeometry = useMemo(
    () => new THREE.BoxGeometry(stepWidth, stepHeight, stepDepth, 1, 1, 1),
    [],
  );

  // Shared fat-line material for all steps
  const stepLineMat = useMemo(() => {
    const m = new LineMaterial({
      color: 0xe8e8e0,
      linewidth: 2,
      resolution: new THREE.Vector2(size.width * dpr, size.height * dpr),
    });
    m.depthTest = true;
    m.depthWrite = false;
    m.transparent = true;
    m.opacity = LINE_OPACITY;
    // the figure's shadow crosses the edges along with the faces
    shadeLines(m);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () =>
      introParts.steps.follow((k) => {
        stepLineMat.opacity = LINE_OPACITY * k;
      }),
    [stepLineMat],
  );

  const fillMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        // ⬇️ shared *objects* with the door's bake: useDoorImage redraws the
        // door into this texture every frame, so whatever the door shows is
        // what we reflect
        uDoorImage: doorImage.uDoorImage,
        uDoorImageRect: doorImage.uDoorImageRect,

        // door quad in world space, published by <Door /> each frame
        uDoorPos: { value: new THREE.Vector3() },
        uDoorRight: { value: new THREE.Vector3(1, 0, 0) },
        uDoorUp: { value: new THREE.Vector3(0, 1, 0) },
        uDoorHalfSize: { value: new THREE.Vector2(400, 800) },
        uDoorStrength: { value: 0 },

        uIntensity: { value: params.reflectIntensity },
        uFalloff: { value: params.reflectFalloff },
        uRoughness: { value: params.reflectRoughness },
        uFacing: { value: params.reflectFacing },
        uTopBoost: { value: params.reflectTopBoost },
        uReach: { value: params.reflectReach },
        uSpread: { value: params.reflectSpread },
        uEdgeSoft: { value: params.reflectEdgeSoft },

        uTopStart: { value: 0.25 },
        uTopEnd: { value: 1 },

        // ---- grid: same columns as the terrain, same width, same colour ----
        uGridWidth: { value: params.w },
        uGrid: { value: TERRAIN_GRID },
        uGridOffset: { value: params.stepGridOffset },
        uGridLineWidth: { value: params.lineWidth * dpr },
        uGridLineColor: { value: new THREE.Color(0xe8e8e0) },
        uFillColor: { value: new THREE.Color(0x000000) },
        // the page's intro: see scene-core/introWave
        ...introWaveUniforms(params),

        // ---- hover spotlight: the terrain's, shared objects ----
        ...gridSpotUniforms,
        uSpotRadius: { value: SPOT.terrain.radius },
        ...groundSpotUniforms,
        uSpotGain: { value: SPOT.terrain.gain },
        uSpotWiden: { value: SPOT.terrain.widen },
        uSpotWash: { value: SPOT.terrain.wash },

        // the figure's shadow: shared objects, written by the figure
        ...figureShadowUniforms,

        // inactive until something drives clipRef (see below)
        uClipPlanePoint: { value: new THREE.Vector3() },
        uClipPlaneNormal: { value: new THREE.Vector3(0, 0, 1) },
        uClipPlaneSide: { value: 0.0 },
      },
      vertexShader: stepReflectVertex,
      fragmentShader: stepReflectFragment,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorImage]);

  // keep resolution current (LineMaterial)
  useEffect(() => {
    stepLineMat.resolution.set(size.width * dpr, size.height * dpr);
  }, [stepLineMat, size.width, size.height, dpr]);

  // Shared line geometry for all steps (Edges of the box)
  const stepLineGeo = useMemo(() => {
    const edges = new THREE.EdgesGeometry(stepGeometry);
    const pos = (edges.attributes.position as THREE.BufferAttribute)
      .array as Float32Array;

    const g = new LineSegmentsGeometry();
    g.setPositions(pos);

    edges.dispose();
    return g;
  }, [stepGeometry]);

  // Cleanup shared resources
  useEffect(() => {
    return () => {
      stepGeometry.dispose();
      stepLineGeo.dispose();
      stepLineMat.dispose();
      fillMat.dispose();
    };
  }, [stepGeometry, stepLineGeo, stepLineMat, fillMat]);

  // Recenter pivot once after mount
  useEffect(() => {
    if (!steps.current || !stepsPivot.current) return;

    steps.current.position.set(0, 0, 0);

    const box = new THREE.Box3().setFromObject(steps.current);
    const center = new THREE.Vector3();
    box.getCenter(center);

    stepsPivot.current.position.copy(center);
    steps.current.position.sub(center);

    /**
     * setFromObject() caches a bounding box on every SkinnedMesh it walks, and
     * it computes that box from whatever pose is current — here, the bind pose,
     * which for this model is ~100x smaller than the animated one.
     * SkinnedMesh.raycast() then uses that stale box to reject rays, so the
     * human would silently stop responding to hover and clicks. Drop the caches
     * this walk just created and let three rebuild them from the live pose.
     */
    steps.current.traverse((obj) => {
      // three treats both as nullable at runtime; @types/three doesn't
      const skinned = obj as unknown as {
        isSkinnedMesh?: boolean;
        boundingBox: THREE.Box3 | null;
        boundingSphere: THREE.Sphere | null;
      };

      if (skinned.isSkinnedMesh) {
        skinned.boundingBox = null;
        skinned.boundingSphere = null;
      }
    });
  }, []);

  // Update transform when params change
  useEffect(() => {
    if (!stepsRoot.current || !stepsPivot.current) return;

    stepsRoot.current.position.set(
      params.stepX,
      !up.md ? params.stepY + STEPS.compactDrop : params.stepY,
      params.stepZ,
    );
    stepsPivot.current.rotation.y = params.rotY;
    stepsPivot.current.rotation.x = params.rotZ;
    stepsPivot.current.scale.setScalar(stepScale);
  }, [
    params.stepX,
    params.stepY,
    params.stepZ,
    params.rotY,
    params.rotZ,
    up.md,
    stepScale,
  ]);

  const stepGroups = useRef<THREE.Group[]>([]);
  stepGroups.current = [];
  const registerStepGroup = (el: THREE.Group | null) => {
    if (el) stepGroups.current.push(el);
  };

  /**
   * Declared before the three loops below, and so subscribed before them:
   * whatever it decides holds for the rest of the frame. The staircase can
   * never come back mid-frame and be drawn from the transforms it had when it
   * left.
   */
  useFrame(() => {
    const t = progressInVhWindow(scrollVh.current, scrollWindow);
    progress.current = t;

    const staircase = t < STEPS_EXIT;
    active.current = staircase;
    if (stepsRoot.current) stepsRoot.current.visible = staircase;

    if (human.current) human.current.visible = t < HUMAN_EXIT;

    // the ground keeps his shadow only while the stairs stand on it
    figureShadowUniforms.uFigureGround.value =
      1 - THREE.MathUtils.smoothstep(t * stepCount, 0, FIGURE_SHADOW.groundLift);
  });

  // Door look/time/colors ride along on the shared uniform objects, so all we
  // have to push is where the door actually is and how it should read.
  useFrame(() => {
    if (!active.current) return;

    const u = fillMat.uniforms;
    const door = doorProjectionRef.current;

    if (door) {
      // upright, whichever way the door is turned: uDoorRight and uDoorUp stay
      // the world's own axes
      (u.uDoorPos.value as THREE.Vector3).copy(door.upright);
      (u.uDoorHalfSize.value as THREE.Vector2).copy(door.halfSize);
      u.uDoorStrength.value = door.strength;
    }

    // GUI mutates params in place, so re-read them to keep the knobs live
    u.uIntensity.value = params.reflectIntensity;
    u.uFalloff.value = params.reflectFalloff;
    u.uRoughness.value = params.reflectRoughness;
    u.uFacing.value = params.reflectFacing;
    u.uTopBoost.value = params.reflectTopBoost;
    u.uReach.value = params.reflectReach;
    u.uSpread.value = params.reflectSpread;
    u.uEdgeSoft.value = params.reflectEdgeSoft;

    // same sources as the terrain's grid, so the two can never drift apart
    u.uGridLineWidth.value = params.lineWidth * gl.getPixelRatio();
    u.uGridWidth.value = params.w;
    u.uGridOffset.value = params.stepGridOffset;
  });

  useEffect(() => {
    gl.localClippingEnabled = true;
  }, [gl]);

  // the hover spotlight lands on the steps' solid faces — see
  // scene-core/groundSpot
  useEffect(() => {
    registerStepSolids(steps.current, fillMat);
    return () => registerStepSolids(null, null);
  }, [fillMat]);

  useFrame(() => {
    if (!active.current) return;

    // ---- GLOBAL MOTION ----
    // how far the staircase travels overall
    const totalSteps = stepCount;
    const travel = progress.current * totalSteps;

    const offsetY = travel * stepHeight;
    const offsetZ = travel * -stepDepth;

    stepGroups.current.forEach((step, i) => {
      // base position (static staircase)
      const baseY = i * stepHeight;
      const baseZ = -i * stepDepth;

      // everyone moves together
      step.position.set(0, baseY + offsetY, baseZ + offsetZ);
    });
  });

  // shared plane object used by LineMaterial (and optionally other materials)
  const clipPlane = useMemo(() => new THREE.Plane(), []);

  const clipRef = useRef<THREE.Object3D>(null);
  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpNormal = useMemo(() => new THREE.Vector3(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);

  useFrame(() => {
    if (!active.current || !clipRef.current) return;

    clipRef.current.getWorldPosition(tmpPos);
    clipRef.current.getWorldQuaternion(tmpQuat);
    tmpNormal.set(0, 0, 1).applyQuaternion(tmpQuat).normalize();

    // update the Three.Plane (world space)
    clipPlane.setFromNormalAndCoplanarPoint(tmpNormal, tmpPos);

    (fillMat.uniforms.uClipPlanePoint.value as THREE.Vector3).copy(tmpPos);
    (fillMat.uniforms.uClipPlaneNormal.value as THREE.Vector3).copy(tmpNormal);

    fillMat.uniforms.uClipPlaneSide.value = -1.0; // or -1.0
  });

  useEffect(() => {
    if (!clipRef.current) return;
  }, []);

  return (
    <group ref={stepsRoot}>
      <group ref={stepsPivot}>
        <group ref={steps}>
          <group ref={registerStepGroup} position={[0, 0, 0]}>
            <OutlinedSolid
              geometry={stepGeometry}
              lineMaterial={stepLineMat}
              position={[0, 0, 0]}
              wireScale={1.002}
              polygonOffset
              polygonOffsetFactor={1}
              polygonOffsetUnits={1}
              fillMaterial={fillMat}
              scale={[1, 1, STEPS.depthScale]}
            />
            <group ref={human}>{children}</group>
          </group>
          {Array.from({ length: stepCount - 1 }).map((_, i) => (
            <group
              key={i}
              ref={registerStepGroup}
              position={[0, (i + 1) * stepHeight, -(i + 1) * stepDepth]}
            >
              <OutlinedSolid
                geometry={stepGeometry}
                lineMaterial={stepLineMat}
                position={[0, 0, 0]}
                wireScale={1.002}
                polygonOffset
                polygonOffsetFactor={1}
                polygonOffsetUnits={1}
                fillMaterial={fillMat}
                scale={[1, 1, STEPS.depthScale]}
              />
            </group>
          ))}
        </group>
      </group>
    </group>
  );
}
