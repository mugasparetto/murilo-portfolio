import { terrainCutUniforms } from "./terrainField";

/**
 * The ground's height field on the CPU: `terrainHeight` in ./terrainField,
 * line for line, reading the same uniform objects <Terrain /> writes each
 * frame. For anything that has to know where the ground is without asking the
 * GPU — the hover spotlight's hit, see ./groundSpot.
 *
 * GLSL runs this in 32-bit floats and JS in 64, which moves the result by
 * millionths of a unit: nothing that lands on screen.
 */

const u = terrainCutUniforms;
const num = (name: string) => u[name].value as number;

function mod289(x: number) {
  return x - Math.floor(x * (1 / 289)) * 289;
}

function permute(x: number) {
  return mod289((x * 34 + 1) * x);
}

const C_X = 0.211324865405187;
const C_Y = 0.366025403784439;
const C_Z = -0.577350269189626;
const C_W = 0.024390243902439;

/** one corner's gradient contribution, as `snoise` adds it */
function corner(p: number, dx: number, dy: number) {
  let m = Math.max(0.5 - (dx * dx + dy * dy), 0);
  m *= m;
  m *= m;

  const f = p * C_W;
  const x = 2 * (f - Math.floor(f)) - 1;
  const h = Math.abs(x) - 0.5;
  const a0 = x - Math.floor(x + 0.5);

  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  return m * (a0 * dx + h * dy);
}

export function snoise(vx: number, vy: number) {
  const s = (vx + vy) * C_Y;
  let ix = Math.floor(vx + s);
  let iy = Math.floor(vy + s);

  const t = (ix + iy) * C_X;
  const x0x = vx - ix + t;
  const x0y = vy - iy + t;

  const i1x = x0x > x0y ? 1 : 0;
  const i1y = 1 - i1x;

  const x1x = x0x + C_X - i1x;
  const x1y = x0y + C_X - i1y;
  const x2x = x0x + C_Z;
  const x2y = x0y + C_Z;

  ix = mod289(ix);
  iy = mod289(iy);

  const p0 = permute(permute(iy) + ix);
  const p1 = permute(permute(iy + i1y) + ix + i1x);
  const p2 = permute(permute(iy + 1) + ix + 1);

  return (
    130 * (corner(p0, x0x, x0y) + corner(p1, x1x, x1y) + corner(p2, x2x, x2y))
  );
}

function fbm(px: number, py: number) {
  const lacunarity = num("uLacunarity");
  const gain = num("uGain");
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    sum += amp * snoise(px * freq, py * freq);
    freq *= lacunarity;
    amp *= gain;
  }
  return sum;
}

function warpedFbm(px: number, py: number) {
  const warp = num("uWarpStrength");
  const qx = fbm(px, py);
  const qy = fbm(px + 5.2, py + 1.3);
  return fbm(px + warp * qx, py + warp * qy);
}

function smoothstep(e0: number, e1: number, x: number) {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** x across the ground, 0 in the middle to 1 at either edge */
function normX(x: number) {
  return Math.min(Math.abs(x) / (num("uWidth") * 0.5), 1);
}

function noiseRamp(x01: number) {
  const r = smoothstep(num("uNoiseEdgeStart"), num("uNoiseEdgeEnd"), x01);
  return Math.pow(r, num("uNoiseEdgePower"));
}

function heightFalloff(z: number) {
  const t = smoothstep(num("uHeightFalloffNearZ"), num("uHeightFalloffFarZ"), z);
  const f = Math.pow(1 - t, num("uHeightFalloffPower"));
  const min = num("uHeightFalloffMin");
  return min + (1 - min) * f;
}

/** the bowl and the edge ramp at this x, before the noise: what bounds it */
function edgeTerms(x: number) {
  const x01 = normX(x);
  return {
    bowl: Math.pow(x01, num("uBowlPower")) * num("uBowlStrength"),
    ramp: noiseRamp(x01) * num("uEdgeStrength"),
  };
}

/**
 * The most the ground can stand at (x, z), without reading the noise: the
 * noise and the cluster mask are both at most 1. Cheap, so a ray can skip
 * everywhere it is above this without evaluating the field.
 */
export function terrainHeightBound(x: number, z: number) {
  const { bowl, ramp } = edgeTerms(x);
  return (bowl + num("uDiff") * ramp) * heightFalloff(z);
}

/** the height at (x, z) in the terrain's own frame — `terrainHeight` in GLSL */
export function terrainHeight(x: number, z: number) {
  const fx = x;
  const fz = z - num("uScroll");
  const scale = num("uXYScale");
  const nn = Math.min(Math.max(warpedFbm(fx * scale, fz * scale) * 0.5 + 0.5, 0), 1);

  const { bowl, ramp } = edgeTerms(x);
  const strength = num("uClusterStrength");
  const threshold = num("uClusterThreshold");
  const softness = num("uClusterSoftness");
  const clusters = smoothstep(
    threshold - softness,
    threshold + softness,
    snoise(fx * num("uClusterScale"), fz * num("uClusterScale")),
  );

  const r = ramp * (1 + (clusters - 1) * strength);
  return (bowl + nn * num("uDiff") * r) * heightFalloff(z);
}
