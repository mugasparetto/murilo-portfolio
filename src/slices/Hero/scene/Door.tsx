"use client";

import { RefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { SceneParams } from "../scene-core/params";

import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";

import { useFrame, useThree } from "@react-three/fiber";

import { BREAKPOINTS, useBreakpoints } from "@/app/hooks/breakpoints";

import {
  VhWindow,
  useScrollVhAbsolute,
  progressInVhWindow,
} from "@/app/helpers/scroll"; // <- adjust path

import { intro, introScene, markDoorDrawn } from "@/app/loading/intro";
import type { DoorProjection } from "../scene-core/doorProjection";
import {
  COMPACT_DOOR,
  DOOR_HEIGHT,
  DOOR_WIDTH,
  doorRestRect,
  restCamera,
} from "../scene-core/doorRest";
import {
  DOOR_CALM,
  placeDoorForm,
  stepDoorForm,
  useDoorForm,
} from "./doorStretch";

type Props = {
  params: SceneParams;
  displayMat: THREE.ShaderMaterial;
  pointerUvRef: React.RefObject<THREE.Vector2 | null>;
  /** whether the pointer is stirring the fluid: over the door, at rest */
  pointerActiveRef: React.RefObject<boolean>;
  /** whether the pointer is over the door at all, for <Sky /> */
  hoveredRef: React.RefObject<boolean>;

  scrollWindow: VhWindow;

  /** written every frame so <Steps /> can reflect this door */
  doorProjectionRef?: RefObject<DoorProjection>;

  /** optional: if you scroll inside an element */
  scrollContainerRef?: RefObject<HTMLElement | null>;
};

const BLOOM_LAYER = 1;

/**
 * When it is drawn. At rest before everything else that is transparent, and so
 * behind the terrain and the stars that are nearer than it. Stretched for its
 * form it reaches into the ridges at the sides, and the stars would speckle the
 * type, so then it goes after them all. Neither writes depth, so that is all
 * it takes; the steps and the figure do, and stay in front.
 */
const ORDER = { rest: -1, open: 30 };

// in ../scene-core/doorRest with the rest of its resting geometry, which the
// page's intro draws its outline from
export { DOOR_HEIGHT, DOOR_WIDTH };

/**
 * The door always faces the camera: square on to the screen, so it is a true
 * rectangle there however the camera is pitched or swayed. It turns about the
 * middle of its foot, which is what stays put on the steps.
 *
 * Writes the point `along` the door from its foot into `out`.
 */
function fromFoot(
  out: THREE.Vector3,
  foot: THREE.Vector3,
  facing: THREE.Quaternion,
  along: number,
) {
  return out.set(0, along, 0).applyQuaternion(facing).add(foot);
}

export default function Door({
  params,
  displayMat,
  pointerUvRef,
  pointerActiveRef,
  hoveredRef,
  scrollWindow,
  doorProjectionRef,
  scrollContainerRef,
}: Props) {
  const { size, camera, gl, pointer } = useThree();
  const dpr = gl.getPixelRatio();
  const { up } = useBreakpoints(BREAKPOINTS, { clientOnly: true });
  const doorRef = useRef<THREE.Mesh>(null);

  const scrollVh = useScrollVhAbsolute(scrollContainerRef);

  const doorGeometry = useMemo(
    () => new THREE.BoxGeometry(DOOR_WIDTH, DOOR_HEIGHT, 1),
    [],
  );

  const lineMat = useMemo(() => {
    const m = new LineMaterial({
      color: 0xffffff,
      linewidth: 2,
      resolution: new THREE.Vector2(size.width, size.height),
    });
    m.depthTest = true;
    m.depthWrite = false;
    m.transparent = true;
    m.opacity = 1.0;
    return m;
  }, [size.width, size.height]);

  // Over the steps while the intro is loading: see `intro.doorOver`. The fluid
  // still writes its depth there, which is what keeps the mountains and the
  // terrain behind it from being drawn over it, so it passes the test whatever
  // is in front rather than going without one. Before the first frame.
  useLayoutEffect(() => {
    const place = (over: boolean) => {
      lineMat.setValues({ depthTest: !over });
      displayMat.setValues({
        depthFunc: over ? THREE.AlwaysDepth : THREE.LessEqualDepth,
      });
    };
    place(intro.doorOver);
    introScene.placeDoor = place;
    return () => {
      if (introScene.placeDoor === place) introScene.placeDoor = null;
    };
  }, [lineMat, displayMat]);

  useEffect(() => {
    lineMat.resolution.set(size.width * dpr, size.height * dpr);
  }, [lineMat, size.width, size.height, dpr]);

  useEffect(() => {
    if (!doorRef.current) return;
    doorRef.current.layers.enable(BLOOM_LAYER);
  }, []);

  const lineGeo = useMemo(() => {
    const edges = new THREE.EdgesGeometry(doorGeometry);
    const pos = (edges.attributes.position as THREE.BufferAttribute)
      .array as Float32Array;

    const g = new LineSegmentsGeometry();
    g.setPositions(pos);

    edges.dispose();
    return g;
  }, [doorGeometry]);

  const wire = useMemo(() => {
    const w = new LineSegments2(lineGeo, lineMat);
    w.computeLineDistances();
    w.frustumCulled = false;
    // The intro's handover: the HTML outline over this one can go once this
    // has been drawn. Once, and then it puts the default back.
    if (!intro.doorDrawn) {
      w.onAfterRender = () => {
        w.onAfterRender = THREE.Object3D.prototype.onAfterRender;
        markDoorDrawn();
      };
    }
    return w;
  }, [lineGeo, lineMat]);

  useEffect(() => {
    return () => {
      doorGeometry.dispose();
      displayMat.dispose();
      lineGeo.dispose();
      lineMat.dispose();
    };
  }, [doorGeometry, displayMat, lineGeo, lineMat]);

  const scale = useMemo(() => {
    return !up.md
      ? { x: COMPACT_DOOR.scaleX, y: COMPACT_DOOR.scaleY }
      : { x: params.doorScaleX, y: params.doorScaleY };
  }, [up.md, params.doorScaleX, params.doorScaleY]);

  const x = !up.md ? 0 : params.doorX;
  const y = !up.md ? params.doorY + COMPACT_DOOR.lift : params.doorY;
  const z = params.doorZ;
  // half its height at rest, and the middle of its foot, which it turns about
  const half = (DOOR_HEIGHT * scale.y) / 2;
  const foot = useMemo(
    () => new THREE.Vector3(x, y - half, z),
    [x, y, z, half],
  );

  // how much of the door's height the top step covers, from its foot
  const covered = useMemo(() => {
    const rect = doorRestRect(!up.md);
    return 1 - rect.height / (rect.foot - rect.top);
  }, [up.md]);

  // The door's size on screen at rest, which is what its form is laid out from
  // (./doorStretch). Seen by the resting camera, so neither the scroll nor the
  // sway is in it; that camera is square, and its fov vertical, so both of its
  // axes are in half screen heights.
  useEffect(() => {
    const parent = doorRef.current?.parent;
    if (!parent) return;

    parent.updateWorldMatrix(true, false);
    const see = (along: number) =>
      fromFoot(new THREE.Vector3(), foot, restCamera().quaternion, along)
        .applyMatrix4(parent.matrixWorld)
        .project(restCamera());

    const h = ((see(2 * half).y - see(0).y) * size.height) / 2;

    useDoorForm.setState({
      // it faces that camera, so it keeps its own proportions on screen
      rest: { w: (h * DOOR_WIDTH * scale.x) / (2 * half), h },
    });
  }, [foot, half, scale.x, params.groupY, size.height]);

  // read live, off the query itself: this only ever runs in the browser
  const stillQuery = useMemo(
    () => window.matchMedia("(prefers-reduced-motion: reduce)"),
    [],
  );

  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpScale = useMemo(() => new THREE.Vector3(), []);
  const rayOrigin = useMemo(() => new THREE.Vector3(), []);
  const rayDir = useMemo(() => new THREE.Vector3(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    (displayMat.uniforms.uCalmLook.value as THREE.Vector4).copy(DOOR_CALM);
  }, [displayMat]);

  useFrame((_, delta) => {
    const mesh = doorRef.current;
    if (!mesh) return;

    // stretched for its form, or on its way there or back
    const still = stillQuery.matches;
    const form = stepDoorForm(delta, still);

    // scroll closes the door from top and bottom toward the middle. The quad
    // and its outline shrink, while the shader crops the UVs by the same
    // amount, so the picture stays still and the edges mask it off.
    const t = progressInVhWindow(scrollVh.current, scrollWindow); // 0..1 in this vh window
    const openness = 1 - t;
    const visible = t < 0.999;

    const u = displayMat.uniforms;
    u.uOpen.value = openness * form.tall;
    u.uWide.value = form.picture;
    u.uAspect.value = form.aspect;
    u.uCalm.value = form.calm;
    // the form's ripple, or the one the page's intro sends across at 100%
    const { ripple } = intro;
    if (ripple.gain > 0 && !form.busy) {
      (u.uRipple.value as THREE.Vector2).set(ripple.at, ripple.gain);
    } else {
      (u.uRipple.value as THREE.Vector2).set(form.rippleAt, form.ripple);
    }

    // the page's intro: the step coming up over the foot, see `intro.stepUp`
    const cut = intro.doorOver ? covered * intro.stepUp : 0;
    u.uFoot.value = cut;

    const sx = scale.x * form.wide;
    const sy = scale.y * openness * form.tall;
    // it closes to its middle, but is taller or shorter from its foot
    const lift = half * openness * (form.tall - 1);

    mesh.renderOrder = form.busy ? ORDER.open : ORDER.rest;
    wire.renderOrder = form.busy ? ORDER.open + 1 : 0;

    // this frame's camera: both rigs have placed it by now (<ParallaxRig />
    // does so after the draw, for the next one)
    mesh.quaternion.copy(camera.quaternion);
    fromFoot(mesh.position, foot, mesh.quaternion, half + lift);
    mesh.scale.set(sx, sy, 1);
    mesh.visible = visible;
    wire.quaternion.copy(mesh.quaternion);
    // the outline's foot goes up with the cut, and its top stays
    wire.position
      .set(0, half * cut, 3)
      .applyQuaternion(mesh.quaternion)
      .add(mesh.position);
    wire.scale.set(sx, sy * (1 - cut), 1);
    wire.visible = visible;

    // publish the live quad so <Steps /> can reflect this material.
    // taken from the world matrix, so the group offset, the mobile overrides
    // and the shrink above are all baked in.
    const proj = doorProjectionRef?.current;
    if (!proj) return;

    mesh.updateWorldMatrix(true, false);
    mesh.matrixWorld.decompose(proj.position, tmpQuat, tmpScale);

    // where it would be if it stood upright, for the reflections
    proj.upright.set(x, y + lift, z);
    mesh.parent?.localToWorld(proj.upright);

    proj.right.set(1, 0, 0).applyQuaternion(tmpQuat).normalize();
    proj.up.set(0, 1, 0).applyQuaternion(tmpQuat).normalize();
    proj.normal.set(0, 0, 1).applyQuaternion(tmpQuat).normalize();
    proj.halfSize.set(
      DOOR_WIDTH * Math.abs(tmpScale.x) * 0.5,
      DOOR_HEIGHT * Math.abs(tmpScale.y) * 0.5,
    );
    // and, while the page loads, only as much light as the door holds
    proj.strength = visible ? openness * intro.light : 0;

    if (form.busy) {
      placeDoorForm(proj, camera, size.width, size.height, still);
    }

    // --- pointer -> door UV, solved rather than raycast.
    //
    // This used to be R3F pointer handlers on the mesh, which put the door in
    // the interaction list and cost a raycast plus an event object on every
    // pointermove. The door is a flat quad and we already have it in world
    // space, so a ray/plane solve is exact, allocation-free, and runs once a
    // frame instead of once an event.
    const uv = pointerUvRef.current;
    let inside = false;

    if (uv && visible && proj.halfSize.x > 0 && proj.halfSize.y > 0) {
      rayOrigin.setFromMatrixPosition(camera.matrixWorld);
      rayDir
        .set(pointer.x, pointer.y, 0.5)
        .unproject(camera)
        .sub(rayOrigin)
        .normalize();

      const facing = rayDir.dot(proj.normal);

      if (Math.abs(facing) > 1e-6) {
        const distance =
          hit.copy(proj.position).sub(rayOrigin).dot(proj.normal) / facing;

        if (distance > 0) {
          hit
            .copy(rayOrigin)
            .addScaledVector(rayDir, distance)
            .sub(proj.position);

          const du = hit.dot(proj.right) / (proj.halfSize.x * 2) + 0.5;
          const dv = hit.dot(proj.up) / (proj.halfSize.y * 2) + 0.5;

          inside = du >= 0 && du <= 1 && dv >= 0 && dv <= 1;
          // these are across the visible window; the sim wants the whole door,
          // so undo the mask's crop to land the splat under the cursor
          if (inside) uv.set(du, 0.5 + (dv - 0.5) * openness);
        }
      }
    }

    hoveredRef.current = inside;
    // Not while it is stretched: the sim is the door's shape, so a stir would
    // be pulled into a smear, and there is type over it.
    pointerActiveRef.current = inside && !form.busy;
  });

  return (
    <group>
      <mesh ref={doorRef} geometry={doorGeometry} material={displayMat} />
      <primitive object={wire} />
    </group>
  );
}
