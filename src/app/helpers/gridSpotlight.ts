import * as THREE from "three";

/**
 * The grids' hover spotlight: a patch of light lying *on* the surface under
 * the cursor, so it goes into perspective with it — round on the ground near
 * you, a thin ellipse toward the horizon. The lines in it go past white and
 * the bloom turns them into a glow. Read by the hero's ground (and the steps,
 * which draw the same lines) and by the tunnel's wireframe; driven by
 * <GridSpotlight />, once a frame, for all of them.
 *
 * Where the light lands is the cursor's ray meeting the surface, and nothing
 * on the CPU knows the surface: the ground is displaced on the GPU. So each
 * fragment answers it for itself. It meets the ray with its own surface's
 * plane — level ground at its own height, a step's face, the tube's tangent —
 * and is lit by how far it is from that point, in world units. Every fragment
 * of a flat surface finds the same point, which is the exact hit; on a hill or
 * round the tube they disagree a little, and only near the hit, because the
 * point found is on the ray and so never nearer a fragment than the ray itself
 * is.
 *
 * All of it in view space, where the eye is the origin and the ray only needs
 * its direction.
 */
export const SPOT = {
  /** how fast the light catches the cursor up, per second (damp lambda) */
  follow: 12,
  /** how fast it comes up when the cursor arrives, and goes when it leaves */
  fadeIn: 6,
  fadeOut: 3,
  /** the light, sRGB */
  color: "#a0a0a0",

  /** the hero's ground and the steps, whose cells are 200 across, 150 deep */
  terrain: {
    /** radius of the pool of light, in world units */
    radius: 450,
    /** a lit line's colour at the middle of the light, linear: past 1 blooms */
    gain: 3,
    /** how much wider a line is drawn at the middle, as a share of its width */
    widen: 0.8,
    /** light on the ground between the lines */
    wash: 0.02,
  },

  /**
   * The tunnel's wireframe: one device pixel, so only brighter. Its cells are
   * the ground's on the opening wall and follow the tube's radius after it.
   */
  tunnel: {
    radius: 420,
    gain: 1.2,
  },
};

/**
 * Shared *objects*, the way `terrainCutUniforms` is: every material spreads
 * these into its own uniforms, so one write a frame reaches all of them.
 */
export const gridSpotUniforms = {
  /**
   * The cursor's ray in view space — xyz its direction from the eye, with
   * z = -1 — and w the light's strength, 0 while no cursor is over the page.
   */
  uSpotRay: { value: new THREE.Vector4(0, 0, -1, 0) },
  uSpotColor: { value: new THREE.Color(SPOT.color) },
};

/**
 * The light's uniforms and its falloff. `gridSpot(p, n)` takes a view-space
 * point and its surface's normal there (either way round, any length) and is 1
 * where the cursor's ray meets that surface, easing to 0 at `uSpotRadius`.
 * Each material brings its own `uSpotRadius`, `uSpotGain` and whatever else it
 * uses.
 *
 * `gridSpotFalloff(d)` is the same light for a distance found some other way:
 * the hero's ground and steps measure from the point under the cursor, which
 * is found on the CPU — a fragment can't tell on its own whether the ray was
 * stopped before it reached it. See Hero/scene-core/groundSpot.
 */
export const gridSpotChunk = /* glsl */ `
  uniform vec4 uSpotRay;
  uniform vec3 uSpotColor;
  uniform float uSpotRadius;

  // past the radius, so unlit — what a miss reads as
  float gridSpotMiss() {
    return 2.0 * max(uSpotRadius, 1.0);
  }

  float gridSpotOnPlane(vec3 p, vec3 n) {
    float den = dot(uSpotRay.xyz, n);
    if (abs(den) < 1e-6) return gridSpotMiss();
    float t = dot(p, n) / den;
    if (t <= 0.0) return gridSpotMiss();   // behind the eye
    return min(distance(p, uSpotRay.xyz * t), gridSpotMiss());
  }

  float gridSpotFalloff(float d) {
    if (uSpotRay.w <= 0.001) return 0.0;
    float k = clamp(1.0 - d / max(uSpotRadius, 1.0), 0.0, 1.0);
    return k * k * (3.0 - 2.0 * k) * uSpotRay.w;
  }

  float gridSpot(vec3 p, vec3 n) {
    if (uSpotRay.w <= 0.001) return 0.0;
    return gridSpotFalloff(gridSpotOnPlane(p, n));
  }
`;
