import * as THREE from "three";

export function hexToLinearVec3(hex: string) {
  const c = new THREE.Color(hex);
  // Convert from sRGB (hex) to linear, because ShaderMaterial expects linear
  c.convertSRGBToLinear();
  return new THREE.Vector3(c.r, c.g, c.b);
}

export const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// The door's own vertex shader. The mesh gets squeezed to uOpen of its height
// as the page scrolls; pulling the UVs in by the same amount keeps the picture
// where it was, so the edges crop it like a mask instead of squashing it.
// uWide is the same across: how many door widths of picture the quad shows.
// Left behind the quad's own width, the picture is pulled out of shape with it
// (see Hero/scene/doorStretch.ts).
export const displayVertexShader = `
uniform float uOpen;
uniform float uWide;
varying vec2 vUv;
void main() {
  vUv = 0.5 + (uv - 0.5) * vec2(uWide, uOpen);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const fluidShader = `
uniform float iTime;
uniform vec2 iResolution;
uniform vec4 iMouse;
uniform int iFrame;
uniform sampler2D iPreviousFrame;
uniform float uBrushSize;
uniform float uBrushStrength;
uniform float uFluidDecay;
uniform float uTrailLength;
uniform float uStopDecay;
uniform float uSeed;
varying vec2 vUv;

vec2 ur, U;

float ln(vec2 p, vec2 a, vec2 b) {
  return length(p-a-(b-a)*clamp(dot(p-a,b-a)/dot(b-a,b-a),0.,1.));
}

vec4 t(vec2 v, int a, int b) {
  return texture2D(iPreviousFrame, fract((v+vec2(float(a),float(b)))/ur));
}

vec4 t(vec2 v) {
  return texture2D(iPreviousFrame, fract(v/ur));
}

float area(vec2 a, vec2 b, vec2 c) {
  float A = length(b-c), B = length(c-a), C = length(a-b), s = 0.5*(A+B+C);
  return sqrt(s*(s-A)*(s-B)*(s-C));
}

void main() {
  U = vUv * iResolution;
  ur = iResolution.xy;

  if (iFrame < 1) {
    float w = 0.5 + sin(0.2 * U.x + uSeed) * 0.5;
    float q = length(U-0.5*ur);
    gl_FragColor = vec4(0.1*exp(-0.001*q*q),0,0,w);
  } else {
    vec2 v = U,
      A = v + vec2( 1, 1),
      B = v + vec2( 1,-1),
      C = v + vec2(-1, 1),
      D = v + vec2(-1,-1);

    for (int i = 0; i < 8; i++) {
      v -= t(v).xy;
      A -= t(A).xy;
      B -= t(B).xy;
      C -= t(C).xy;
      D -= t(D).xy;
    }

    vec4 me = t(v);
    vec4 n = t(v, 0, 1),
      e = t(v, 1, 0),
      s = t(v, 0, -1),
      w = t(v, -1, 0);
    vec4 ne = .25*(n+e+s+w);
    me = mix(t(v), ne, vec4(0.15,0.15,0.95,0.));
    me.z = me.z - 0.01*((area(A,B,C)+area(B,C,D))-4.);

    vec4 pr = vec4(e.z,w.z,n.z,s.z);
    me.xy = me.xy + 100.*vec2(pr.x-pr.y, pr.z-pr.w)/ur;

    me.xy *= uFluidDecay;
    me.z *= uTrailLength;

    if (iMouse.z > 0.0) {
      vec2 mousePos = iMouse.xy;
      vec2 mousePrev = iMouse.zw;
      vec2 mouseVel = mousePos - mousePrev;
      float velMagnitude = length(mouseVel);
      float q = ln(U, mousePos, mousePrev);
      vec2 m = mousePos - mousePrev;
      float l = length(m);
      if (l > 0.0) m = min(l,10.0) * m / l;

      float brushSizeFactor = 1e-4 / uBrushSize;
      float strengthFactor = 0.03 * uBrushStrength;

      float falloff = exp(-brushSizeFactor*q*q*q);
      falloff = pow(falloff, 0.5);

      me.xyw += strengthFactor * falloff * vec3(m, 10.);

      if (velMagnitude < 2.0) {
        float distToCursor = length(U - mousePos);
        float influence = exp(-distToCursor * 0.01);
        float cursorDecay = mix(1.0, uStopDecay, influence);
        me.xy *= cursorDecay;
        me.z *= cursorDecay;
      }
    }

    gl_FragColor = clamp(me, -0.4, 0.4);
  }
}
`;

/**
 * The door's picture, as a function of where on it you are (`uv`, about -1..1
 * across its width) and of its clock. Shared, so anything else that is meant
 * to be "the door's material" — the Works pool surface — draws exactly this.
 */
export const doorPatternChunk = `
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec3 uColor4;
uniform float uColorIntensity;
uniform float uSoftness;
uniform float uSeed;

vec3 doorPattern(vec2 uv, float time) {
  float d = -time * 0.5 + uSeed * 3.7;
  float a = uSeed * 1.3;
  for (float i = 0.0; i < 8.0; ++i) {
    a += cos(i - d - a * uv.x);
    d += sin(uv.y * i + a);
  }
  d += time * 0.5;

  float mixer1 = cos(uv.x * d) * 0.5 + 0.5;
  float mixer2 = cos(uv.y * a) * 0.5 + 0.5;
  float mixer3 = sin(d + a) * 0.5 + 0.5;

  float smoothAmount = clamp(uSoftness * 0.1, 0.0, 0.9);
  mixer1 = mix(mixer1, 0.5, smoothAmount);
  mixer2 = mix(mixer2, 0.5, smoothAmount);
  mixer3 = mix(mixer3, 0.5, smoothAmount);

  vec3 col = mix(uColor1, uColor2, mixer1);
  col = mix(col, uColor3, mixer2);
  col = mix(col, uColor4, mixer3 * 0.4);

  return col * uColorIntensity;
}
`;

/**
 * The calm behind copy laid on the door's fluid: part of the way to its own
 * grey, and part of the way to a light. Shared by the Works wash (its CALM) and
 * the door, which each bring their own amounts.
 */
export const calmChunk = `
vec3 calmed(vec3 col, float grey, vec2 light) {
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), grey);
  return mix(col, vec3(light.y), light.x);
}
`;

/**
 * What the open door does on top of its pattern (see Hero/scene/doorStretch.ts).
 * All of it is off at `uCalm` and `uRipple.y` 0, which is the door at rest,
 * and whatever else runs this shader without setting them.
 *
 * `uDrain` is the page's loader (see app/loading/intro): how empty the door is,
 * 1 empty and 0 full, which is also the door at rest. Above the fluid's surface
 * it is black, the same as the night behind it, rather than see-through or
 * discarded: the door keeps its depth and its place in the draw, and the baked
 * reflection, which runs this too, empties with it.
 *
 * `uFoot` is the loader's too: how much of the door's height, from its foot, is
 * see-through, for the top step behind that to show. 0 is none.
 */
export const displayShader = `
uniform float iTime;
uniform vec2 iResolution;
uniform sampler2D iFluid;
uniform float uDistortionAmount;
uniform float uOpen;
uniform float uWide;
// the quad's width over its height, as it is now
uniform float uAspect;
// how far in the calm is, 0..1; its way to grey, to the light, the light's
// level, and how far in from the edges it is whole, in door heights
uniform float uCalm;
uniform vec4 uCalmLook;
// a ring going out from the middle: how far out, in door heights, how hard
uniform vec2 uRipple;
// the loader: how empty the door is, how much its surface moves
uniform float uDrain;
uniform float uSlosh;
uniform float uFoot;
varying vec2 vUv;
${doorPatternChunk}
${calmChunk}

void main() {
  vec2 fragCoord = vUv * iResolution;

  vec4 fluid = texture2D(iFluid, vUv);
  vec2 fluidVel = fluid.xy;

  float mr = min(iResolution.x, iResolution.y);
  vec2 uv = (fragCoord * 2.0 - iResolution.xy) / mr;

  uv += fluidVel * (0.5 * uDistortionAmount);

  // where on the quad this is, from its middle, in door heights
  vec2 q = (vUv - 0.5) / max(vec2(uWide, uOpen), 0.001) * vec2(uAspect, 1.0);

  if (uRipple.y > 0.0) {
    float d = length(q);
    float w = (d - uRipple.x) * 5.0;
    uv += (q / max(d, 0.001)) * (sin(w * 2.5) * exp(-w * w) * uRipple.y);
  }

  vec3 col = doorPattern(uv, iTime);

  if (uCalm > 0.0) {
    vec2 edge = 0.5 * vec2(uAspect, 1.0) - abs(q);
    vec2 inside = smoothstep(0.0, uCalmLook.w, edge);
    float calm = uCalm * inside.x * inside.y;
    col = calmed(col, calm * uCalmLook.x, vec2(calm * uCalmLook.y, uCalmLook.z));
  }

  if (uDrain > 0.0) {
    float level = 1.0 - uDrain;
    // the surface: flat and unlit at either end, so it leaves the foot and
    // meets the top without a jump
    float free = smoothstep(0.0, 0.06, level) * (1.0 - smoothstep(0.94, 1.0, level));
    float swell = sin(vUv.x * 7.0 + iTime * 2.6) * 0.010
                + sin(vUv.x * 13.0 - iTime * 3.7) * 0.006;
    float under = level + swell * uSlosh * free - vUv.y;
    col += exp(-max(under, 0.0) * 70.0) * 0.9 * free;
    col *= smoothstep(-0.5, 0.5, under / max(fwidth(under), 1e-5));
  }

  float alpha = 1.0;
  if (uFoot > 0.0) {
    alpha = smoothstep(-0.5, 0.5, (vUv.y - uFoot) / max(fwidth(vUv.y), 1e-5));
  }

  gl_FragColor = vec4(col, alpha);
}
`;
