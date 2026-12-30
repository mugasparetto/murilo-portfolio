"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useFBO } from "@react-three/drei";

import {
  vertexShader,
  displayVertexShader,
  fluidShader,
  displayShader,
  hexToLinearVec3,
} from "./fluidShader";

export type FluidConfig = {
  brushSize: number;
  brushStrength: number;
  distortionAmount: number;
  fluidDecay: number; // 0..1 (recommended)
  trailLength: number; // 0..1 (recommended)
  stopDecay: number; // 0..1 (recommended)
  color1: string;
  color2: string;
  color3: string;
  color4: string;
  colorIntensity: number;
  softness: number;
};

type Props = {
  /** Your config values */
  config: FluidConfig;

  /** Simulation resolution (pixels). 512–1024 is a good start. */
  simWidth?: number;
  simHeight?: number;

  /**
   * Provide door pointer UVs in 0..1
   * (we keep prev internally)
   */
  pointerUvRef: React.RefObject<THREE.Vector2 | null>;
  pointerActiveRef: React.RefObject<boolean>;
  seed?: number; // optional random seed for initialization

  /**
   * Whether to step the simulation at all. Omit and it always runs.
   *
   * This is the section's own visibility — see {@link useSectionOnScreenRef} —
   * and it is a ref rather than a prop so that a section coming and going costs
   * no React render. The sim is the single most expensive thing in the hero's
   * frame and the only one that is not a draw call, so hiding the group it
   * feeds does nothing for it: `visible` skips the renderer's walk, and this
   * runs its own `gl.render` into a render target regardless. Hundreds of
   * thousands of fragments a frame, for a door two sections up the page.
   */
  enabledRef?: React.RefObject<boolean>;

  /**
   * Whether the pointer can stir the fluid. Omit and it can.
   *
   * Off, nothing is ever written into the sim, so there is nothing to run: the
   * field would only settle from its seed to stillness, and stillness is what
   * the door already shows with no field bound. An empty sampler reads zero,
   * and zero is no distortion. So off skips the sim outright and keeps only the
   * door's clock going. That clock lives here too and drives the pattern's own
   * motion.
   */
  interactive?: boolean;

  /**
   * More uniforms for the door's material, as objects to share, so whoever
   * hands them in can go on writing them. Read once, when it is made. Anything
   * `displayShader` declares that isn't given reads 0, which is no effect.
   */
  extraUniforms?: Record<string, THREE.IUniform>;
};

export function useFluidMaterials({
  config,
  simWidth = 1024,
  simHeight = 1024,
  pointerUvRef,
  pointerActiveRef,
  seed = 0,
  enabledRef,
  interactive = true,
  extraUniforms,
}: Props) {
  const { gl } = useThree();

  // Choose a float type that usually works
  const texType = useMemo(() => {
    // WebGL2 usually supports float/half-float render targets more reliably
    // HalfFloat is a safer default across GPUs
    return THREE.HalfFloatType;
  }, []);

  const rtA = useFBO(simWidth, simHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: texType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  const rtB = useFBO(simWidth, simHeight, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: texType,
    depthBuffer: false,
    stencilBuffer: false,
  });

  // ping-pong refs
  const currentRT = useRef<THREE.WebGLRenderTarget>(rtA);
  const previousRT = useRef<THREE.WebGLRenderTarget>(rtB);

  const fluidTextureRef = useRef<THREE.Texture | null>(null);

  // sim scene: full-screen quad + ortho camera
  const simScene = useMemo(() => new THREE.Scene(), []);
  const simCam = useMemo(
    () => new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    [],
  );

  const timeRef = useRef(0);
  const frameRef = useRef(0);

  // mouse bookkeeping in sim pixels
  const prevMousePx = useRef(new THREE.Vector2(0, 0));
  const lastMoveTime = useRef(0);

  const fluidMat = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        iTime: { value: 0 },
        iResolution: { value: new THREE.Vector2(simWidth, simHeight) },
        iMouse: { value: new THREE.Vector4(0, 0, 0, 0) },
        iFrame: { value: 0 },
        iPreviousFrame: { value: null as THREE.Texture | null },
        uSeed: { value: seed },

        uBrushSize: { value: config.brushSize },
        uBrushStrength: { value: config.brushStrength },
        uFluidDecay: { value: config.fluidDecay },
        uTrailLength: { value: config.trailLength },
        uStopDecay: { value: config.stopDecay },
      },
      vertexShader,
      fragmentShader: fluidShader,
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simWidth, simHeight]);

  // A mesh in the simScene
  const simQuad = useMemo(() => {
    const geo = new THREE.PlaneGeometry(2, 2);
    const mesh = new THREE.Mesh(geo, fluidMat);
    simScene.add(mesh);
    return { geo, mesh };
  }, [fluidMat, simScene]);

  // (what you put on the mesh)
  const displayMat = useMemo(() => {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        iTime: { value: 0 },
        iResolution: { value: new THREE.Vector2(simWidth, simHeight) },
        iFluid: { value: null as THREE.Texture | null },
        uSeed: { value: seed },

        uDistortionAmount: { value: config.distortionAmount },
        uColor1: { value: hexToLinearVec3(config.color1) },
        uColor2: { value: hexToLinearVec3(config.color2) },
        uColor3: { value: hexToLinearVec3(config.color3) },
        uColor4: { value: hexToLinearVec3(config.color4) },
        uColorIntensity: { value: config.colorIntensity },
        uSoftness: { value: config.softness },
        /** 0..1 — how much of the door's height is showing; see <Door /> */
        uOpen: { value: 1 },
        // the door held open for its form: see Hero/scene/doorStretch.ts. At rest
        // these leave the picture exactly as it is.
        uWide: { value: 1 },
        uAspect: { value: simWidth / simHeight },
        uCalm: { value: 0 },
        uCalmLook: { value: new THREE.Vector4() },
        uRipple: { value: new THREE.Vector2() },
        /** how much of the foot is cut off, for the page's intro: <Door /> */
        uFoot: { value: 0 },
        ...extraUniforms,
      },
      vertexShader: displayVertexShader,
      fragmentShader: displayShader,
      // Opaque, but drawn with the transparent objects: that is where <Door />
      // can move it after the terrain and the stars, by its renderOrder alone,
      // when it opens for its form.
      transparent: true,
      depthWrite: true,
      depthTest: true,
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simWidth, simHeight]);

  // Cleanup sim quad geometry
  useEffect(() => {
    return () => {
      simQuad.geo.dispose();
      fluidMat.dispose();
      displayMat.dispose();
    };
  }, [simQuad.geo, fluidMat, displayMat]);

  useFrame((state, delta) => {
    // The clock stops with the sim, so the door is found where it was left
    // rather than several sections' worth of decay further on — the same
    // bargain <SolidIcon />'s ticker strikes when its section goes away.
    if (enabledRef && !enabledRef.current) return;

    timeRef.current += delta;

    // Update time uniforms (delta-based, not frame-based)
    fluidMat.uniforms.iTime.value = timeRef.current;
    displayMat.uniforms.iTime.value = timeRef.current;

    // the door's look, which the GUI can move whether or not there's a sim
    displayMat.uniforms.uDistortionAmount.value = config.distortionAmount;
    displayMat.uniforms.uColorIntensity.value = config.colorIntensity;
    displayMat.uniforms.uSoftness.value = config.softness;

    if (!interactive) return;

    // Keep iFrame only for the shader's initialization branch.
    // (Not used for animation timing)
    fluidMat.uniforms.iFrame.value = frameRef.current;

    // --- pointer -> iMouse (in sim pixel coords)
    // Only inject when pointer is active on the door.
    const now = timeRef.current;
    const uv = pointerUvRef.current;

    if (pointerActiveRef.current && uv) {
      const mx = uv.x * simWidth;
      const my = uv.y * simHeight; // shader expects origin at bottom-left-ish

      const pm = prevMousePx.current;
      fluidMat.uniforms.iMouse.value.set(mx, my, pm.x, pm.y);

      pm.set(mx, my);
      lastMoveTime.current = now;
    } else {
      // If no motion for a short time, zero out mouse (like your vanilla)
      if (now - lastMoveTime.current > 0.1) {
        fluidMat.uniforms.iMouse.value.set(0, 0, 0, 0);
        prevMousePx.current.set(0, 0);
      }
    }

    // --- time-correct decays (so they feel similar across FPS)
    // In vanilla this runs per frame. Here we convert to "per 60fps frame" equivalent.
    const frameFactor = delta * 60.0;
    const decay = Math.pow(config.fluidDecay, frameFactor);
    const trail = Math.pow(config.trailLength, frameFactor);
    const stop = Math.pow(config.stopDecay, frameFactor);

    fluidMat.uniforms.uBrushSize.value = config.brushSize;
    fluidMat.uniforms.uBrushStrength.value = config.brushStrength;
    fluidMat.uniforms.uFluidDecay.value = decay;
    fluidMat.uniforms.uTrailLength.value = trail;
    fluidMat.uniforms.uStopDecay.value = stop;

    // --- ping-pong render
    fluidMat.uniforms.iPreviousFrame.value = previousRT.current.texture;

    gl.setRenderTarget(currentRT.current);
    gl.clearColor(); // keep safe if you ever need clear
    gl.render(simScene, simCam);

    gl.setRenderTarget(null);

    fluidTextureRef.current = currentRT.current.texture;

    // feed door shader
    displayMat.uniforms.iFluid.value = currentRT.current.texture;

    // swap
    const tmp = currentRT.current;
    currentRT.current = previousRT.current;
    previousRT.current = tmp;

    frameRef.current++;
  });

  // Turned off mid-session (a tablet undocked from its mouse), the last field
  // would stay bound and the door would hold whatever swirl it was left with.
  // Unbinding it puts the door back to still.
  useEffect(() => {
    if (!interactive) displayMat.uniforms.iFluid.value = null;
  }, [interactive, displayMat]);

  // The palette only moves when the GUI does, so converting it here instead of
  // per frame drops eight Color/Vector3 allocations out of the render loop.
  useEffect(() => {
    const u = displayMat.uniforms;
    (u.uColor1.value as THREE.Vector3).copy(hexToLinearVec3(config.color1));
    (u.uColor2.value as THREE.Vector3).copy(hexToLinearVec3(config.color2));
    (u.uColor3.value as THREE.Vector3).copy(hexToLinearVec3(config.color3));
    (u.uColor4.value as THREE.Vector3).copy(hexToLinearVec3(config.color4));
  }, [
    displayMat,
    config.color1,
    config.color2,
    config.color3,
    config.color4,
  ]);

  // Handle sim resolution change
  useEffect(() => {
    fluidMat.uniforms.iResolution.value.set(simWidth, simHeight);
    displayMat.uniforms.iResolution.value.set(simWidth, simHeight);
  }, [fluidMat, displayMat, simWidth, simHeight]);

  return { displayMat, fluidTextureRef };
}
