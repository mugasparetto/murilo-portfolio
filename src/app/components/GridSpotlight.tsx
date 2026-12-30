"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

import { SPOT, gridSpotUniforms } from "@/app/helpers/gridSpotlight";
import { useDetail } from "@/slices/Works/scene/workDetail";

const { damp } = THREE.MathUtils;

/**
 * Drives the grids' hover spotlight — see ../helpers/gridSpotlight. Mounted
 * once, under the canvas.
 *
 * Mouse and pen only: a finger has no hover, and a light that jumped to every
 * tap and stayed there would read as a bug. The cursor is read off the window
 * rather than the canvas's event source, so the light follows it over the
 * page's own UI too — the ground is still under there.
 *
 * Out while a work is open in the tunnel: the cursor is on the work then, and
 * the wall is only what is behind it. `held` rather than `shown`, so it stays
 * out from one work to the next as well.
 */
export default function GridSpotlight() {
  /** the cursor in CSS pixels, or null while there is none over the page */
  const cursor = useRef<{ x: number; y: number } | null>(null);
  const ndc = useRef(new THREE.Vector2());
  const strength = useRef(0);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      cursor.current = { x: e.clientX, y: e.clientY };
    };

    const onOut = (e: PointerEvent) => {
      // out of the window altogether
      if (!e.relatedTarget) cursor.current = null;
    };

    const onBlur = () => {
      cursor.current = null;
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);
    window.addEventListener("blur", onBlur);

    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onOut);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  useFrame((state, delta) => {
    // a long stall would otherwise land the light in one step
    const dt = Math.min(delta, 0.1);

    const c = cursor.current;
    if (c) {
      // the cursor in NDC
      const { width, height, left, top } = state.size;
      const tx = ((c.x - left) / Math.max(width, 1)) * 2 - 1;
      const ty = 1 - ((c.y - top) / Math.max(height, 1)) * 2;

      // arriving from nowhere: start where the cursor is, not glide in from
      // wherever it last left
      if (strength.current < 0.01) {
        ndc.current.set(tx, ty);
      } else {
        ndc.current.x = damp(ndc.current.x, tx, SPOT.follow, dt);
        ndc.current.y = damp(ndc.current.y, ty, SPOT.follow, dt);
      }
    }

    const on = c !== null && !useDetail.getState().held;
    strength.current = damp(
      strength.current,
      on ? 1 : 0,
      on ? SPOT.fadeIn : SPOT.fadeOut,
      dt,
    );
    if (!on && strength.current < 0.001) strength.current = 0;

    // The ray through that point, in view space: where the projection puts
    // NDC (x, y) at a depth of 1. Off the projection alone, so it is right
    // whatever the rigs do to the camera's pose after this runs.
    const e = state.camera.projectionMatrix.elements;
    gridSpotUniforms.uSpotRay.value.set(
      (ndc.current.x + e[8]) / e[0],
      (ndc.current.y + e[9]) / e[5],
      -1,
      strength.current,
    );
  });

  return null;
}
