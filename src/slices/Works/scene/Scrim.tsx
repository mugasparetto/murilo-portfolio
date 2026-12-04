"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { useDetail } from "./workDetail";

/**
 * The black over the tunnel while a work is open, drawn in the scene rather
 * than over the canvas, so the open work's poster (./Paper) can be on top of
 * it: a pane held in front of the camera, after the posters on the wall (2)
 * and before the sheet (3), testing no depth — the way the submerged wash is
 * hung in <Scene />. It goes through the composer with the rest, so the
 * tunnel's bloom dims under it too.
 *
 * In once the poster has come off its wall, out at once on close: the sheet
 * flies back over it either way.
 *
 * Runs at 0.6, after <Scene /> has placed the camera (0.5).
 */

/** how dark, at most */
const DARK = 0.82;

/** in: after a wait, slowly; out: at once, quicker — in s */
const IN = { delay: 0.55, duration: 0.9 };
const OUT = { delay: 0, duration: 0.5 };

/** how far in front of the camera it hangs — well clear of `near` */
const DIST = 120;

const easeOut = (x: number) => 1 - (1 - x) ** 2;

export default function Scrim() {
  const pane =
    useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>(null);

  /** where the fade is: from what, to what, since when (clock s) */
  const fade = useRef({ on: false, from: 0, at: 0, value: 0, still: false });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      fade.current.still = mq.matches;
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const fwd = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const mesh = pane.current;
    if (!mesh) return;

    const f = fade.current;
    const now = state.clock.elapsedTime;
    const on = useDetail.getState().shown >= 0;

    // a change of mind mid-way runs on from where it had got to
    if (on !== f.on) {
      f.on = on;
      f.from = f.value;
      f.at = now;
    }

    const { delay, duration } = on ? IN : OUT;
    const x = f.still
      ? 1
      : Math.min(1, Math.max(0, (now - f.at - delay) / duration));
    const to = on ? 1 : 0;
    f.value = f.from + (to - f.from) * easeOut(x);

    mesh.material.opacity = f.value * DARK;
    mesh.visible = f.value > 0.001;
    if (!mesh.visible) return;

    const cam = state.camera as THREE.PerspectiveCamera;
    const h = 2 * Math.tan((cam.fov * Math.PI) / 360) * DIST * 1.05;

    cam.getWorldDirection(fwd);
    mesh.position.copy(cam.position).addScaledVector(fwd, DIST);
    mesh.quaternion.copy(cam.quaternion);
    mesh.scale.set(h * cam.aspect, h, 1);
  }, 0.6);

  return (
    <mesh
      ref={pane}
      // over the posters on the wall (2), under the open one's sheet (3)
      renderOrder={2.5}
      frustumCulled={false}
      visible={false}
    >
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        color={0x000000}
        transparent
        opacity={0}
        depthTest={false}
        depthWrite={false}
        fog={false}
        toneMapped={false}
      />
    </mesh>
  );
}
