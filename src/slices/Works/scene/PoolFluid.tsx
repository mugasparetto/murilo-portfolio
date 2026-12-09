"use client";

import { type RefObject, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { useFluidMaterials } from "@/app/components/FluidMaterial";
import { defaultParams } from "@/slices/Hero/scene-core/params";

import { TUNNEL } from "../scene-core/presets";
import { tunnelResources } from "../scene-core/resources";
import { flight } from "./flight";

/**
 * The hero door's pointer fluid, on the pool's surface.
 *
 * The same sim the door runs (`useFluidMaterials`), with the door's settings,
 * painted by the pointer where it crosses the disc. The sim's own display
 * material is never drawn: the disc's (`poolMat`, ./scene-core/tunnelShader,
 * `STIR`) samples the field it leaves, and is handed it once a frame.
 *
 * Mounted only from `lg` up with a fine pointer — see <Scene />. A finger on
 * the disc is a scroll, as it is on the door, and below `lg` the flight is the
 * page's own scroll the whole way down. Unmounted, the disc goes back to a
 * still field, which is what it shows with nothing bound.
 *
 * Square, where the door's is 1:2: the disc is a circle in a square of uv.
 * And only run while the disc is within the tunnel's drawn reach and not yet
 * under the wash — anywhere else nothing on screen samples it.
 */

/** sim texels across the disc */
const SIM = 512;

export default function PoolFluid({
  radial,
  count,
  disc,
}: {
  radial: number;
  count: number;
  /** the pool's surface, as <Scene /> mounts it */
  disc: RefObject<THREE.Mesh | null>;
}) {
  const pointerUvRef = useRef<THREE.Vector2 | null>(new THREE.Vector2());
  const pointerActiveRef = useRef(false);
  const enabledRef = useRef(false);

  const scratch = useMemo(
    () => ({
      origin: new THREE.Vector3(),
      far: new THREE.Vector3(),
      inverse: new THREE.Matrix4(),
    }),
    [],
  );

  // At 0.55: after <Scene /> has put the camera in the tunnel (0.5) and before
  // the composer draws with it (1). Any earlier and the camera is the pose
  // <ParallaxRig /> parks it on at 10 for the rest of the page, which is not
  // the one on screen. The sim steps at 0, so it takes this on the next frame,
  // as the door's does.
  useFrame((state) => {
    // never `compact` here: this is only mounted from `lg` up
    const live = tunnelResources(radial, count, false);
    const path = live?.path;
    const mesh = disc.current;

    const near =
      !!mesh &&
      path?.pool != null &&
      flight.active &&
      flight.submersion < 0.99 &&
      path.pool - flight.s < TUNNEL.fogFar * TUNNEL.scale;

    enabledRef.current = near;
    pointerActiveRef.current = false;
    if (!near || !mesh) return;

    // The pointer's ray, taken into the disc's own space through its world
    // matrix — which carries whatever the section's groups put round it, and
    // its radius as a scale — where the disc is the unit circle at z = 0.
    const { origin, far, inverse } = scratch;
    const camera = state.camera;

    inverse.copy(mesh.matrixWorld).invert();
    origin.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
    far
      .set(state.pointer.x, state.pointer.y, 0.5)
      .unproject(camera)
      .applyMatrix4(inverse)
      .sub(origin);

    if (Math.abs(far.z) < 1e-9) return;
    const t = -origin.z / far.z;
    if (t <= 0) return;

    const x = origin.x + far.x * t;
    const y = origin.y + far.y * t;
    if (x * x + y * y > 1) return;

    // circleGeometry's uv: the unit disc laid over 0..1
    pointerUvRef.current?.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
    pointerActiveRef.current = true;
  }, 0.55);

  const { displayMat } = useFluidMaterials({
    config: {
      brushSize: defaultParams.brushSize,
      brushStrength: defaultParams.brushStrength,
      distortionAmount: defaultParams.distortionAmount,
      fluidDecay: defaultParams.fluidDecay,
      trailLength: defaultParams.trailLength,
      stopDecay: defaultParams.stopDecay,
      color1: defaultParams.color1,
      color2: defaultParams.color2,
      color3: defaultParams.color3,
      color4: defaultParams.color4,
      colorIntensity: defaultParams.colorIntensity,
      softness: defaultParams.softness,
    },
    simWidth: SIM,
    simHeight: SIM,
    pointerUvRef,
    pointerActiveRef,
    enabledRef,
  });

  // After the sim, so the disc gets the field it wrote this frame.
  useFrame(() => {
    const live = tunnelResources(radial, count, false);
    if (live) live.poolMat.uniforms.iFluid.value = displayMat.uniforms.iFluid.value;
  });

  // and still again once this goes
  useEffect(
    () => () => {
      const live = tunnelResources(radial, count, false);
      if (live) live.poolMat.uniforms.iFluid.value = null;
    },
    [radial, count],
  );

  return null;
}
