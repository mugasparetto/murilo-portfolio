import * as THREE from "three";

import {
  calmChunk,
  doorPatternChunk,
  hexToLinearVec3,
} from "@/app/components/fluidShader";
import {
  SPOT,
  gridSpotChunk,
  gridSpotUniforms,
} from "@/app/helpers/gridSpotlight";
import { defaultParams } from "@/slices/Hero/scene-core/params";

import { TUNNEL } from "./presets";

/**
 * The tunnel's three materials.
 *
 * All of them carry their own distance fade rather than reading `scene.fog`,
 * and that is not a preference. The canvas is shared: a fog on the scene would
 * reach every `fog: true` material the hero and the about section own, and
 * those two are lit by hand-written shaders that have no fog term at all — so
 * the setting would darken some of their meshes and none of their shaders, at
 * every scroll position rather than only inside this section. Carrying it here
 * costs six lines and stays where it is put.
 */

const FADE_UNIFORMS = /* glsl */ `
  uniform float uFogNear;
  uniform float uFogFar;
`;

const FADE_VARYING = /* glsl */ `
  varying float vDepth;
`;

/** view-space distance, which is what a fog is a function of */
const FADE_VERTEX = /* glsl */ `
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
`;

const FADE_FACTOR = /* glsl */ `
  float fade = 1.0 - smoothstep(uFogNear, uFogFar, vDepth);
`;

/** a number as a GLSL float literal */
const glslFloat = (n: number) => n.toFixed(4);

/* ==========================================================================
   The pool's light on the walls
   ========================================================================== */

/**
 * The pool mirrored on the walls round it, as the hero's door is on the steps
 * and the ground (Hero/scene-core/reflectionShader), and made the same way.
 * The pool's own picture is drawn once a frame into a small texture (see
 * `poolImage` in ./resources), and the walls read that: a point some way up
 * the tube from the water shows the picture as far in from its rim, blurred
 * more the further it has travelled, and fading out.
 *
 * On the wall and on its lines both. The lines are drawn over the wall, not
 * added to it, so a wall lit on its own would have them cut out of it dark.
 */
export const POOL_REFLECTION = {
  /** how bright it is at the water's edge, as a share of the pool */
  strength: 0.22,
  /**
   * How far up the tube it goes, in tube radii: where the middle of the pool's
   * picture lands, and the light is out. The plunge before the pool is 2.55
   * long, and the last poster ends where it starts, so any further and the
   * light would stop at that poster's edge.
   */
  reach: 2.2,
  /** glossy blur, 0 a clean mirror; the door's is 1 */
  roughness: 1,
};

/** the disc's radius over the tube's: enough to be past the wall's facets */
export const POOL_OVERLAP = 1.06;

/** the picture's size, in texels: see `poolImage` in ./resources */
export const POOL_IMAGE_SIZE = 256;

/** Shared by the wall and its lines: one write reaches both. */
export type PoolLight = {
  /** the pool's picture, over the disc's own uv */
  uPoolImage: THREE.IUniform<THREE.Texture>;
  /**
   * From the tunnel's space into the pool's: the water at z = 0, the camera
   * coming from +z, and the tube's radius as 1.
   */
  uPoolSpace: THREE.IUniform<THREE.Matrix4>;
};

const POOL_LIGHT_VERT_HEAD = /* glsl */ `
  #ifdef POOL_LIGHT
  uniform mat4 uPoolSpace;
  varying vec3 vPool;
  #endif
`;

const POOL_LIGHT_VERT = /* glsl */ `
  #ifdef POOL_LIGHT
  vPool = (uPoolSpace * vec4(position, 1.0)).xyz;
  #endif
`;

/**
 * `poolLight()` is what the pool puts on the surface here, linear, before the
 * tunnel's fade; black without the define.
 *
 * The same on both sides of the water: the disc is feathered at its rim, and
 * the wall behind it shows through there, so the light runs on under the edge
 * instead of stopping at a dark ring.
 */
const POOL_LIGHT_FRAG = /* glsl */ `
  #ifdef POOL_LIGHT
  uniform sampler2D uPoolImage;
  varying vec3 vPool;

  // the picture at a point of the pool, whose rim is 1 from its middle
  vec3 poolPicture(vec2 at, float lod) {
    return textureLod(uPoolImage, 0.5 + at * ${glslFloat(0.5 / POOL_OVERLAP)}, lod).rgb;
  }
  #endif

  vec3 poolLight() {
    #ifdef POOL_LIGHT
    // 0 at the water, 1 where the middle of the picture lands
    float k = abs(vPool.z) / ${glslFloat(POOL_REFLECTION.reach)};
    if (k >= 1.0) return vec3(0.0);

    vec2 dir = normalize(vPool.xy);
    vec2 at = dir * (1.0 - k);

    // The door's blur: mostly along the tube, a third as far round it. Its
    // three taps are not enough here, where the wall fills the screen and each
    // would show as a ghost of its own. So these are five, and each reads the
    // picture blurred already, by about the gap to the next.
    float blur = ${glslFloat(POOL_REFLECTION.roughness)} * (0.08 + k) * 0.5;
    vec2 tap = (dir + vec2(-dir.y, dir.x) * 0.35) * (blur * 0.5);
    float lod = log2(max(blur * ${glslFloat((0.25 * POOL_IMAGE_SIZE) / POOL_OVERLAP)}, 1.0));
    vec3 col = poolPicture(at, lod) * 0.3
             + (poolPicture(at + tap, lod) + poolPicture(at - tap, lod)) * 0.23
             + (poolPicture(at + 2.0 * tap, lod) + poolPicture(at - 2.0 * tap, lod)) * 0.12;

    float fall = 1.0 - smoothstep(0.0, 1.0, k);
    return col * (fall * fall * ${glslFloat(POOL_REFLECTION.strength)});
    #else
    return vec3(0.0);
    #endif
  }
`;

/* ==========================================================================
   The wireframe
   ========================================================================== */

const GRID_VERT = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  ${POOL_LIGHT_VERT_HEAD}
  varying vec3 vColor;
  varying vec3 vView;
  varying vec3 vNormal;

  void main() {
    ${POOL_LIGHT_VERT}
    vColor = color;
    // for the hover spotlight: where the line is, and which way the wall
    // faces there — see ./geometry
    vView = (modelViewMatrix * vec4(position, 1.0)).xyz;
    vNormal = normalMatrix * normal;
    ${FADE_VERTEX}
  }
`;

/**
 * Faded in alpha rather than mixed towards the fog colour, which is what a
 * `THREE.Fog` would do. Over a black background the two are the same picture,
 * but the lines are drawn with depth writes off and on top of the shell: a line
 * mixed to black is still *painted*, so a fogged-out ring would quietly darken
 * the wall behind it. Fading the alpha leaves it alone.
 *
 * The hover spotlight (app/helpers/gridSpotlight) is added on top: a line
 * under the cursor goes past white and the bloom spreads it, which is the only
 * way a one-pixel line can glow. Where it lands is the cursor's ray meeting
 * the wall's tangent plane at the line, so it lies on the tube as it curves
 * away; and it goes into the distance through the same alpha.
 *
 * The pool's light is added as the wall behind has it, its fade included, so a
 * half-faded line over the wall comes out exactly as lit as the wall.
 */
const GRID_FRAG = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  uniform float uOpacity;
  uniform float uSpotGain;
  varying vec3 vColor;
  varying vec3 vView;
  varying vec3 vNormal;
  ${gridSpotChunk}
  ${POOL_LIGHT_FRAG}

  void main() {
    ${FADE_FACTOR}
    vec3 col = vColor + uSpotColor * (uSpotGain * gridSpot(vView, vNormal));
    col += poolLight() * fade;
    gl_FragColor = vec4(col, uOpacity * fade);
  }
`;

export function makeGridMaterial(pool: PoolLight | null) {
  return new THREE.ShaderMaterial({
    defines: pool ? { POOL_LIGHT: "" } : {},
    uniforms: {
      ...pool,
      uFogNear: { value: TUNNEL.fogNear * TUNNEL.scale },
      uFogFar: { value: TUNNEL.fogFar * TUNNEL.scale },
      // 1, so that a line's rendered value over black *is* its vertex colour —
      // which is what lets {@link TUNNEL.level} be quoted as an alpha and
      // compared with the About grid's directly. The level varies along the
      // flight, so it has to live in the colour rather than here; see
      // ./geometry.
      //
      // Which leaves this free for the one thing that is a fact about the
      // whole wireframe at once: ../scene/Scene runs it up from 0 over the
      // handover, so this grid arrives exactly as the About section's copy of
      // it leaves rather than on top of it.
      uOpacity: { value: 1 },
      // shared objects, driven by <GridSpotlight />
      ...gridSpotUniforms,
      uSpotRadius: { value: SPOT.tunnel.radius },
      uSpotGain: { value: SPOT.tunnel.gain },
    },
    vertexShader: GRID_VERT,
    fragmentShader: GRID_FRAG,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });
}

/* ==========================================================================
   The shell
   ========================================================================== */

const SHELL_VERT = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  ${POOL_LIGHT_VERT_HEAD}

  void main() {
    ${POOL_LIGHT_VERT}
    ${FADE_VERTEX}
  }
`;

const SHELL_FRAG = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  uniform vec3 uColor;
  ${POOL_LIGHT_FRAG}

  void main() {
    ${FADE_FACTOR}
    gl_FragColor = vec4((uColor + poolLight()) * fade, 1.0);
  }
`;

/**
 * A solid shell just behind the wireframe, near the background colour.
 *
 * You only see it by the pool, whose light it catches (see
 * {@link POOL_REFLECTION}). It fills the depth buffer, which is what stops the grid
 * being an X-ray of the whole flight at once — without it every ring of every
 * turn behind the wall is drawn over the one in front. Offset in depth rather
 * than in space, because the surface is seen from both sides over the course of
 * the scroll and a shell pushed outward would be inside the tube for half of
 * it.
 */
export function makeShellMaterial(pool: PoolLight | null) {
  return new THREE.ShaderMaterial({
    defines: pool ? { POOL_LIGHT: "" } : {},
    uniforms: {
      ...pool,
      uFogNear: { value: TUNNEL.fogNear * TUNNEL.scale },
      uFogFar: { value: TUNNEL.fogFar * TUNNEL.scale },
      uColor: { value: new THREE.Color(TUNNEL.colorShell) },
    },
    vertexShader: SHELL_VERT,
    fragmentShader: SHELL_FRAG,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
}

/* ==========================================================================
   The title
   ========================================================================== */

const TITLE_VERT = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  varying vec2 vUv;

  void main() {
    vUv = uv;
    ${FADE_VERTEX}
  }
`;

/**
 * The whole block from one line of type.
 *
 * The texture holds the word once, cap-height tall: solid in red, outlined in
 * green, each channel its own coverage. Everything else is laid out here, in
 * *cap heights* down the sheet from the top of the caps — the caps themselves
 * at 0 to 1, then every echo as the outline again, shifted down by its gap and
 * cut to the slice its reveal leaves showing above its baseline.
 *
 * Two kinds of echo. The first three are the hero name's, irregular and so
 * listed one by one. The wake after them is regular — a fixed pitch, with the
 * reveal and the brightness tapering along it — so the one echo that can cover
 * a given row is found by arithmetic rather than by looping over all of them:
 * one texture read for the wake, however long it is.
 *
 * Every read goes through `textureGrad` with the derivatives of the caps' own
 * coordinates. Each echo is the same mapping shifted, so those are its
 * derivatives too — and a read inside a branch cannot take its own, since the
 * branch is exactly what differs between neighbouring pixels at a cut.
 *
 * Faded in alpha over black, for the wireframe's reason: the sheet sits on the
 * wall and has to go into the distance with it.
 */
const TITLE_FRAG = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  uniform sampler2D uMap;
  /** texture v at the top of the caps, and texture v per cap height */
  uniform vec2 uLine;
  /** the sheet's v as cap heights: at its top edge, and across its height */
  uniform vec2 uSpan;
  uniform float uFill;
  uniform float uStroke;
  uniform float uOpacity;
  /** how far under its baseline an echo's cut reaches, in cap heights */
  uniform float uSlop;
  /** the hero's three: gap, reveal, brightness */
  uniform vec3 uEchoes[3];
  /** the wake: first gap, pitch, count */
  uniform vec3 uWake;
  /** and its taper: reveal from, to; brightness from, to */
  uniform vec4 uTaper;
  varying vec2 vUv;

  /** coverage of the slice an echo leaves showing, antialiased at both cuts */
  float cut(float y, float reveal, float aa) {
    return clamp((y - (1.0 - reveal)) / aa + 0.5, 0.0, 1.0)
         * clamp((1.0 + uSlop - y) / aa + 0.5, 0.0, 1.0);
  }

  void main() {
    ${FADE_FACTOR}

    float y = uSpan.x + vUv.y * uSpan.y;
    vec2 at = vec2(vUv.x, uLine.x + y * uLine.y);
    vec2 dx = dFdx(at);
    vec2 dy = dFdy(at);
    float aa = max(fwidth(y), 1e-4);

    float fill = textureGrad(uMap, at, dx, dy).r
               * step(0.0, at.y) * step(at.y, 1.0);

    float stroke = 0.0;

    for (int i = 0; i < 3; i++) {
      float e = y - uEchoes[i].x;
      float m = cut(e, uEchoes[i].y, aa);
      if (m > 0.0) {
        vec2 st = vec2(vUv.x, uLine.x + e * uLine.y);
        stroke += m * uEchoes[i].z * textureGrad(uMap, st, dx, dy).g;
      }
    }

    // the first wake echo whose lower cut is still below this row
    float k = ceil((y - 1.0 - uSlop - uWake.x) / uWake.y);
    if (k >= 0.0 && k < uWake.z) {
      float t = uWake.z > 1.0 ? k / (uWake.z - 1.0) : 0.0;
      float e = y - (uWake.x + k * uWake.y);
      float m = cut(e, mix(uTaper.x, uTaper.y, t), aa);
      if (m > 0.0) {
        vec2 st = vec2(vUv.x, uLine.x + e * uLine.y);
        stroke += m * mix(uTaper.z, uTaper.w, t)
                * textureGrad(uMap, st, dx, dy).g;
      }
    }

    float a = (fill * uFill + stroke * uStroke) * uOpacity * fade;
    gl_FragColor = vec4(vec3(1.0), a);
  }
`;

export type TitleLayout = {
  /** the one line of type: solid in red, outlined in green */
  map: THREE.Texture;
  /** texture v at the top of the caps, and per cap height */
  line: [number, number];
  /** sheet v as cap heights: at the top edge, and across the whole sheet */
  span: [number, number];
  fill: number;
  stroke: number;
  slop: number;
  /** the hero's three echoes: gap, reveal, brightness */
  echoes: [number, number, number][];
  /** first gap, pitch, count — all in cap heights but the count */
  wake: [number, number, number];
  /** reveal from, to; brightness from, to */
  taper: [number, number, number, number];
};

export function makeTitleMaterial(layout: TitleLayout) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFogNear: { value: TUNNEL.fogNear * TUNNEL.scale },
      uFogFar: { value: TUNNEL.fogFar * TUNNEL.scale },
      uMap: { value: layout.map },
      uLine: { value: new THREE.Vector2(...layout.line) },
      uSpan: { value: new THREE.Vector2(...layout.span) },
      uFill: { value: layout.fill },
      uStroke: { value: layout.stroke },
      uOpacity: { value: 1 },
      uSlop: { value: layout.slop },
      uEchoes: {
        value: layout.echoes.map((e) => new THREE.Vector3(...e)),
      },
      uWake: { value: new THREE.Vector3(...layout.wake) },
      uTaper: { value: new THREE.Vector4(...layout.taper) },
    },
    vertexShader: TITLE_VERT,
    fragmentShader: TITLE_FRAG,
    transparent: true,
    depthWrite: false,
    // seen from the axis side all the way, but which face that is depends on
    // the winding the sheet happened to be built in — and costs nothing to
    // not care about
    side: THREE.DoubleSide,
  });
}

/* ==========================================================================
   The fluid
   ========================================================================== */

const FLUID_VERT = /* glsl */ `
  ${FADE_VARYING}
  varying vec2 vUv;

  void main() {
    vUv = uv;
    ${FADE_VERTEX}
  }
`;

/**
 * The pool's dials.
 *
 * `zoom` is how close in each material sits to the door's pattern: 1 shows
 * one door-width of it (two units) across the disc, or up the screen on the
 * pane; 2 is twice as close, so its swirls are twice the size; 0.5 shows twice
 * as much, finer. The two are separate so the crossing can be matched by eye:
 * the disc is seen from further off than the pane, so the same zoom on both
 * reads as a jump in scale at the surface.
 */
export const POOL = {
  /** the surface ahead of you */
  poolZoom: 0.6,
  /** the pane that covers the frame once you are under */
  washZoom: 1,
};

/** how much bigger than the screen the wash is each way, so no edge shows */
export const WASH_OVERSCAN = 1.05;

/**
 * The wash's calm patch, behind the contact's copy — see ../scene/washCalm.
 * Inside the box the fluid is pulled part of the way to its own grey and part
 * of the way to a light, feathered out over `soft` either side of each edge.
 */
export const CALM = {
  /** how far in the patch goes at rest… */
  amount: 0.42,
  /** …and how much further while a field has focus */
  typing: 0.16,
  /** share of the way to grey, and to the light, at a calm of 1 */
  grey: 0.35,
  light: 0.42,
  /**
   * The light, linear. Under the door's peaks, which run past 1 for the bloom
   * to take: a patch that bloomed would haze the type laid on it.
   */
  level: 0.82,
  /** the feather either side of an edge, as a share of the screen's height */
  soft: 0.1,
  /** how fast the wash runs while a field has focus, as a share of its pace */
  typingPace: 0.18,
};

/**
 * The pool, in the hero door's material: the same pattern, palette and
 * intensity (`doorPattern` in app/components/fluidShader), so the tunnel ends
 * on the door the page opened with. Past 1 like the door, so the bloom takes
 * it the same way.
 *
 * The same shader runs on the pool's surface ahead of you and on the pane that
 * covers the frame once you are through it, on the same clock, so crossing
 * over does not change the material — only which of the two you are looking
 * at. How much of the pattern each shows is its `uZoom` — see {@link POOL}.
 * On the pane the width follows the screen's shape (`uAspect`).
 *
 * `STIR` is the door's pointer fluid: the disc samples a sim the pointer
 * paints (`iFluid`, see ../scene/PoolFluid) and pushes the pattern by its
 * velocity exactly as the door does, in the pattern's own units. Without the
 * define, or with no sim bound, the pattern is still — as the door is.
 *
 * Only the edges differ from the door's. The disc's rim (`uRim` 1) is
 * feathered into the walls round it, and it goes into the distance through the
 * tunnel's own fade (`FOG`), so it is there from as far off as the walls are
 * and dims with them. The pane hangs at a fixed distance past `fogNear`, so it
 * has none.
 */
const FLUID_FRAG = /* glsl */ `
  #ifdef FOG
  ${FADE_UNIFORMS}
  #endif
  ${FADE_VARYING}
  uniform float uTime;
  uniform float uFade;
  uniform float uAspect;
  uniform float uRim;
  uniform float uZoom;
  uniform vec4 uCalm;
  uniform float uCalmAmt;
  uniform float uCalmSoft;
  uniform float uDark;
  #ifdef STIR
  uniform sampler2D iFluid;
  uniform float uDistortionAmount;
  #endif
  varying vec2 vUv;
  ${doorPatternChunk}
  ${calmChunk}

  void main() {
    vec2 uv = (vUv - 0.5) * vec2(uAspect, 1.0);
    vec2 p = uv * 2.0 / uZoom;
    #ifdef STIR
    p += texture2D(iFluid, vUv).xy * (0.5 * uDistortionAmount);
    #endif
    vec3 col = uDark < 1.0 ? doorPattern(p, uTime) : vec3(0.0);

    // the calm patch (see CALM): uCalm is its box in vUv, x0 y0 x1 y1, and
    // the feather is the same on screen both ways
    if (uCalmAmt > 0.0) {
      vec2 s = vec2(uCalmSoft / uAspect, uCalmSoft);
      vec2 inside =
        smoothstep(uCalm.xy - s, uCalm.xy + s, vUv) *
        (1.0 - smoothstep(uCalm.zw - s, uCalm.zw + s, vUv));
      float calm = inside.x * inside.y * uCalmAmt;
      col = calmed(
        col,
        calm * ${glslFloat(CALM.grey)},
        vec2(calm * ${glslFloat(CALM.light)}, ${glslFloat(CALM.level)})
      );
    }

    // gone to black, its fluid in the contact's figure: see washWindowChunk
    col *= 1.0 - uDark;

    float a = uFade * mix(1.0, 1.0 - smoothstep(0.40, 0.50, length(uv)), uRim);
    #ifdef FOG
    ${FADE_FACTOR}
    a *= fade;
    #endif
    gl_FragColor = vec4(col, a);
  }
`;

/** The door's palette and dials, as {@link doorPatternChunk} takes them. */
export function doorPatternUniforms() {
  return {
    uSeed: { value: 0 },
    uColor1: { value: hexToLinearVec3(defaultParams.color1) },
    uColor2: { value: hexToLinearVec3(defaultParams.color2) },
    uColor3: { value: hexToLinearVec3(defaultParams.color3) },
    uColor4: { value: hexToLinearVec3(defaultParams.color4) },
    uColorIntensity: { value: defaultParams.colorIntensity },
    uSoftness: { value: defaultParams.softness },
  };
}

/**
 * The wash's picture at a point of the screen (0..1, y up), for something in
 * front of it to be drawn as a window onto it: the contact's figure, once it
 * has traded places with the wash (../../Contact/scene/swap). The same pattern
 * at the same scale, so what shows in him is what was behind him. Give
 * `uTime` the wash's own clock, `flight.fluidTime`.
 */
export const washWindowChunk = /* glsl */ `
  uniform float uTime;
  ${doorPatternChunk}

  vec3 washAt(vec2 at, float aspect) {
    vec2 uv = (at - 0.5) / ${glslFloat(WASH_OVERSCAN)} * vec2(aspect, 1.0);
    return doorPattern(uv * 2.0 / ${glslFloat(POOL.washZoom)}, uTime);
  }
`;

type FluidOptions = {
  /** 1 feathers the edge into a circle — the disc; 0 fills the quad */
  rim: number;
  /** see {@link POOL} */
  zoom: number;
  /** goes into the distance with the tunnel */
  fog?: boolean;
  /** takes the pointer's fluid in `iFluid` */
  stir?: boolean;
};

export function makeFluidMaterial({ rim, zoom, fog, stir }: FluidOptions) {
  const defines: Record<string, string> = {};
  if (fog) defines.FOG = "";
  if (stir) defines.STIR = "";

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFade: { value: 0 },
      uAspect: { value: 1 },
      uRim: { value: rim },
      uZoom: { value: zoom },
      uCalm: { value: new THREE.Vector4(0, 0, 0, 0) },
      uCalmAmt: { value: 0 },
      uCalmSoft: { value: CALM.soft },
      uDark: { value: 0 },
      iFluid: { value: null as THREE.Texture | null },
      uDistortionAmount: { value: defaultParams.distortionAmount },
      ...doorPatternUniforms(),
      uFogNear: { value: TUNNEL.fogNear * TUNNEL.scale },
      uFogFar: { value: TUNNEL.fogFar * TUNNEL.scale },
    },
    defines,
    vertexShader: FLUID_VERT,
    fragmentShader: FLUID_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
  });
}

/**
 * The disc's picture with nothing round it, for the walls to mirror: no rim
 * and no distance, on the disc's own uniform objects, so its clock and the
 * pointer's fluid are the ones it is drawn with this frame.
 *
 * The fade is pushed out of reach rather than left out. The program is the
 * disc's own that way, already linked with the tunnel (see <Warmup />), and
 * not one more to wait for the first time the pool comes in sight.
 */
export function makePoolImageMaterial(poolMat: THREE.ShaderMaterial) {
  const mat = makeFluidMaterial({ rim: 0, zoom: 1, fog: true, stir: true });
  mat.uniforms = {
    ...poolMat.uniforms,
    uRim: { value: 0 },
    uFogNear: { value: 1e6 },
    uFogFar: { value: 2e6 },
  };
  mat.depthTest = false;
  mat.depthWrite = false;
  return mat;
}

/* ==========================================================================
   The posters
   ========================================================================== */

const POSTER_VERT = /* glsl */ `
  ${FADE_VARYING}
  varying vec2 vUv;

  void main() {
    vUv = uv;
    ${FADE_VERTEX}
  }
`;

/**
 * A work's image, on its cells of the wall.
 *
 * Drawn inside the post chain with the rest of the tunnel — see ../scene/Posters
 * — so it writes linear colour and the composer grades and encodes it. It
 * carries the tunnel's own fade, so a poster goes into the distance with the
 * wall it hangs on, and over black that is a multiply.
 *
 * `uHover` is the whole of the pointed-at look: the picture goes from black
 * and white to its own colours, and the border comes up brighter than white
 * (`uGlow`) with a soft falloff inside it (`uGlowInner`, `uGlowWidth`). Being
 * over 1, it is past the bloom's threshold, and the bloom turns it into a
 * glow round the poster. `uColor` 1 has the picture in colour regardless — the
 * floor's posters below `lg`.
 *
 * `uCrop` is the image's cover fit, offset then scale, so a picture of any
 * shape fills the poster without being stretched. Until the image arrives the
 * poster is a dark tile (`uReady` 0), so the cells it takes are never empty.
 *
 * The border is measured in screen pixels off the poster's edge, through the
 * derivatives of its uv, so it is the same 2px however near or far the poster
 * is and however steeply it is seen. The same distance antialiases the edge:
 * the composer has no MSAA, and SMAA alone leaves a curved edge stepped.
 */
const POSTER_FRAG = /* glsl */ `
  ${FADE_UNIFORMS}
  ${FADE_VARYING}
  uniform sampler2D uMap;
  uniform vec4 uCrop;
  uniform float uReady;
  uniform float uHover;
  uniform float uColor;
  uniform float uOpacity;
  uniform float uBorder;
  uniform float uGlow;
  uniform float uGlowWidth;
  uniform float uGlowInner;
  varying vec2 vUv;

  void main() {
    ${FADE_FACTOR}

    vec3 img = texture2D(uMap, uCrop.xy + vUv * uCrop.zw).rgb;

    // black and white until pointed at, unless always in colour; Rec. 709
    // luma, which is right for linear sRGB primaries
    float grey = dot(img, vec3(0.2126, 0.7152, 0.0722));
    img = mix(vec3(grey), img, max(uHover, uColor));

    // the placeholder tile: 0.05 on the screen, which is 0.004 in linear
    vec3 col = mix(vec3(0.004), img, uReady);

    // distance to the nearest edge, in device pixels
    vec2 px = max(fwidth(vUv), vec2(1e-6));
    vec2 d = min(vUv, 1.0 - vUv) / px;
    float edge = min(d.x, d.y);

    // The border, past white: the bloom takes anything over its threshold
    // and spreads it, so this is what gives a pointed-at poster its glow,
    // outside the edge as well as in.
    float border = 1.0 - smoothstep(uBorder - 0.5, uBorder + 0.5, edge);
    col = mix(col, vec3(uGlow), border * uHover);

    // and a soft white falloff just inside it, so the glow reads as light
    // on the picture and not only round it
    float inner = exp(-max(edge - uBorder, 0.0) / uGlowWidth);
    col += vec3(uGlowInner * inner * (1.0 - border) * uHover);

    gl_FragColor = vec4(col * fade, clamp(edge, 0.0, 1.0) * uOpacity);
  }
`;

export function makePosterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFogNear: { value: TUNNEL.fogNear * TUNNEL.scale },
      uFogFar: { value: TUNNEL.fogFar * TUNNEL.scale },
      uMap: { value: null as THREE.Texture | null },
      uCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
      uReady: { value: 0 },
      uHover: { value: 0 },
      uColor: { value: 0 },
      uOpacity: { value: 1 },
      // 2 CSS px, the site's border; ../scene/Posters sets it per device pixel
      uBorder: { value: 2 },
      // the hover glow — see `GLOW` in ../scene/Posters, which sets these
      uGlow: { value: 1 },
      uGlowWidth: { value: 1 },
      uGlowInner: { value: 0 },
    },
    vertexShader: POSTER_VERT,
    fragmentShader: POSTER_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/* ==========================================================================
   A poster off the wall
   ========================================================================== */

/**
 * A work's poster as a sheet of paper: on the wall where it hung, peeled off
 * it, and flown to where it is shown while the work is open — see
 * ../scene/Paper, which works out everything per frame and hands it over here
 * as a frame in view space.
 *
 * Every vertex has two places. `position` is where it is on the wall (see
 * `paperGeometry` in ./geometry), so the sheet starts out as the poster
 * exactly, curved round the tube. The other is on the sheet laid flat in its
 * frame — `uO` its middle, `uX` `uY` its sides, `uN` the way it faces — bent
 * by `uBend` at the corner being pulled and `uDrag` at the one that trails,
 * and rippled by `uFlutter`. `uPeel` moves each vertex from the first to the
 * second, the pulled corner (`uGrab`, a direction on the sheet) first and the
 * far one last: the way a poster comes off a wall.
 */
const PAPER_VERT = /* glsl */ `
  ${FADE_UNIFORMS}
  uniform float uPeel;
  uniform vec3 uO;
  uniform vec3 uX;
  uniform vec3 uY;
  uniform vec3 uN;
  uniform vec2 uSize;
  uniform vec2 uGrab;
  uniform float uBend;
  uniform float uDrag;
  uniform float uFlutter;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vView;
  varying float vFade;

  void main() {
    vUv = uv;

    // on the sheet, in world units from its middle
    vec2 p = (uv - 0.5) * uSize;

    // how far towards the pulled corner: 1 there, -1 at the far one
    float reach = 0.5 * dot(abs(uGrab), uSize);
    float lead = dot(p, uGrab) / max(reach, 1e-4);
    float ahead = 0.5 + 0.5 * lead;

    // off the wall: the pulled corner over the first half of the peel, the
    // far corner over the second
    float off = clamp(uPeel * 2.0 - (1.0 - ahead), 0.0, 1.0);
    off = off * off * (3.0 - 2.0 * off);

    // the pulled corner curls up off the sheet, the trailing edge drags
    float bend = uBend * ahead * ahead - uDrag * (1.0 - ahead) * (1.0 - ahead);
    bend += uFlutter
      * sin(6.2832 * (0.55 * uv.x + 0.2 * uv.y) - uTime * 1.3)
      * (0.65 + 0.35 * sin(3.1416 * uv.y + uTime * 0.7));

    vec3 sheet = uO + uX * p.x + uY * p.y + uN * bend;

    vec4 wall = modelViewMatrix * vec4(position, 1.0);
    vec3 v = mix(wall.xyz, sheet, off);
    vView = v;

    // the tunnel's fade while it is on the wall, none once it is off
    float fog = 1.0 - smoothstep(uFogNear, uFogFar, -wall.z);
    vFade = mix(fog, 1.0, off);

    gl_Position = projectionMatrix * vec4(v, 1.0);
  }
`;

/**
 * The poster's picture, as ./POSTER_FRAG draws it, lit by the way the sheet
 * faces so its bends read as paper.
 *
 * The light is relative: `uShade` is how much a facet facing `uLight` more or
 * less squarely than the sheet does at rest (`uRest`) brightens or darkens,
 * so the picture is its own colours once it settles. The back of the sheet is
 * plain paper. `uColor` and `uFrame` carry the poster's colour and glowing
 * border over from the wall (see ../scene/Posters), so nothing changes in the
 * frame it is handed over in.
 */
const PAPER_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec4 uCrop;
  uniform float uReady;
  uniform float uColor;
  uniform float uFrame;
  uniform float uOpacity;
  uniform float uBorder;
  uniform float uGlow;
  uniform float uGlowWidth;
  uniform float uGlowInner;
  uniform vec3 uLight;
  uniform float uRest;
  uniform float uShade;

  varying vec2 vUv;
  varying vec3 vView;
  varying float vFade;

  void main() {
    vec3 img = texture2D(uMap, uCrop.xy + vUv * uCrop.zw).rgb;
    float grey = dot(img, vec3(0.2126, 0.7152, 0.0722));
    img = mix(vec3(grey), img, uColor);
    vec3 col = mix(vec3(0.004), img, uReady);

    // the way the facet faces the camera, from its derivatives: the same on
    // either side of the sheet
    vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
    float lit = 1.0 + uShade * (max(dot(n, uLight), 0.0) - uRest);

    if (!gl_FrontFacing) col = vec3(0.32);
    col *= max(lit, 0.0);

    vec2 px = max(fwidth(vUv), vec2(1e-6));
    vec2 d = min(vUv, 1.0 - vUv) / px;
    float edge = min(d.x, d.y);

    float border = 1.0 - smoothstep(uBorder - 0.5, uBorder + 0.5, edge);
    col = mix(col, vec3(uGlow), border * uFrame);
    float inner = exp(-max(edge - uBorder, 0.0) / uGlowWidth);
    col += vec3(uGlowInner * inner * (1.0 - border) * uFrame);

    gl_FragColor = vec4(col * vFade, clamp(edge, 0.0, 1.0) * uOpacity);
  }
`;

export function makePaperMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uFogNear: { value: TUNNEL.fogNear * TUNNEL.scale },
      uFogFar: { value: TUNNEL.fogFar * TUNNEL.scale },
      uPeel: { value: 0 },
      uO: { value: new THREE.Vector3() },
      uX: { value: new THREE.Vector3(1, 0, 0) },
      uY: { value: new THREE.Vector3(0, 1, 0) },
      uN: { value: new THREE.Vector3(0, 0, 1) },
      uSize: { value: new THREE.Vector2(1, 1) },
      uGrab: { value: new THREE.Vector2(1, 0) },
      uBend: { value: 0 },
      uDrag: { value: 0 },
      uFlutter: { value: 0 },
      uTime: { value: 0 },
      uMap: { value: null as THREE.Texture | null },
      uCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
      uReady: { value: 0 },
      uColor: { value: 1 },
      uFrame: { value: 0 },
      uOpacity: { value: 1 },
      uBorder: { value: 1 },
      uGlow: { value: 1 },
      uGlowWidth: { value: 1 },
      uGlowInner: { value: 0 },
      uLight: { value: new THREE.Vector3(0, 0, 1) },
      uRest: { value: 1 },
      uShade: { value: 0 },
    },
    vertexShader: PAPER_VERT,
    fragmentShader: PAPER_FRAG,
    transparent: true,
    // Drawn over the tunnel, not into it: off the wall it is in front of
    // everything, and on it, it is the poster the frame was showing — see
    // ../scene/Paper.
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
