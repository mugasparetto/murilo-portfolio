import * as THREE from "three";
import type { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

/**
 * The figure's shadow on the steps and the ground.
 *
 * The scene has no lights to cast one: what looks like light on the steps is
 * the door's picture, mirrored (see reflectionShader.ts). So the shadow is
 * drawn the same way, by the surfaces it falls on, out of two small pictures
 * of him taken once a frame:
 *
 * - his silhouette as the door sees him, which every surface in front of his
 *   feet reads back along the door's light: the shadow he throws;
 * - what is just above the tread, seen from underneath it: the dark where he
 *   touches it.
 *
 * <HumanDestruction /> takes them, with useFigureShadow (./figureShadow.ts).
 * Both are of whatever is standing there, so they breathe with him, and fly
 * apart with him on a click.
 *
 * Everything is worked out in the figure's own frame, where he is about 2.4
 * tall: his feet at the origin, y up, and the door on the +z side. The dials
 * below are lengths in that frame, "metres" for short.
 */
export const FIGURE_SHADOW = {
  /** how dark the thrown shadow is by his feet, 0 to 1 */
  strength: 0.9,
  /** what is left of that at the shadow's far end, as a share of it */
  farStrength: 0.2,
  /**
   * Where on the door its light comes from, as a share of its height from the
   * foot. The whole door shines, so there is no one answer: lower throws a
   * longer shadow.
   */
  lightHeight: 0.14,
  /**
   * How far a metre down a riser carries the shadow, against a metre along a
   * tread. A riser faces away from the door, so it has no shadow of its own to
   * show: this lays the tread's over the edge and down it.
   */
  drape: 1.6,
  /**
   * How much of his white rim casts a shadow too, as a share of its width. At 1
   * the shadow is as wide as he looks, at 0 only as wide as the body inside.
   */
  rim: 1,
  /** blur at his feet, in metres, and how much it gains per metre away */
  soft: 0.012,
  softGain: 0.016,

  /**
   * How dark the tread is right under him. Past 1, as the spread below thins it
   * out: it is what brings the middle back to black.
   */
  contactStrength: 1.7,
  /** how high above the tread still darkens it */
  contactReach: 0.3,
  /** how far that spreads across the step, and along it */
  contactSpread: [0.1, 0.26],

  /** how much of either the drawn lines take: at 1 they go fully dark too */
  lines: 0.85,

  /**
   * How far the stairs rise, in steps, before the ground has let go of the
   * shadow. It is there only while they stand on it: once they are off, his
   * shadow alone on the ground, without theirs, looks like a stray smudge.
   */
  groundLift: 0.5,
} as const;

/** how tall he stands */
const HEIGHT = 2.4;
/** what the silhouette covers: this much either side of him, and this high */
export const VIEW = { half: 1.6, bottom: -0.2, height: 3.2, texels: 256 };
/** what the view from under the tread covers, either side of him */
export const FOOT_VIEW = { half: 0.8, texels: 128 };

const glsl = (n: number) => n.toFixed(5);

/**
 * Shared *objects*: the steps, their outlines and the ground spread these into
 * their materials. No shade at all until there is a figure to write them.
 */
export const figureShadowUniforms = {
  uFigureShadow: { value: null as THREE.Texture | null },
  uFigureContact: { value: null as THREE.Texture | null },
  /** world space into the figure's frame */
  uFigureFrom: { value: new THREE.Matrix4() },
  /** where the door's light comes from, in the figure's frame */
  uFigureLight: { value: new THREE.Vector3(0, 10, 40) },
  /** the tread he stands on, as a height in his frame */
  uFigureFloor: { value: 0 },
  /** how much there is of the thrown shadow (x) and of the contact's (y) */
  uFigureShade: { value: new THREE.Vector2(0, 0) },
  /** how much of it the ground takes: written by <Steps />, read by the ground */
  uFigureGround: { value: 1 },
};

/**
 * `figureShade(worldPos)`: how much of the door's light the figure keeps from
 * a point, 0 to 1. `figureLines(shade)`: what that leaves of a drawn line.
 *
 * Every read names its mip level, so it can sit inside a branch.
 */
export const figureShadowChunk = /* glsl */ `
uniform sampler2D uFigureShadow;
uniform sampler2D uFigureContact;
uniform mat4 uFigureFrom;
uniform vec3 uFigureLight;
uniform float uFigureFloor;
uniform vec2 uFigureShade;

// five reads on the mip level their own spacing calls for: a soft blur, r wide
float figureBlur(sampler2D map, vec2 at, vec2 r, float texels) {
  float lod = log2(max(max(r.x, r.y) * texels, 1.0));
  vec2 o = r * 0.75;
  return textureLod(map, at, lod).r * 0.28
       + (textureLod(map, at + vec2( o.x,  o.y), lod).r
        + textureLod(map, at + vec2(-o.x,  o.y), lod).r
        + textureLod(map, at + vec2( o.x, -o.y), lod).r
        + textureLod(map, at + vec2(-o.x, -o.y), lod).r) * 0.18;
}

// 0 at the picture's edge, so nothing cut off by it is smeared on past it
float figureInside(vec2 at) {
  vec2 d = min(at, 1.0 - at);
  return smoothstep(0.0, 0.04, min(d.x, d.y));
}

float figureThrown(vec3 p, float drop) {
  // along the tread, then on down the riser: see FIGURE_SHADOW.drape
  float away = drop * ${glsl(FIGURE_SHADOW.drape)} - p.z;

  // back towards the light, to where that ray went past him
  float k = 1.0 / max(uFigureLight.z + away, 0.001);
  vec2 body = vec2(
    mix(uFigureLight.x, p.x, uFigureLight.z * k),
    uFigureLight.y * away * k
  );
  vec2 at = vec2(
    body.x * ${glsl(0.5 / VIEW.half)} + 0.5,
    (body.y - ${glsl(VIEW.bottom)}) * ${glsl(1 / VIEW.height)}
  );
  float inside = figureInside(at);
  if (inside <= 0.0) return 0.0;

  float r = ${glsl(FIGURE_SHADOW.soft)}
          + ${glsl(FIGURE_SHADOW.softGain)} * max(away, 0.0);
  float shade = figureBlur(
    uFigureShadow,
    at,
    vec2(r * ${glsl(0.5 / VIEW.half)}, r * ${glsl(1 / VIEW.height)}),
    ${glsl(VIEW.texels)}
  );

  // the door is wide, so the further from him the more of it gets round him
  float far = clamp(body.y * ${glsl(1 / HEIGHT)}, 0.0, 1.0);
  return shade * inside
       * mix(1.0, ${glsl(FIGURE_SHADOW.farStrength)}, far);
}

float figureTouch(vec3 p) {
  vec2 at = p.xz * ${glsl(0.5 / FOOT_VIEW.half)} + 0.5;
  float inside = figureInside(at)
               * (1.0 - smoothstep(0.03, 0.12, abs(p.y - uFigureFloor)));
  if (inside <= 0.0) return 0.0;

  return inside * figureBlur(
    uFigureContact,
    at,
    vec2(
      ${glsl((FIGURE_SHADOW.contactSpread[0] * 0.5) / FOOT_VIEW.half)},
      ${glsl((FIGURE_SHADOW.contactSpread[1] * 0.5) / FOOT_VIEW.half)}
    ),
    ${glsl(FOOT_VIEW.texels)}
  );
}

float figureShade(vec3 worldPos) {
  if (uFigureShade.x + uFigureShade.y <= 0.001) return 0.0;

  vec3 p = (uFigureFrom * vec4(worldPos, 1.0)).xyz;
  // behind him there is only light, and further out than this nothing of him
  if (p.z > 1.0 || abs(p.x) > ${glsl(VIEW.half * 1.5)}) return 0.0;

  float touch = figureTouch(p) * uFigureShade.y;
  float thrown = p.z > 0.3
    ? 0.0
    : figureThrown(p, max(uFigureFloor - p.y, 0.0)) * uFigureShade.x;

  return 1.0 - (1.0 - clamp(touch, 0.0, 1.0)) * (1.0 - clamp(thrown, 0.0, 1.0));
}

float figureLines(float shade) {
  return 1.0 - shade * ${glsl(FIGURE_SHADOW.lines)};
}
`;

/**
 * Puts the shadow on a fat line's material, before its first draw: three's own
 * shader, with the point's place in the world carried across to the fragment.
 */
export function shadeLines(material: LineMaterial) {
  Object.assign(material.uniforms, figureShadowUniforms);

  material.vertexShader = material.vertexShader
    .replace("void main() {", "varying vec3 vShadePos;\nvoid main() {")
    .replace(
      "gl_Position = clip;",
      `gl_Position = clip;
      vShadePos = (modelMatrix * vec4(
        position.y < 0.5 ? instanceStart : instanceEnd, 1.0
      )).xyz;`,
    );

  material.fragmentShader = material.fragmentShader
    .replace(
      "void main() {",
      `varying vec3 vShadePos;\n${figureShadowChunk}\nvoid main() {`,
    )
    .replace(
      "gl_FragColor = vec4( diffuseColor.rgb, alpha );",
      `alpha *= figureLines(figureShade(vShadePos));
      gl_FragColor = vec4( diffuseColor.rgb, alpha );`,
    );
}
