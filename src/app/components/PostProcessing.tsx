"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import {
  EffectComposer,
  Bloom,
  Vignette,
  Noise,
  SMAA,
} from "@react-three/postprocessing";
import {
  BloomEffect,
  EffectPass,
  SMAAEffect,
  type Effect,
  type EffectComposer as Composer,
} from "postprocessing";

import { isUsable } from "@/app/loading/firstUse";
import { intro } from "@/app/loading/intro";
import { onPostBypass, postBypassed, postBypassedOnServer } from "./diagFlags";

/** past this the composer draws, linked or not */
const LINK_TIMEOUT_MS = 3000;

/**
 * Hoisted so the composer's children keep their identity: it builds its passes
 * again whenever they change, and turning it on renders it again.
 */
const EFFECTS = (
  <>
    <SMAA />

    <Bloom
      intensity={1.35}
      luminanceThreshold={0.8}
      luminanceSmoothing={0.8}
      mipmapBlur
    />

    <Vignette eskil={false} offset={0.2} darkness={0.7} />
    <Noise premultiply opacity={0.4} />
  </>
);

/** What the composer draws with, by what it is drawn into. */
function composerMaterials(composer: Composer) {
  const offscreen: THREE.Material[] = [];
  const screen: THREE.Material[] = [];

  for (const pass of composer.passes) {
    if (!(pass instanceof EffectPass)) continue;
    (pass.renderToScreen ? screen : offscreen).push(pass.fullscreenMaterial);

    // the passes some effects run on their own first, which the types keep
    // to themselves
    const { effects } = pass as unknown as { effects: Effect[] };
    for (const effect of effects) {
      if (effect instanceof SMAAEffect) {
        offscreen.push(effect.edgeDetectionMaterial, effect.weightsMaterial);
      }
      if (effect instanceof BloomEffect) {
        const blur = effect.mipmapBlurPass as unknown as {
          downsamplingMaterial: THREE.Material;
          upsamplingMaterial: THREE.Material;
        };
        offscreen.push(
          effect.luminanceMaterial,
          blur.downsamplingMaterial,
          blur.upsamplingMaterial,
        );
      }
    }
  }

  return { offscreen, screen };
}

/**
 * Hands them all to the driver. A program is built for the kind of target it
 * draws into (its output colour space follows that), so the ones that go to the
 * screen are compiled for it, and the rest are not.
 */
function linkComposer(gl: THREE.WebGLRenderer, composer: Composer) {
  const { offscreen, screen } = composerMaterials(composer);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const camera = new THREE.OrthographicCamera();
  const previous = gl.getRenderTarget();

  for (const [materials, into] of [
    [offscreen, target],
    [screen, null],
  ] as const) {
    const scene = new THREE.Scene();
    for (const m of materials) scene.add(new THREE.Mesh(geometry, m));
    gl.setRenderTarget(into);
    gl.compile(scene, camera);
  }

  gl.setRenderTarget(previous);
  target.dispose();
  geometry.dispose();
  return new Set([...offscreen, ...screen]);
}

/**
 * Links the composer's programs in the background, and says when it can draw.
 * There only while it hasn't: its first frame used to wait for all of them, for
 * about a quarter of a second (2026-12-30, cold profile, the 780M).
 */
function LinkComposer({
  composer,
  onLinked,
}: {
  composer: RefObject<Composer | null>;
  onLinked: () => void;
}) {
  const linking = useRef<Set<THREE.Material> | null>(null);
  const since = useRef(0);

  useEffect(() => {
    since.current = performance.now();
  }, []);

  useFrame(({ gl }) => {
    const late = performance.now() - since.current > LINK_TIMEOUT_MS;

    // its passes go in once the effects have mounted
    if (!linking.current && composer.current?.passes.length) {
      linking.current = linkComposer(gl, composer.current);
    } else if (linking.current) {
      for (const m of linking.current) {
        if (isUsable(gl, m)) linking.current.delete(m);
      }
    }

    if (late || linking.current?.size === 0) onLinked();
  });

  return null;
}

export default function PostProcessing() {
  // <Diagnostics />'s bisect toggle. In a production build nothing ever calls
  // `setPostBypassed`, so this reads `false` on the first render and never
  // moves — and the composer below is what it always was.
  const bypassed = useSyncExternalStore(
    onPostBypass,
    postBypassed,
    postBypassedOnServer,
  );

  const composer = useRef<Composer>(null);
  // only while the page is loading: with no intro over it, the wait would show
  // as a canvas that stays black for longer
  const [linked, setLinked] = useState(() => intro.phase !== "load");

  // <Diagnostics /> takes over the render call while this is out of the frame
  if (bypassed) return null;

  return (
    <>
      <EffectComposer
        ref={composer}
        enabled={linked}
        multisampling={0}
        depthBuffer
      >
        {EFFECTS}
      </EffectComposer>

      {!linked && (
        <LinkComposer composer={composer} onLinked={() => setLinked(true)} />
      )}
    </>
  );
}
