import * as THREE from "three";

import { introUniforms } from "@/app/loading/intro";
import { defaultParams, type SceneParams } from "./params";

/**
 * The page's intro on the ground: a wave in the door's colours that leaves its
 * foot at 100% and draws the grid as it goes, over the steps, the terrain and
 * the mountains.
 *
 * It is a circle on the ground plane, `uWaveR` out from the door's foot. Behind
 * it the grid is lit, ahead of it dark, and a band of colour rides the front.
 * All three surfaces measure the same distance from the same point, so it is
 * one wave crossing them and not three.
 *
 * Only while `uUnlit` is over 0. At rest, 0 is the whole cost: one comparison,
 * and the grid's own colour comes out untouched.
 */
export const WAVE = {
  /** the door's foot, world x and z */
  from: [defaultParams.doorX, defaultParams.doorZ] as const,
  /** how far it goes: past the last ridge a wide screen shows */
  reach: 26000,
  /** how far behind the front the grid takes to come up */
  soft: 1800,
  /** half the width of the band of colour, and how far behind the front it is */
  band: 900,
  /** the band's brightness, over 1 for the bloom */
  gain: 3.8,
  /** where the front is while the top step comes up over the door's foot */
  foot: [0, 1500] as const,
  /** where the front is while it crosses the staircase, top step to bottom */
  steps: [300, 6500] as const,
  /** and while it crosses the figure, who stands on the lowest */
  figure: [5000, 7200] as const,
};

export const introWaveChunk = /* glsl */ `
  uniform float uUnlit;     // 1 dark ahead of the wave, 0 no wave at all
  uniform float uWaveR;     // how far out its front is
  uniform float uWaveHot;   // how bright its band of colour is
  uniform vec2 uWaveFrom;
  uniform vec3 uWaveColor1;
  uniform vec3 uWaveColor2;
  uniform vec3 uWaveColor3;

  // how lit the grid is at a point on the ground plane, 0..1
  float waveLit(vec2 p) {
    float d = distance(p, uWaveFrom);
    return 1.0 - uUnlit *
      smoothstep(uWaveR - ${WAVE.soft.toFixed(1)}, uWaveR, d);
  }

  // the band of colour: the door's own three, turning into each other round the
  // circle and a little along it, so no two stretches of the front match
  vec3 waveHot(vec2 p) {
    vec2 to = p - uWaveFrom;
    float d = length(to);
    float w = (d - uWaveR) / ${WAVE.band.toFixed(1)} + 1.0;
    float a = atan(to.x, to.y) * 7.0 + d * 0.0006;
    vec3 c = mix(uWaveColor1, uWaveColor2, 0.5 + 0.5 * sin(a));
    c = mix(c, uWaveColor3, 0.5 + 0.5 * sin(a * 1.7 + 2.0));
    return c * (exp(-w * w) * uWaveHot);
  }
`;

/** What the chunk reads: the shared intro uniforms, and the door's colours. */
export function introWaveUniforms(params: SceneParams) {
  return {
    uUnlit: introUniforms.uUnlit,
    uWaveR: introUniforms.uWaveR,
    uWaveHot: introUniforms.uWaveHot,
    uWaveFrom: { value: new THREE.Vector2(...WAVE.from) },
    uWaveColor1: { value: new THREE.Color(params.color1) },
    uWaveColor2: { value: new THREE.Color(params.color3) },
    uWaveColor3: { value: new THREE.Color(params.color4) },
  };
}
