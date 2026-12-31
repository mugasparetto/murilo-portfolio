import React, {
  useMemo,
  useRef,
  useImperativeHandle,
  useLayoutEffect,
  forwardRef,
} from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

// ─────────────────────────────────────────────
//  HOLOGRAPHIC FILL PARAMETERS
// ─────────────────────────────────────────────

const HOLO = {
  timeScale: 0.1,
  seed: 0.0,
  iterations: 7,
  color1: "#15b259",
  color2: "#caffad",
  color3: "#dd2cae",
  color4: "#0091ff",
  colorIntensity: 2,
  softness: 2.0,
  gamma: 1.0,
  grainAmount: 0.0,
  zoom: 0.5,
} as const;

// ─────────────────────────────────────────────
//  Types
// ─────────────────────────────────────────────

export type MetaBallsHandle = {
  setPauseTarget: (target: "top" | "bottom" | null) => void;
  setVisible: (visible: boolean) => void;
  setPauseYOffset: (offset: number) => void;
  /**
   * Slide the field away from where it was authored, in the parent's units,
   * and say where its mask has gone with it.
   *
   * The two are separate because they need not be the same: the mask is a
   * picture of one thing and the field hangs off another, so a caller moving
   * the goo between two pieces that are themselves moving apart has an outline
   * travelling at one speed and a field at another. Passing the mask's own
   * movement is what keeps the outline over the thing it is an outline *of* —
   * hand it the field's movement instead and the goo is clipped against a
   * shape that isn't where it is being drawn.
   *
   * All zeroes puts both back where the props left them.
   */
  setOffset: (
    fieldX: number,
    fieldY: number,
    maskX: number,
    maskY: number,
  ) => void;
  /** Back to the field as it was on the first frame, and visible again. */
  reset: () => void;
};

export type AnchorBall = {
  x: number;
  y: number;
  radius: number;
  roundness?: number;
  strength?: number;
  yScale?: number;
  visible?: boolean;
};

/**
 * Clips the field to an *outline* borrowed from one or two textures' alpha, so
 * the goo can never be seen outside the shape it is supposed to live in. The
 * plane the field renders on is almost always bigger than that shape — it has
 * to be, or the strands would be cut off before they finished — so without a
 * mask the outermost balls run off the sides and over the top.
 *
 * The mask is an outline, not a stencil of the pieces: everything inside it is
 * kept, including any gap *between* the pieces. That is the whole point when
 * the goo's job is to hang in that gap.
 *
 * `position` / `scale` describe where the mask textures sit relative to this
 * component's own `position` / `scale`; both are read in the same units, and
 * both planes are assumed to be axis-aligned siblings.
 */
export type FieldMask = {
  /** The outline, as texture alpha. */
  texture: THREE.Texture;
  /** Centre of the mask texture's plane, in the same space as `position`. */
  position: [number, number];
  /** Size of the mask texture's plane, in the same space as `scale`. */
  scale: [number, number];
  /**
   * Lowest UV row of the texture the mask will read. At and below it the mask
   * holds that row's width instead of following the alpha further down, which
   * is the whole trick: the shape can stop there — because the texture only
   * covers its top piece, or because there is a gap to the next one — without
   * punching a hole through the field hanging below.
   *
   * Set it just inside the bottom edge of the piece, with room to spare; the
   * outline barely changes over the last few rows, and reading past the edge
   * into empty alpha is what would cut the field off.
   */
  floor?: number;
};

/**
 * A mesh drawn *after* the field and over it — returned fresh on every frame,
 * since the thing it names can mount late and move about.
 *
 * Wherever its texture is opaque it paints over the goo completely, so the
 * field never has to be worked out there: see `occluders`.
 */
export type Occluder = () => THREE.Mesh | null | undefined;

/**
 * Makes the free-floating balls answer to the cursor.
 *
 * The displacement is worked out on the CPU and folded into the ball positions
 * the frame loop already writes every frame, so the shader never learns the
 * cursor exists: no extra uniform, no extra per-fragment work, and the
 * expensive half of this material — the holographic fill — is untouched. The
 * whole effect costs one ray/plane intersect per instance plus a handful of
 * float ops per ball.
 *
 * Two things bound how hard you can push. `wallMinX`/`wallMaxX` clamp the
 * result, and balls piled against a wall fuse into a solid edge; and the field
 * is clipped to `mask`, so a ball shoved past the silhouette doesn't travel
 * out of frame, it vanishes. Keep `strength` well inside the slack the walls
 * leave, and prefer letting Y carry the motion — there is more room below the
 * mask's floor than there is either side of it.
 */
export type PointerReaction = {
  /** How far a ball directly under the cursor moves, in animation units. */
  strength?: number;
  /**
   * Distance at which the cursor stops being felt, in animation units. Inside
   * it the push falls off smoothly to nothing at the rim.
   */
  radius?: number;
  /**
   * Sign of the push. `"repel"` shoulders the goo aside; `"attract"` has it
   * lean into the cursor and bulge toward it.
   */
  mode?: "repel" | "attract";
  /**
   * Scales the X component of the push. Below 1 the goo answers mostly by
   * lifting and sagging rather than sliding, which is the safer axis: sideways
   * is where the walls and the mask are tightest.
   */
  scaleX?: number;
  /** Scales the Y component of the push. */
  scaleY?: number;
  /**
   * Approach speed of the smoothed cursor, per 60Hz frame (0-1). Low values
   * give the goo weight — it lags the pointer and settles late, the way
   * something viscous would.
   */
  ease?: number;
};

type HolographicMetaBallsProps = {
  speed?: number;
  animationSize?: number;
  ballCount?: number;
  clumpFactor?: number;
  /** Base radius of a free-floating ball, in animation-space units */
  ballRadius?: number;
  /** Extra radius handed out per-ball by its hash. 0 = every ball identical */
  ballRadiusVariance?: number;
  /** Static per-ball vertical scatter (±). 0 = every ball on the same line */
  ballSpreadY?: number;
  /**
   * Vertical stretch of each ball's *field* (not its radius). 1 = a round bead.
   * Above ~2 the field reaches much further along Y than X, so a ball fuses
   * with whatever is above and below it while staying thin sideways — which is
   * what turns a row of beads into hanging strings of goo.
   */
  ballYScale?: number;
  /** Extra Y-stretch handed out per-ball by its hash, as a fraction (±). */
  ballYScaleVariance?: number;
  /**
   * Asymmetry of that vertical stretch, 0–1. At 0 the ball is a symmetric
   * capsule; above 0 the field reaches further up than down, so the strand
   * tapers to a thin tail overhead and pools into a bulb underneath — the
   * teardrop silhouette of dripping honey.
   */
  ballTaper?: number;
  /**
   * Exponent on each ball's kernel. 1 is the classic 1/d² falloff. Below 1 the
   * tail fattens so balls bond across bigger gaps (longer, more connected
   * strings); above 1 it sharpens so they stay separate beads. Raise
   * `fieldThreshold` alongside a drop here, or everything fuses into a slab.
   */
  fieldPower?: number;
  /**
   * Iso-surface level. 1 is the classic metaball threshold; raising it shrinks
   * each ball's effective radius and snaps the thin necks between them, which
   * is what opens up holes. Anchors are unaffected.
   */
  fieldThreshold?: number;
  /** Width of the smoothstep band at the surface, as a fraction of the
   * threshold. Larger = softer, wetter-looking edge. */
  fieldEdge?: number;
  // ── Depth / volume shading ─────────────────
  /** Flat brightness multiplier. Drop below 1 on a rear layer so it reads as
   * sitting in the shadow of the one in front. */
  shade?: number;
  /** Alpha multiplier, applied on top of the field's own coverage. */
  opacity?: number;
  /** Colour multiplier where the goo is thickest. <1 shades the core. */
  coreShade?: number;
  /** Additive highlight along the silhouette. */
  rimLight?: number;
  /** Falloff exponent for the rim. Higher = tighter band at the edge. */
  rimWidth?: number;
  /** Field overshoot mapped to "fully thick". Smaller = shading ramps up
   * faster as you move inward from the silhouette. */
  thicknessRange?: number;
  enableTransparency?: boolean;
  /** Silhouette the field is clipped to. Omit and nothing is clipped. */
  mask?: FieldMask;
  /**
   * Textured quads drawn over the field, at most {@link MAX_OCCLUDERS}. Where
   * one of them is opaque, the fragment is thrown away before the field is
   * evaluated: the quad would replace it outright, so it changes no pixel.
   *
   * A cut, not an approximation, because the test is the quad's own: each
   * fragment is carried along the camera ray it lies on to the quad's plane,
   * which is the same point the quad's own fragment at that pixel samples, at
   * the same mip level. It's measured at draw time from both live transforms,
   * so it holds while the quad moves, too. Against the field drawn in full, a
   * frame-by-frame comparison of the face at rest and through the tap-to-
   * assemble trip differed at one pixel, by one step of 8-bit colour.
   *
   * What it assumes of each mesh, and checks before trusting it every frame: a
   * unit plane (a sprite's quad, see `getMesh`) with its texture on
   * `material.map` and nothing else cutting its alpha, normal blending at full
   * opacity, a higher `renderOrder` than this field, and nothing opaque standing
   * between the two in depth.
   */
  occluders?: Occluder[];
  anchors?: AnchorBall[];
  position?: [number, number, number];
  scale?: [number, number, number];
  renderOrder?: number;
  seed?: number;
  /** When set, balls gradually migrate to the top or bottom anchor */
  pauseTarget?: "top" | "bottom" | null;
  /** Lerp speed for migration (0–1, default 0.05) */
  pauseSpeed?: number;
  pauseYOffset?: number;
  ref: React.Ref<THREE.Mesh>;
  /**
   * Makes the balls answer to the cursor. Omit and nothing is tracked — the
   * frame loop skips the whole thing, so an instance that doesn't opt in pays
   * nothing for the ones that do.
   */
  pointerReaction?: PointerReaction | null;
  // ── Invisible walls ────────────────────────
  /** Hard X boundary (animation-space) balls cannot drift past */
  wallMinX?: number | null;
  wallMaxX?: number | null;
  // ── Holographic overrides ──────────────────
  holoTimeScale?: number;
  /**
   * Phase offset (seconds) into the holographic pattern. Two instances sharing
   * this value render the same colours regardless of their ball-motion `seed`.
   * Defaults to `seed * 10` so each instance is coloured differently.
   */
  holoTimeOffset?: number;
  holoSeed?: number;
  holoIterations?: number;
  holoColor1?: string;
  holoColor2?: string;
  holoColor3?: string;
  holoColor4?: string;
  holoColorIntensity?: number;
  holoSoftness?: number;
  holoGamma?: number;
  holoGrainAmount?: number;
  holoZoom?: number;
};

// ─────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────

function hexToVec3(hex: string): THREE.Vector3 {
  const c = new THREE.Color(hex);
  c.convertSRGBToLinear();
  return new THREE.Vector3(c.r, c.g, c.b);
}

function fract(x: number) {
  return x - Math.floor(x);
}

function hash31(p: number): number[] {
  const r = [p * 0.1031, p * 0.103, p * 0.0973].map(fract);
  const dot =
    r[0] * (r[1] + 33.33) + r[1] * (r[2] + 33.33) + r[2] * (r[0] + 33.33);
  return r.map((v) => fract(v + dot));
}

const POINTER_DEFAULTS = {
  strength: 3,
  radius: 12,
  mode: "repel" as const,
  scaleX: 1,
  scaleY: 1,
  ease: 0.12,
};

// Scratch for the pointer trace below. One ray/plane intersect per instance per
// frame runs through these rather than building a Raycaster, a Plane and three
// vectors every time — the same reason <PolygonSprite /> keeps its own set.
const pointerRay = new THREE.Raycaster();
const pointerPlane = new THREE.Plane();
const pointerHit = new THREE.Vector3();
const planeNormal = new THREE.Vector3();
const planeOrigin = new THREE.Vector3();

/**
 * Where the cursor falls on `mesh`'s own plane, in the animation space the ball
 * positions are written in — the space the shader rebuilds as
 * `(vUv - 0.5) * iAnimationSize`.
 *
 * Traced against the plane rather than the mesh, so the cursor keeps its
 * coordinates out past the edges of the quad instead of falling off it: a ball
 * near the rim should still feel a pointer just outside, and `intersectObject`
 * would report nothing there. Returns false when the plane is edge-on and the
 * ray never meets it.
 */
function pointerInAnimationSpace(
  mesh: THREE.Mesh,
  camera: THREE.Camera,
  pointer: THREE.Vector2,
  animationSize: number,
  out: THREE.Vector2,
): boolean {
  planeNormal.set(0, 0, 1).transformDirection(mesh.matrixWorld);
  mesh.getWorldPosition(planeOrigin);
  pointerPlane.setFromNormalAndCoplanarPoint(planeNormal, planeOrigin);

  pointerRay.setFromCamera(pointer, camera);
  if (!pointerRay.ray.intersectPlane(pointerPlane, pointerHit)) return false;

  // Into the unit plane's own frame, where the quad spans -0.5..0.5 on both
  // axes whatever `scale` has done to it — which is exactly what `vUv - 0.5`
  // is, so the animation-space conversion is the one multiply below.
  mesh.worldToLocal(pointerHit);
  out.set(pointerHit.x * animationSize, pointerHit.y * animationSize);
  return true;
}

// ─────────────────────────────────────────────
//  Shaders
// ─────────────────────────────────────────────

// Each occluder's frame is affine in this plane's, so the point is written per
// vertex and arrives at every fragment exactly — only the step along the camera
// ray, which is not affine, is left to the fragment shader.
const vertexShader = /* glsl */ `
  varying vec2 vUv;

  #if OCCLUDERS > 0
    uniform mat4 uOccluder0FromLocal;
    varying vec3 vOccluder0;
  #endif
  #if OCCLUDERS > 1
    uniform mat4 uOccluder1FromLocal;
    varying vec3 vOccluder1;
  #endif

  void main() {
    vUv = uv;

    #if OCCLUDERS > 0
      vOccluder0 = (uOccluder0FromLocal * vec4(position, 1.0)).xyz;
    #endif
    #if OCCLUDERS > 1
      vOccluder1 = (uOccluder1FromLocal * vec4(position, 1.0)).xyz;
    #endif

    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform vec2  uResolution;
  uniform float uTimeScale;
  uniform float uSeed;
  uniform float uIterations;
  uniform vec3  uColor1;
  uniform vec3  uColor2;
  uniform vec3  uColor3;
  uniform vec3  uColor4;
  uniform float uColorIntensity;
  uniform float uSoftness;
  uniform float uGamma;
  uniform float uGrainAmount;
  uniform float uZoom;

  uniform float uFieldThreshold;
  uniform float uFieldEdge;
  uniform float uBallTaper;
  uniform float uFieldPower;

  uniform float uShade;
  uniform float uOpacity;
  uniform float uCoreShade;
  uniform float uRimLight;
  uniform float uRimWidth;
  uniform float uThicknessRange;

  uniform float iAnimationSize;
  uniform float iBallCount;
  uniform vec4  iMetaBalls[50];
  uniform float enableTransparency;
  uniform float iAnchorCount;
  uniform vec3  iAnchors[16];
  uniform float iAnchorRoundness[16];
  uniform float iAnchorStrength[16];
  uniform float iAnchorYScale[16];
  uniform float iAnchorVisible[16];

  uniform sampler2D uMaskTex;
  uniform float uMaskEnabled;
  uniform vec2  uMaskScale;
  uniform vec2  uMaskOffset;
  uniform float uMaskFloor;

  #if OCCLUDERS > 0
    uniform sampler2D uOccluder0Map;
    uniform vec3  uOccluder0Camera;
    uniform float uOccluder0On;
    varying vec3  vOccluder0;
  #endif
  #if OCCLUDERS > 1
    uniform sampler2D uOccluder1Map;
    uniform vec3  uOccluder1Camera;
    uniform float uOccluder1On;
    varying vec3  vOccluder1;
  #endif

  // Whether the quad whose frame camera and point are written in paints over
  // this fragment completely. That frame is the quad's own local one — the unit
  // plane at z = 0 — so the ray from the camera through this fragment meets it
  // where z reaches 0, and that point plus a half is the UV the quad samples at
  // this same pixel. Same UV, same derivatives, same mip: the alpha read here
  // is the alpha the quad blends with.
  //
  // "Completely" is the threshold: anywhere short of opaque, some of the goo
  // still shows through the quad's edge, and it has to be drawn.
  //
  // Same UV is true to float precision, which is not quite the same thing as
  // the same sample: the hardware snaps texture coordinates to a fraction of a
  // texel, and right where an opaque texel meets a clear one the two reads can
  // land either side of a step — this one reads 1.0, the quad's own reads one
  // step short of it, and a few percent of a pixel's worth of goo goes missing.
  // So it is asked twice, and both have to say opaque: once as the quad asks
  // it, and once two mip levels up, whose wider footprint takes in any clear
  // texel nearby. Together they leave a band a couple of texels wide along
  // every edge drawn as before, and cull the solid interior — which is nearly
  // all of it. The coarse read alone isn't enough: averaging can round a lone
  // translucent texel back up to opaque, and the fine read is what catches it.
  float paintedOver(sampler2D map, vec3 camera, vec3 point) {
    vec3 ray = point - camera;
    vec2 uv = camera.xy - ray.xy * (camera.z / ray.z) + 0.5;
    float onQuad =
      step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    float alpha = min(texture2D(map, uv).a, texture2D(map, uv, 2.0).a);
    return onQuad * step(0.9999, alpha);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  // Coverage of the outline the field is allowed to be seen through, in this
  // plane's own UV. See the FieldMask docs above for the geometry.
  float fieldMask(vec2 uv) {
    if (uMaskEnabled < 0.5) return 1.0;

    vec2 m = uv * uMaskScale + uMaskOffset;

    // Above the floor the outline is read straight off the alpha, so a shape
    // that narrows towards the top — a scalp, a crown, a dome — keeps the
    // field tucked inside it. At and below the floor the width is simply held,
    // which leaves everything under the shape's bottom edge filled rather than
    // cut away. That is the half that matters here: the goo hangs in a gap, and
    // a gap has no alpha of its own to be inside of.
    float outline = texture2D(uMaskTex, vec2(m.x, max(m.y, uMaskFloor))).a;

    // Sideways there is no held width to fall back on. Tested explicitly
    // rather than left to the sampler, because clamp-to-edge smears the border
    // column outward for ever — and a shape that runs off the side of its own
    // texture leaves that column fully opaque.
    float inside = step(0.0, m.x) * step(m.x, 1.0) * step(m.y, 1.0);

    return outline * inside;
  }

  // b = (x, y, radius, yScale)
  float mb(vec4 b, vec2 p) {
    vec2 d = p - b.xy;

    // Anisotropic falloff. Dividing d.y down before the distance test makes the
    // field reach further along Y than X, so a ball bonds with its neighbours
    // above and below while staying narrow sideways: a string, not a bead.
    //
    // The stretch is also asymmetric — smoothstep ramps it from "short" below
    // the centre to "long" above, over the ball's own radius so there's no kink
    // at d.y = 0. The result hangs: a thin tail overhead, a fat bulb beneath.
    float up = smoothstep(-b.z, b.z, d.y);
    float ys = b.w * mix(max(1.0 - uBallTaper, 0.05), 1.0 + uBallTaper, up);
    d.y /= max(ys, 0.01);

    // Below 1 the exponent fattens the kernel's tail, bonding balls across
    // wider gaps so the strings stay unbroken further from their anchor.
    return pow((b.z * b.z) / dot(d, d), uFieldPower);
  }

  float mb_anchor(vec2 c, float r, float roundness, float strength, float yScale, vec2 p) {
    vec2 d = p - c;
    d.y /= max(yScale, 0.01);
    float k = (r * r) / dot(d, d);
    // Scaled by the threshold so anchors keep their silhouette when the
    // threshold is raised to open gaps between the free-floating balls.
    return strength * pow(k, 1.0 / max(roundness, 0.01)) * uFieldThreshold;
  }

  void main() {
    // ── Coverage first ─────────────────────────────────────────────────
    //
    // The plane is deliberately much bigger than the goo on it — it has to be,
    // or the strands would be cut off before they finished falling — so most
    // of what this shader is asked to draw is nothing at all. The holographic
    // fill below is the expensive half by a long way (a trig loop per fragment,
    // then three pow calls and a hash), and until this was reordered every one
    // those empty fragments paid for it in full before the field was even
    // consulted.
    //
    // The field is the cheap half and it is what decides whether the fragment
    // exists, so it goes first and the empties leave. Four of these planes
    // overlap across the middle of the About section, which is four viewports'
    // worth of fill in a frame budget that was already spoken for.
    //
    // And ahead of the field, two tests cheaper still, because "cheap" is
    // relative: the field is eleven pow()s a fragment, and most of the plane
    // never needed them. The outline, when it is zero — the alpha below is
    // multiplied by it, so the fragment was going anyway. And the occluders:
    // the goo is drawn *behind* the face, so everywhere a slice is solid it is
    // painted over in full, and the only goo anyone sees is in the seams. See
    // paintedOver and the occluders prop.
    //
    // Both are sampled here, before any branch, so the samplers keep the
    // derivatives they need from the neighbouring fragments in the quad.
    float mask = fieldMask(vUv);

    float hidden = 0.0;
    #if OCCLUDERS > 0
      hidden = max(hidden, uOccluder0On *
        paintedOver(uOccluder0Map, uOccluder0Camera, vOccluder0));
    #endif
    #if OCCLUDERS > 1
      hidden = max(hidden, uOccluder1On *
        paintedOver(uOccluder1Map, uOccluder1Camera, vOccluder1));
    #endif

    if (mask * uOpacity < 0.002 || hidden > 0.5) discard;

    vec2 coord = (vUv - 0.5) * iAnimationSize;

    float mbField        = 0.0;
    float mbVisibleField = 0.0;

    for (int i = 0; i < 50; i++) {
      if (float(i) >= iBallCount) break;
      float k = mb(iMetaBalls[i], coord);
      mbField        += k;
      mbVisibleField += k;
    }

    for (int i = 0; i < 16; i++) {
      if (float(i) >= iAnchorCount) break;
      float k = mb_anchor(
        iAnchors[i].xy, iAnchors[i].z,
        iAnchorRoundness[i], iAnchorStrength[i], iAnchorYScale[i],
        coord
      );
      mbField += k;
      if (iAnchorVisible[i] > 0.5) mbVisibleField += k;
    }

    float edgeHi = uFieldThreshold * (1.0 + uFieldEdge);
    float fAll     = smoothstep(uFieldThreshold, edgeHi, mbField);
    float fVisible = smoothstep(uFieldThreshold, edgeHi, mbVisibleField);

    float alpha =
      (enableTransparency > 0.5 ? fVisible : 1.0)
      * fVisible * uOpacity * mask;

    // Nothing writes depth here and the pass is already the transparent one,
    // so a discard costs nothing but the fragments it saves. The threshold is
    // half a step of an 8-bit channel: below it the blend is a no-op anyway.
    if (alpha < 0.002) discard;

    // ── Holographic fill ───────────────────────────────────────────────
    vec2 fragCoord = vUv * uResolution;
    float mr = min(uResolution.x, uResolution.y);
    vec2 uv = (fragCoord * 2.0 - uResolution.xy) / mr;
    uv /= uZoom;

    float t = uTime * uTimeScale;

    float d = -t * 0.5 + uSeed * 3.7;
    float a =  uSeed * 1.3;

    for (int i = 0; i < 16; i++) {
      if (float(i) >= uIterations) break;
      float fi = float(i);
      a += cos(fi - d - a * uv.x);
      d += sin(uv.y * fi + a);
    }
    d += t * 0.5;

    float m1 = cos(uv.x * d) * 0.5 + 0.5;
    float m2 = cos(uv.y * a) * 0.5 + 0.5;
    float m3 = sin(d + a)    * 0.5 + 0.5;

    float s = clamp(uSoftness * 0.1, 0.0, 0.9);
    m1 = mix(m1, 0.5, s);
    m2 = mix(m2, 0.5, s);
    m3 = mix(m3, 0.5, s);

    vec3 col = mix(uColor1, uColor2, m1);
    col = mix(col, uColor3, m2);
    col = mix(col, uColor4, m3 * 0.4);

    col *= uColorIntensity;
    col = pow(col, vec3(uGamma));

    float grain = hash21(gl_FragCoord.xy + floor(uTime * 6.0));
    col += (grain - 0.5) * uGrainAmount;

    col *= 0.85 + 0.15 * fAll;

    // ── Volume shading ─────────────────────────────────────────────────
    // How far the field overshoots the iso-surface stands in for how thick
    // the goo is at this pixel: 0 right at the silhouette, 1 deep inside a
    // blob. Without this the field is a flat sticker.
    float thickness = clamp(
      (mbVisibleField - uFieldThreshold) / max(uThicknessRange, 0.001),
      0.0, 1.0
    );

    // Thick core falls into shadow, thin edges stay bright — the same cue
    // that makes a soap bubble or a blob of honey read as rounded.
    col *= mix(1.0, uCoreShade, thickness);

    // Wet highlight hugging the silhouette.
    col += uRimLight * pow(1.0 - thickness, max(uRimWidth, 0.001));

    // Flat multiplier separating stacked layers front-to-back.
    col *= uShade;

    gl_FragColor = vec4(col, alpha);
  }
`;

// ─────────────────────────────────────────────
//  Inner mesh
// ─────────────────────────────────────────────

const MAX_ANCHORS = 16;

/** Bound to the mask samplers when there is no mask — they must point at
 *  something, and a transparent texel is the "clip nothing" identity. */
const EMPTY_MASK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
EMPTY_MASK.needsUpdate = true;

/** How many occluders one field takes — the shader has a slot for each. */
const MAX_OCCLUDERS = 2;

type OccluderSlot = {
  map: { value: THREE.Texture };
  fromLocal: { value: THREE.Matrix4 };
  camera: { value: THREE.Vector3 };
  on: { value: number };
};

const occluderInverse = new THREE.Matrix4();

/**
 * Point one occluder slot at `target` for the draw that is about to happen, or
 * answer false if this frame it can't be trusted to paint over anything.
 *
 * Called from the field's `onBeforeRender`, which is the one moment both
 * world matrices are certain to be the ones this frame is drawn with: the
 * renderer has just updated the scene, and no `useFrame` — whose order against
 * the float, the trips and the drag is whatever subscription order made it — can
 * run in between.
 *
 * Every check is something the shader's test silently assumes. Fail one and the
 * slot is simply off for the frame, which costs speed and never a pixel.
 */
function aimOccluder(
  target: THREE.Mesh | null | undefined,
  field: THREE.Object3D,
  camera: THREE.Camera,
  slot: OccluderSlot,
) {
  if (!target || !target.visible) return false;

  const material = target.material;
  if (Array.isArray(material) || !material.visible) return false;

  // Its alpha has to be exactly the map's: no second map cutting it, no fade
  // on top, no UV transform moving where the map is read.
  const basic = material as THREE.MeshBasicMaterial;
  const map = basic.map;
  if (!map || basic.alphaMap || basic.vertexColors) return false;
  if (basic.opacity < 1 || basic.blending !== THREE.NormalBlending) return false;
  if (
    map.offset.x !== 0 ||
    map.offset.y !== 0 ||
    map.repeat.x !== 1 ||
    map.repeat.y !== 1 ||
    map.rotation !== 0
  ) {
    return false;
  }

  // And it has to be drawn after the field, or there is nothing to paint over.
  if (target.renderOrder <= field.renderOrder) return false;

  if (target.matrixWorld.determinant() === 0) return false;
  occluderInverse.copy(target.matrixWorld).invert();

  slot.fromLocal.value.multiplyMatrices(occluderInverse, field.matrixWorld);
  slot.camera.value
    .setFromMatrixPosition(camera.matrixWorld)
    .applyMatrix4(occluderInverse);
  slot.map.value = map;
  return true;
}

type MaskUniforms = {
  enabled: number;
  texture: THREE.Texture;
  scale: THREE.Vector2;
  offset: THREE.Vector2;
  floor: number;
  /**
   * The mask plane's own size, kept because `setOffset` has to turn a slide
   * measured in the parent's units back into the mask's UV.
   */
  size: THREE.Vector2;
};

/**
 * Write the plane-UV → mask-UV map into `target`, corrected for a field that has
 * been slid by `field` and a mask plane that has gone with it by `mask`.
 *
 * Both writers of the uniform go through here — the frame loop, and `setOffset`
 * itself. The loop alone isn't enough: <MetaBalls /> is a child of whatever is
 * doing the sliding, so its loop is subscribed first and runs first, and a
 * uniform left to it would be a frame behind the mesh position set after it.
 * One frame of the outline trailing the goo is one frame of goo over the edge
 * of it, which is the whole thing this correction exists to stop.
 */
function writeMaskOffset(
  target: THREE.Vector2,
  base: MaskUniforms,
  field: THREE.Vector2,
  mask: THREE.Vector2,
) {
  target.set(
    base.offset.x + (field.x - mask.x) / base.size.x,
    base.offset.y + (field.y - mask.y) / base.size.y,
  );
}

/**
 * Resolve a FieldMask into the affine map from this plane's UV into the mask
 * texture's UV. A point at UV `p` on this plane sits at world
 * `centre + (p - 0.5) * size`, so pushing that through the mask plane's own
 * inverse gives `p * (size / maskSize) + (centre - maskCentre) / maskSize +
 * 0.5 * (1 - size / maskSize)`.
 */
function resolveMask(
  mask: FieldMask | undefined,
  position: [number, number, number],
  scale: [number, number, number],
): MaskUniforms {
  if (!mask) {
    return {
      enabled: 0,
      texture: EMPTY_MASK,
      scale: new THREE.Vector2(1, 1),
      offset: new THREE.Vector2(0, 0),
      floor: 0,
      size: new THREE.Vector2(1, 1),
    };
  }

  const [mw, mh] = mask.scale;
  const kx = scale[0] / mw;
  const ky = scale[1] / mh;

  return {
    enabled: 1,
    texture: mask.texture,
    scale: new THREE.Vector2(kx, ky),
    offset: new THREE.Vector2(
      (position[0] - mask.position[0]) / mw + 0.5 * (1 - kx),
      (position[1] - mask.position[1]) / mh + 0.5 * (1 - ky),
    ),
    // 0 reads the very bottom row, so by default nothing is held and the mask
    // is just the texture's own alpha.
    floor: mask.floor ?? 0,
    size: new THREE.Vector2(mw, mh),
  };
}

type SceneProps = Required<
  Omit<
    HolographicMetaBallsProps,
    "position" | "scale" | "ref" | "mask" | "occluders"
  >
> & {
  position: [number, number, number];
  scale: [number, number, number];
  renderOrder?: number;
  seed: number;
  mask?: FieldMask;
  occluders?: Occluder[];
};

const HolographicMetaBallsMesh = forwardRef<MetaBallsHandle, SceneProps>(
  function HolographicMetaBallsMesh(props, ref) {
    const pauseTargetRef = useRef<"top" | "bottom" | null>(props.pauseTarget);
    const pauseYOffsetRef = useRef<number>(props.pauseYOffset);

    /** How far the field and its mask have been slid — see `setOffset`. */
    const slideField = useRef(new THREE.Vector2());
    const slideMask = useRef(new THREE.Vector2());

    useImperativeHandle(ref, () => ({
      setPauseTarget: (target) => {
        pauseTargetRef.current = target;
      },
      setVisible: (visible) => {
        if (meshRef.current) meshRef.current.visible = visible;
      },
      setPauseYOffset: (offset) => {
        pauseYOffsetRef.current = offset;
      },
      setOffset: (fieldX, fieldY, maskX, maskY) => {
        slideField.current.set(fieldX, fieldY);
        slideMask.current.set(maskX, maskY);
        meshRef.current?.position.set(
          props.position[0] + fieldX,
          props.position[1] + fieldY,
          props.position[2],
        );
        writeMaskOffset(
          uniforms.uMaskOffset.value,
          maskUniforms,
          slideField.current,
          slideMask.current,
        );
      },
      reset: () => {
        pauseTargetRef.current = props.pauseTarget;
        pauseYOffsetRef.current = props.pauseYOffset;

        slideField.current.set(0, 0);
        slideMask.current.set(0, 0);
        meshRef.current?.position.fromArray(props.position);
        // Dropped rather than rewritten: the frame loop seeds them from the
        // natural lane layout the moment it finds them missing, which is
        // exactly what it did on the first frame.
        ballPositions.current = null;
        if (meshRef.current) meshRef.current.visible = true;
      },
    }));

    const metaBalls = useMemo(
      () => Array.from({ length: 50 }, () => new THREE.Vector4()),
      [],
    );

    const ballParams = useMemo(() => {
      return Array.from({ length: props.ballCount }, (_, i) => {
        const h = hash31(i + 1 + props.seed * 100.0);
        // Second sample so the static scatter doesn't correlate with size/phase
        const g = hash31(i + 501 + props.seed * 100.0);
        return {
          st: h[0] * Math.PI * 2,
          speed: 0.5 + h[1],
          amp: 4 + h[2] * 4,
          radius: props.ballRadius + h[1] * props.ballRadiusVariance,
          yOffset: (g[0] * 2 - 1) * props.ballSpreadY,
          // Uneven strand lengths — a row of identical strings reads as a comb.
          yScale:
            props.ballYScale * (1 + (g[1] * 2 - 1) * props.ballYScaleVariance),
        };
      });
    }, [
      props.ballCount,
      props.seed,
      props.ballRadius,
      props.ballRadiusVariance,
      props.ballSpreadY,
      props.ballYScale,
      props.ballYScaleVariance,
    ]);

    // Tracked positions for lerping — initialised lazily on first frame
    const ballPositions = useRef<{ x: number; y: number }[] | null>(null);

    // ── Anchor arrays ────────────────────────────
    const anchorPositions = useMemo(
      () => Array.from({ length: MAX_ANCHORS }, () => new THREE.Vector3()),
      [],
    );
    const anchorRoundness = useMemo(
      () => new Float32Array(MAX_ANCHORS).fill(1),
      [],
    );
    const anchorStrength = useMemo(
      () => new Float32Array(MAX_ANCHORS).fill(1),
      [],
    );
    const anchorYScale = useMemo(
      () => new Float32Array(MAX_ANCHORS).fill(1),
      [],
    );
    const anchorVisible = useMemo(
      () => new Float32Array(MAX_ANCHORS).fill(1),
      [],
    );

    useMemo(() => {
      const list = props.anchors.slice(0, MAX_ANCHORS);
      list.forEach((a, i) => {
        anchorPositions[i].set(a.x, a.y, a.radius);
        anchorRoundness[i] = a.roundness ?? 1.0;
        anchorStrength[i] = a.strength ?? 1.0;
        anchorYScale[i] = a.yScale ?? 1.0;
        anchorVisible[i] = (a.visible ?? true) ? 1.0 : 0.0;
      });
      for (let i = list.length; i < MAX_ANCHORS; i++) {
        anchorPositions[i].set(0, 0, 0);
        anchorRoundness[i] = 1;
        anchorStrength[i] = 1;
        anchorYScale[i] = 1;
        anchorVisible[i] = 1;
      }
    }, [props.anchors]);

    // ── Silhouette mask ──────────────────────────
    const maskUniforms = useMemo(
      () => resolveMask(props.mask, props.position, props.scale),
      [props.mask, props.position, props.scale],
    );

    // Constant for the life of the props, but the frame loop below used to
    // rebuild all four every frame: a THREE.Color, an sRGB→linear conversion
    // (three pows) and a Vector3 apiece, which across the four instances on the
    // face came to 32 throwaway objects a frame for values that never move.
    const holoColors = useMemo(
      () => [
        hexToVec3(props.holoColor1),
        hexToVec3(props.holoColor2),
        hexToVec3(props.holoColor3),
        hexToVec3(props.holoColor4),
      ],
      [props.holoColor1, props.holoColor2, props.holoColor3, props.holoColor4],
    );

    // ── Uniforms ─────────────────────────────────
    const uniforms = useMemo(
      () => ({
        uTime: { value: 0 },
        uResolution: {
          value: new THREE.Vector2(window.innerWidth, window.innerHeight),
        },
        uTimeScale: { value: props.holoTimeScale },
        uSeed: { value: props.holoSeed },
        uIterations: { value: props.holoIterations },
        uColor1: { value: hexToVec3(props.holoColor1) },
        uColor2: { value: hexToVec3(props.holoColor2) },
        uColor3: { value: hexToVec3(props.holoColor3) },
        uColor4: { value: hexToVec3(props.holoColor4) },
        uColorIntensity: { value: props.holoColorIntensity },
        uSoftness: { value: props.holoSoftness },
        uGamma: { value: props.holoGamma },
        uGrainAmount: { value: props.holoGrainAmount },
        uZoom: { value: props.holoZoom ?? 1.0 },
        uFieldThreshold: { value: props.fieldThreshold },
        uFieldEdge: { value: props.fieldEdge },
        uBallTaper: { value: props.ballTaper },
        uFieldPower: { value: props.fieldPower },
        uShade: { value: props.shade },
        uOpacity: { value: props.opacity },
        uCoreShade: { value: props.coreShade },
        uRimLight: { value: props.rimLight },
        uRimWidth: { value: props.rimWidth },
        uThicknessRange: { value: props.thicknessRange },
        iAnimationSize: { value: props.animationSize },
        iBallCount: { value: props.ballCount },
        iMetaBalls: { value: metaBalls },
        enableTransparency: { value: props.enableTransparency ? 1.0 : 0.0 },
        iAnchorCount: { value: Math.min(props.anchors.length, MAX_ANCHORS) },
        iAnchors: { value: anchorPositions },
        iAnchorRoundness: { value: anchorRoundness },
        iAnchorStrength: { value: anchorStrength },
        iAnchorYScale: { value: anchorYScale },
        iAnchorVisible: { value: anchorVisible },
        uMaskTex: { value: maskUniforms.texture },
        uMaskEnabled: { value: maskUniforms.enabled },
        uMaskScale: { value: maskUniforms.scale.clone() },
        uMaskOffset: { value: maskUniforms.offset.clone() },
        uMaskFloor: { value: maskUniforms.floor },
        // written per draw, see the occluders' `onBeforeRender` below
        uOccluder0Map: { value: EMPTY_MASK as THREE.Texture },
        uOccluder0FromLocal: { value: new THREE.Matrix4() },
        uOccluder0Camera: { value: new THREE.Vector3() },
        uOccluder0On: { value: 0 },
        uOccluder1Map: { value: EMPTY_MASK as THREE.Texture },
        uOccluder1FromLocal: { value: new THREE.Matrix4() },
        uOccluder1Camera: { value: new THREE.Vector3() },
        uOccluder1On: { value: 0 },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    );

    // Through the constructor, not the `uniforms` prop: R3F copies what that
    // prop is given (since 9.6), and the frame loop below writes to these.
    const materialArgs = useMemo(
      (): [THREE.ShaderMaterialParameters] => [{ uniforms }],
      [uniforms],
    );

    const uniformsRef = useRef(uniforms);
    useMemo(() => {
      uniformsRef.current.iAnchorCount.value = Math.min(
        props.anchors.length,
        MAX_ANCHORS,
      );
    }, [props.anchors]);

    // Ref to the mesh so we can read its world position for coordinate mapping
    const meshRef = useRef<THREE.Mesh>(null);

    // ── Occluders ────────────────────────────
    //
    // A compile-time count rather than a uniform one, so a field that has none
    // carries no trace of them — not even the texture reads.
    const occluderCount = Math.min(props.occluders?.length ?? 0, MAX_OCCLUDERS);
    const defines = useMemo(
      () => ({ OCCLUDERS: occluderCount }),
      [occluderCount],
    );

    useLayoutEffect(() => {
      const mesh = meshRef.current;
      const list = props.occluders;
      if (!mesh || !list || occluderCount === 0) return;

      const slots: OccluderSlot[] = [
        {
          map: uniforms.uOccluder0Map,
          fromLocal: uniforms.uOccluder0FromLocal,
          camera: uniforms.uOccluder0Camera,
          on: uniforms.uOccluder0On,
        },
        {
          map: uniforms.uOccluder1Map,
          fromLocal: uniforms.uOccluder1FromLocal,
          camera: uniforms.uOccluder1Camera,
          on: uniforms.uOccluder1On,
        },
      ];

      // At draw time, not in the frame loop — see aimOccluder.
      mesh.onBeforeRender = (_renderer, _scene, camera, _geometry, material) => {
        for (let i = 0; i < occluderCount; i++) {
          slots[i].on.value = aimOccluder(list[i](), mesh, camera, slots[i])
            ? 1
            : 0;
        }

        // Three re-uploads a material's uniforms whenever it switches to it,
        // which every draw of this one does today. Said outright anyway, so
        // that staying true is not what correctness hangs on.
        (material as THREE.ShaderMaterial).uniformsNeedUpdate = true;
      };

      return () => {
        mesh.onBeforeRender = () => {};
      };
    }, [props.occluders, occluderCount, uniforms]);

    // ── Cursor state ─────────────────────────────
    /** Raw cursor position on this plane, in animation space, this frame. */
    const pointerTarget = useRef(new THREE.Vector2());
    /** The smoothed one the balls actually answer to — see `ease`. */
    const pointerPos = useRef(new THREE.Vector2());
    /** False until the first successful trace, so the smoothing has a real
     *  position to start from instead of the middle of the field. */
    const pointerReady = useRef(false);

    // ── Animation ────────────────────────────────
    useFrame(({ clock, size, camera, pointer }) => {
      // A hidden field drives nothing, and Head hides the goo for good the
      // moment a piece leaves the assembled face — so without this the four
      // instances go on paying for a full uniform rewrite every frame for the
      // rest of the session.
      if (meshRef.current && !meshRef.current.visible) {
        // The smoothed cursor goes stale while hidden — the head can be
        // reassembled anywhere on screen — so it is dropped rather than eased
        // out of on the first frame back, which would drag the goo across the
        // field on its way to catching up.
        pointerReady.current = false;
        return;
      }

      // Ball motion is offset by `seed`; the holographic fill has its own phase
      // so instances can move independently but still share a colour.
      const t = clock.getElapsedTime() + props.seed * 10.0;
      uniforms.uTime.value = clock.getElapsedTime() + props.holoTimeOffset;
      uniforms.uResolution.value.set(size.width, size.height);

      uniforms.uTimeScale.value = props.holoTimeScale;
      uniforms.uSeed.value = props.holoSeed;
      uniforms.uIterations.value = props.holoIterations;
      uniforms.uColor1.value.copy(holoColors[0]);
      uniforms.uColor2.value.copy(holoColors[1]);
      uniforms.uColor3.value.copy(holoColors[2]);
      uniforms.uColor4.value.copy(holoColors[3]);
      uniforms.uColorIntensity.value = props.holoColorIntensity;
      uniforms.uSoftness.value = props.holoSoftness;
      uniforms.uGamma.value = props.holoGamma;
      uniforms.uGrainAmount.value = props.holoGrainAmount;
      uniforms.uZoom.value = props.holoZoom;
      uniforms.uFieldThreshold.value = props.fieldThreshold;
      uniforms.uFieldEdge.value = props.fieldEdge;
      uniforms.uBallTaper.value = props.ballTaper;
      uniforms.uFieldPower.value = props.fieldPower;
      uniforms.uShade.value = props.shade;
      uniforms.uOpacity.value = props.opacity;
      uniforms.uCoreShade.value = props.coreShade;
      uniforms.uRimLight.value = props.rimLight;
      uniforms.uRimWidth.value = props.rimWidth;
      uniforms.uThicknessRange.value = props.thicknessRange;

      uniforms.uMaskTex.value = maskUniforms.texture;
      uniforms.uMaskEnabled.value = maskUniforms.enabled;
      uniforms.uMaskScale.value.copy(maskUniforms.scale);
      writeMaskOffset(
        uniforms.uMaskOffset.value,
        maskUniforms,
        slideField.current,
        slideMask.current,
      );
      uniforms.uMaskFloor.value = maskUniforms.floor;

      const anchors = props.anchors;
      const topAnchor = anchors[0] ?? { x: 0, y: 37.5 };
      const bottomAnchor = anchors[1] ?? { x: 0, y: -37.5 };

      const target =
        pauseTargetRef.current === "top"
          ? topAnchor
          : pauseTargetRef.current === "bottom"
            ? bottomAnchor
            : null;

      const lerpSpeed = props.pauseSpeed;
      const count = props.ballCount;

      // Lazy-init tracked positions to current natural positions
      if (!ballPositions.current) {
        ballPositions.current = Array.from({ length: count }, (_, i) => {
          const p = ballParams[i];
          const laneT = count > 1 ? i / (count - 1) : 0.5;
          return {
            x: (laneT * 2 - 1) * props.animationSize * 0.4 * props.clumpFactor,
            y:
              topAnchor.y * 1.3 +
              p.yOffset +
              Math.sin(t * props.speed * p.speed + p.st) *
                p.amp *
                props.clumpFactor,
          };
        });
      }

      // ── Cursor ───────────────────────────────────────────────────────────
      //
      // Traced once for the whole instance, not once per ball, and only while
      // the balls are actually free: a migration to an anchor is a scripted
      // move with somewhere definite to be, and a cursor tugging at it just
      // fights the lerp. `react` staying null is also what lets an instance
      // that never opted in skip all of this.
      const react = target ? null : props.pointerReaction;

      // Same reasoning as the hidden case above: a migration can run for as
      // long as it likes, and the cursor is somewhere else entirely by the end
      // of it. Dropped so the balls are handed a fresh position on release.
      if (!react) pointerReady.current = false;

      if (react && meshRef.current) {
        const traced = pointerInAnimationSpace(
          meshRef.current,
          camera,
          pointer,
          props.animationSize,
          pointerTarget.current,
        );

        // A miss leaves the smoothed position where it was, so the goo relaxes
        // out of its last displacement instead of snapping flat.
        if (traced) {
          const ease = react.ease ?? POINTER_DEFAULTS.ease;
          if (pointerReady.current) {
            pointerPos.current.lerp(pointerTarget.current, ease);
          } else {
            // First trace of the instance's life. Jumped to rather than eased
            // from the origin, which is the middle of the field: easing from
            // there drags every ball through a shove none of them asked for.
            pointerPos.current.copy(pointerTarget.current);
            pointerReady.current = true;
          }
        }
      }

      const pointerRadius = react?.radius ?? POINTER_DEFAULTS.radius;
      const pointerSign =
        (react?.mode ?? POINTER_DEFAULTS.mode) === "attract" ? -1 : 1;
      const pointerPush =
        (react?.strength ?? POINTER_DEFAULTS.strength) * pointerSign;
      const pointerScaleX = react?.scaleX ?? POINTER_DEFAULTS.scaleX;
      const pointerScaleY = react?.scaleY ?? POINTER_DEFAULTS.scaleY;
      const pointerActive =
        react !== null && react !== undefined && pointerReady.current;

      for (let i = 0; i < count; i++) {
        const p = ballParams[i];
        const laneT = count > 1 ? i / (count - 1) : 0.5;

        // Natural (free-floating) position
        const naturalX =
          (laneT * 2 - 1) * props.animationSize * 0.4 * props.clumpFactor;
        const naturalY =
          topAnchor.y * 1.3 +
          p.yOffset +
          Math.sin(t * props.speed * p.speed + p.st) *
            p.amp *
            props.clumpFactor;

        let targetY = 0;

        if (target) {
          targetY =
            pauseTargetRef.current === "top"
              ? target.y + pauseYOffsetRef.current
              : target.y - pauseYOffsetRef.current;
        }

        const destX = target ? target.x : naturalX;
        const destY = target ? targetY : naturalY;

        ballPositions.current[i].x = THREE.MathUtils.lerp(
          ballPositions.current[i].x,
          destX,
          lerpSpeed,
        );
        ballPositions.current[i].y = THREE.MathUtils.lerp(
          ballPositions.current[i].y,
          destY,
          lerpSpeed,
        );

        let finalX = ballPositions.current[i].x;
        let finalY = ballPositions.current[i].y;

        // ── Cursor displacement ──────────────────────────────────────────────
        //
        // Applied on top of the settled position rather than folded into the
        // lerp's destination, so the drift underneath keeps running at its own
        // pace and the goo springs back the moment the cursor leaves. The
        // falloff is smoothstep on distance, which flattens at both ends: no
        // kink at the rim as a ball enters the cursor's reach, and no spike as
        // it passes under it.
        if (pointerActive) {
          const dx = finalX - pointerPos.current.x;
          const dy = finalY - pointerPos.current.y;
          const dist = Math.hypot(dx, dy);

          if (dist < pointerRadius) {
            const falloff = 1 - dist / pointerRadius;
            const eased = falloff * falloff * (3 - 2 * falloff);
            // A ball sitting exactly under the cursor has no direction to be
            // pushed in. Left alone rather than given an arbitrary one, since
            // its neighbours moving around it reads as it being held in place.
            const push = dist > 1e-4 ? (pointerPush * eased) / dist : 0;

            finalX += dx * push * pointerScaleX;
            finalY += dy * push * pointerScaleY;
          }
        }

        // ── Invisible walls: clamp X within [wallMinX, wallMaxX] ─────────────

        if (props.wallMinX !== null && finalX < props.wallMinX) {
          finalX = props.wallMinX;
        } else if (props.wallMaxX !== null && finalX > props.wallMaxX) {
          finalX = props.wallMaxX;
        }

        metaBalls[i].set(finalX, finalY, p.radius, p.yScale);
      }
    });

    return (
      <mesh
        position={props.position}
        scale={props.scale}
        renderOrder={props.renderOrder ?? 1}
        ref={meshRef}
        // Purely decorative: never a hit target, so it stays out of raycasts
        // even if something above it starts listening for pointer events.
        raycast={() => null}
      >
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          args={materialArgs}
          fragmentShader={fragmentShader}
          vertexShader={vertexShader}
          defines={defines}
          transparent={props.enableTransparency}
          depthWrite={false}
        />
      </mesh>
    );
  },
);

// ─────────────────────────────────────────────
//  Public component
// ─────────────────────────────────────────────

const HolographicMetaBalls = forwardRef<
  MetaBallsHandle,
  HolographicMetaBallsProps
>(function HolographicMetaBalls(
  {
    speed = 0.5,
    animationSize = 50,
    ballCount = 20,
    clumpFactor = 0.8,
    ballRadius = 0.8,
    ballRadiusVariance = 1.2,
    ballSpreadY = 0,
    ballYScale = 1,
    ballYScaleVariance = 0,
    ballTaper = 0,
    fieldPower = 1,
    fieldThreshold = 1.0,
    fieldEdge = 0.02,
    shade = 1,
    opacity = 1,
    coreShade = 1,
    rimLight = 0,
    rimWidth = 2,
    thicknessRange = 1.5,
    enableTransparency = false,
    mask,
    occluders,
    anchors = [
      {
        x: 0,
        y: 37.5,
        radius: 20,
        roundness: 1,
        strength: 1,
        yScale: 1,
        visible: true,
      },
      {
        x: 0,
        y: -37.5,
        radius: 20,
        roundness: 1,
        strength: 1,
        yScale: 1,
        visible: true,
      },
    ],
    position = [0, 0, 0],
    scale = [1, 1, 1],
    renderOrder = 1,
    seed = 0,
    pauseTarget = null,
    pauseSpeed = 0.2,
    pauseYOffset = 5,
    pointerReaction = null,
    wallMinX = null,
    wallMaxX = null,
    holoTimeScale = HOLO.timeScale,
    holoTimeOffset = seed * 10,
    holoSeed = HOLO.seed,
    holoIterations = HOLO.iterations,
    holoColor1 = HOLO.color1,
    holoColor2 = HOLO.color2,
    holoColor3 = HOLO.color3,
    holoColor4 = HOLO.color4,
    holoColorIntensity = HOLO.colorIntensity,
    holoSoftness = HOLO.softness,
    holoGamma = HOLO.gamma,
    holoGrainAmount = HOLO.grainAmount,
    holoZoom = HOLO.zoom,
  },
  ref,
) {
  return (
    <HolographicMetaBallsMesh
      speed={speed}
      animationSize={animationSize}
      ballCount={ballCount}
      clumpFactor={clumpFactor}
      ballRadius={ballRadius}
      ballRadiusVariance={ballRadiusVariance}
      ballSpreadY={ballSpreadY}
      ballYScale={ballYScale}
      ballYScaleVariance={ballYScaleVariance}
      ballTaper={ballTaper}
      fieldPower={fieldPower}
      fieldThreshold={fieldThreshold}
      fieldEdge={fieldEdge}
      shade={shade}
      opacity={opacity}
      coreShade={coreShade}
      rimLight={rimLight}
      rimWidth={rimWidth}
      thicknessRange={thicknessRange}
      enableTransparency={enableTransparency}
      mask={mask}
      occluders={occluders}
      anchors={anchors}
      position={position}
      scale={scale}
      renderOrder={renderOrder}
      seed={seed}
      pauseTarget={pauseTarget}
      pauseSpeed={pauseSpeed}
      pauseYOffset={pauseYOffset}
      pointerReaction={pointerReaction}
      ref={ref}
      wallMinX={wallMinX}
      wallMaxX={wallMaxX}
      holoTimeScale={holoTimeScale}
      holoTimeOffset={holoTimeOffset}
      holoSeed={holoSeed}
      holoIterations={holoIterations}
      holoColor1={holoColor1}
      holoColor2={holoColor2}
      holoColor3={holoColor3}
      holoColor4={holoColor4}
      holoColorIntensity={holoColorIntensity}
      holoSoftness={holoSoftness}
      holoGamma={holoGamma}
      holoGrainAmount={holoGrainAmount}
      holoZoom={holoZoom}
    />
  );
});

export default HolographicMetaBalls;
export type { HolographicMetaBallsProps };
