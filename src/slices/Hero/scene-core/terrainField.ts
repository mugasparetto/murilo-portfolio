import type { IUniform } from "three";

/**
 * The ground's height field: its uniforms and everything the height is made
 * of. The terrain's own vertex shader is built on it, and so is
 * {@link terrainCutChunk}: anything that has to land on exactly the ground's
 * heights works them out from this rather than a copy.
 */
export const terrainField = /* glsl */ `
  uniform float uDiff;
  uniform float uXYScale;

  // How far the field has travelled toward the camera, in world units. Fed by
  // the same accumulator that positions the tiles, so the two can never drift
  // apart -- deriving it from uTime * speed here would jump the whole terrain
  // the moment either speed is tweaked in the GUI.
  uniform float uScroll;
  // uScroll wrapped to one grid cell: the line pattern repeats every cell, so
  // dropping whole cells is invisible and keeps the coordinate small.
  uniform float uGridScroll;
  uniform float uTileLength;

  uniform float uWidth;
  uniform float uEdgeStrength;

  uniform float uBowlStrength;
  uniform float uBowlPower;
  uniform float uNoiseEdgeStart;
  uniform float uNoiseEdgeEnd;
  uniform float uNoiseEdgePower;

  // fbm / domain-warp controls
  uniform float uLacunarity;
  uniform float uGain;
  uniform float uWarpStrength;

  // low-frequency mask that breaks the border ridge into separate clusters
  uniform float uClusterScale;
  uniform float uClusterThreshold;
  uniform float uClusterSoftness;
  uniform float uClusterStrength;

  // depth-based height falloff: taller near the camera, lower far away
  uniform float uHeightFalloffNearZ;
  uniform float uHeightFalloffFarZ;
  uniform float uHeightFalloffPower;
  uniform float uHeightFalloffMin;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(
      0.211324865405187,
      0.366025403784439,
     -0.577350269189626,
      0.024390243902439
    );

    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);

    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;

    i = mod289(i);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));

    vec3 m = max(
      0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)),
      0.0
    );
    m = m * m;
    m = m * m;

    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;

    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);

    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.y = a0.y * x12.x + h.y * x12.y;
    g.z = a0.z * x12.z + h.z * x12.w;

    return 130.0 * dot(m, g);
  }

  // Sum of 4 octaves (gain 0.5, lacunarity 2) is layered, low-frequency-
  // dominant noise -- this alone is already much smoother than a single
  // raw snoise() call, which is what was producing the chaotic spikes.
  float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    float freq = 1.0;
    for (int i = 0; i < 4; i++) {
      sum += amp * snoise(p * freq);
      freq *= uLacunarity;
      amp *= uGain;
    }
    return sum;
  }

  // Domain warping: use noise to offset the *input* of another noise call.
  // This is what turns generic bumps into the smooth, flowing, dune-like
  // ridges you see in the reference -- the ridge lines curve and drift
  // instead of looking like random scattered peaks.
  float warpedFbm(vec2 p) {
    vec2 q = vec2(
      fbm(p + vec2(0.0, 0.0)),
      fbm(p + vec2(5.2, 1.3))
    );
    vec2 r = p + uWarpStrength * q;
    return fbm(r);
  }

  float normX(float x) {
    return clamp(abs(x) / (uWidth * 0.5), 0.0, 1.0);
  }

  float bowlProfile(float x01) {
    return pow(x01, uBowlPower);
  }

  float noiseRamp(float x01) {
    float r = smoothstep(uNoiseEdgeStart, uNoiseEdgeEnd, x01);
    return pow(r, uNoiseEdgePower);
  }

  // Low-frequency 2D noise gating the border ramp into distinct blobs
  // instead of one unbroken wall. Sampling on signed world.x (not the
  // symmetric x01 used above) means the left and right sides land on
  // unrelated parts of the noise field, so their clusters don't mirror
  // each other -- each side gets its own independent layout.
  float clusterMask(vec2 worldXZ) {
    float c = snoise(worldXZ * uClusterScale);
    return smoothstep(
      uClusterThreshold - uClusterSoftness,
      uClusterThreshold + uClusterSoftness,
      c
    );
  }

  // 1 near uHeightFalloffNearZ (close to camera), fading to
  // uHeightFalloffMin by uHeightFalloffFarZ (far into the distance).
  float heightFalloff(float worldZ) {
    float t = smoothstep(uHeightFalloffNearZ, uHeightFalloffFarZ, worldZ);
    float f = pow(1.0 - t, uHeightFalloffPower);
    return mix(uHeightFalloffMin, 1.0, f);
  }

  // The terrain's height at a world (x, z): the same sum main() below makes
  // for a vertex, as a function, for the cut face. Here x is the tile's own x,
  // which is world x because the tiles never move sideways.
  float terrainHeight(vec2 xz) {
    vec2 field = vec2(xz.x, xz.y - uScroll);
    float nn = clamp(warpedFbm(field * uXYScale) * 0.5 + 0.5, 0.0, 1.0);

    float x01 = normX(xz.x);
    float ramp = noiseRamp(x01) * uEdgeStrength;
    ramp *= mix(1.0, clusterMask(field), uClusterStrength);

    float depthScale = heightFalloff(xz.y);
    return (bowlProfile(x01) * uBowlStrength + nn * uDiff * ramp) * depthScale;
  }
`;

/**
 * Where the terrain stops toward the camera: <Terrain /> discards anything in
 * front of it. It is the Works tunnel's opening wall (WALL_Z in
 * ../../Works/scene-core/presets), with the About backdrop hanging 10 units
 * behind it, so nothing of the ground draws over About.
 */
export const CLIP_Z = 2200;

/**
 * Everything {@link terrainCutChunk} reads, as the uniform *objects* themselves.
 *
 * <Terrain /> owns the values. It puts these objects in its own material and
 * writes them every frame. Anything else that has to meet the ground's cut
 * spreads them into its uniforms too, and so sees each frame's ground with no
 * hand-off. That's the About grid's columns, which run up to the cut. It is a
 * module rather than a prop for the reason ../../../app/helpers/backdrop is: the
 * two sit in different slices, and neither mounts the other.
 */
export const terrainCutUniforms: Record<string, IUniform> = {
  uDiff: { value: 0 },
  uXYScale: { value: 0 },
  uScroll: { value: 0 },
  uWidth: { value: 1 },
  uEdgeStrength: { value: 0 },

  uBowlStrength: { value: 0 },
  uBowlPower: { value: 1 },
  uNoiseEdgeStart: { value: 0 },
  uNoiseEdgeEnd: { value: 1 },
  uNoiseEdgePower: { value: 1 },

  uLacunarity: { value: 2 },
  uGain: { value: 0.5 },
  uWarpStrength: { value: 0 },

  uClusterScale: { value: 0 },
  uClusterThreshold: { value: 0 },
  uClusterSoftness: { value: 1 },
  uClusterStrength: { value: 0 },

  uHeightFalloffNearZ: { value: 0 },
  uHeightFalloffFarZ: { value: -1 },
  uHeightFalloffPower: { value: 1 },
  uHeightFalloffMin: { value: 1 },

  uClipZ: { value: CLIP_Z },
  /** where the vertex rows sit this frame: this plus whole row steps */
  uRowShift: { value: 0 },
  uRowStep: { value: 1 },
  uColStep: { value: 1 },
  /** world y of the terrain's own frame, which the hero group drops on phones */
  uCutOrigin: { value: 0 },
  /** 1 while the hero is drawn; with the ground gone there is no cut to meet */
  uCutLive: { value: 0 },
};

/**
 * The terrain's cut, as GLSL: the line where the ground meets {@link CLIP_Z}.
 *
 * It is the mesh's own line, not the height field's. The cut runs between the
 * two vertex rows either side of the clip, and the mesh draws each cell there
 * as two triangles. So across a cell it is two straight pieces: from the
 * left column to where the cut crosses the cell's diagonal, then on to the
 * right column. The diagonal runs from the far row's right corner to the near
 * row's left one. That is how `PlaneGeometry` splits its quads, as it lies
 * after <Terrain /> turns it flat.
 */
export const terrainCutChunk = /* glsl */ `
${terrainField}
  uniform float uClipZ;
  uniform float uRowShift;
  uniform float uRowStep;
  uniform float uColStep;
  uniform float uCutOrigin;
  uniform float uCutLive;

  // the two rows either side of the cut, and how far from the far one it is
  void cutRows(out float zFar, out float zNear, out float f) {
    zFar = floor((uClipZ - uRowShift) / uRowStep) * uRowStep + uRowShift;
    zNear = zFar + uRowStep;
    f = (uClipZ - zFar) / uRowStep;
  }

  // the cut's height on the vertex column at x
  float cutOnColumn(float x, float zFar, float zNear, float f) {
    return mix(terrainHeight(vec2(x, zFar)), terrainHeight(vec2(x, zNear)), f);
  }

  // where the cut crosses the diagonal of the cell whose left column is x0
  vec2 cutOnDiagonal(float x0, float zFar, float zNear, float f) {
    float x1 = x0 + uColStep;
    return vec2(
      mix(x1, x0, f),
      mix(terrainHeight(vec2(x1, zFar)), terrainHeight(vec2(x0, zNear)), f)
    );
  }

  // the cut's height at any x across the ground, in the terrain's own frame
  float terrainCutHeight(float x) {
    float zFar;
    float zNear;
    float f;
    cutRows(zFar, zNear, f);

    float hw = uWidth * 0.5;
    x = clamp(x, -hw, hw);
    float x0 = -hw + min(floor((x + hw) / uColStep), floor(uWidth / uColStep + 0.5) - 1.0) * uColStep;
    float x1 = x0 + uColStep;
    vec2 d = cutOnDiagonal(x0, zFar, zNear, f);

    if (x <= d.x) {
      float h0 = cutOnColumn(x0, zFar, zNear, f);
      return mix(h0, d.y, clamp((x - x0) / max(d.x - x0, 1e-3), 0.0, 1.0));
    }

    float h1 = cutOnColumn(x1, zFar, zNear, f);
    return mix(d.y, h1, clamp((x - d.x) / max(x1 - d.x, 1e-3), 0.0, 1.0));
  }
`;
