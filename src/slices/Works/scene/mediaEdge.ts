"use client";

import * as THREE from "three";

/**
 * An open work's pictures, drawn again in WebGL so the foot of the screen can
 * pull at them: whatever of them comes within {@link EDGE}'s band of it is smeared
 * down into it, flared out sideways as it goes, and split into its colours at
 * the fringes — so a picture peeking in pours into the bottom edge. The other
 * edges leave them be.
 *
 * ── How ──────────────────────────────────────────────────────────────────
 *
 * Two passes. The pictures are drawn flat, where their markup is, into a
 * target the size of the screen; then the screen is drawn from that target,
 * every pixel in the band looking for its colour higher up and nearer the
 * middle — so the
 * pull is in screen space, and the same for every picture, as they scroll
 * through it.
 *
 * ── Why a canvas of its own ──────────────────────────────────────────────
 *
 * The tunnel's canvas is under the scrim (`.detail-scrim`), which is dark
 * over the panel's part of the screen (its right half from lg, its lower part
 * below), and the pictures run under it. So they are drawn in a canvas of
 * their own in the panel's layer, over the scrim, where their markup is. The markup stays where it was,
 * unseen, and says where each one is, how big, and what it is called. A
 * picture is only swapped for its drawing once its texture is in, so it is
 * never missing; anything that can't be drawn (another host's file, no
 * WebGL, reduced motion) stays the markup, as it is.
 *
 * Moved from ./detailScroll, in ./Paper's frame, so it is drawn at the scroll
 * the panel is painted at.
 */

type EdgeDials = {
  /**
   * how far up from the bottom edge it pulls, as a part of the screen's
   * height — less than the reference's, so the first picture's peek
   * (`--peek`), which is all in the band, isn't all pulled off the screen
   */
  band: number;
  /**
   * How hard: how far the colour at the very edge comes from, as a part of
   * the band. It grows as the cube of the depth, so it is gentle at first and
   * a smear at the very edge; over a third, the band folds back on itself.
   */
  pull: number;
  /** how much wider it spreads at the very edge */
  flare: number;
  /** the colours' split, as a part of how far each pixel is moved */
  split: number;
};

/** the dials from md (tablets and up) */
const EDGE: EdgeDials = { band: 0.1, pull: 0.1, flare: 0.2, split: 0.12 };

/** the dials on a phone (below md, 48rem) */
const EDGE_PHONE: EdgeDials = { band: 0.4, pull: 0.2, flare: 0.5, split: 0.12 };

/** what ./detailScroll knows of each picture */
export type EdgeMedia = {
  el: HTMLElement;
  /** where it sits in the panel, unmoved, px */
  top: number;
  left: number;
  w: number;
  h: number;
  /** drawn this frame, so its markup is hidden */
  gl: boolean;
};

/** a picture, flat, where its markup is — premultiplied, into the target */
const MEDIA_VERT = /* glsl */ `
  uniform vec4 uRect;
  uniform vec2 uView;
  varying vec2 vUv;

  void main() {
    // from the top, as the markup is laid out
    vUv = vec2(uv.x, 1.0 - uv.y);
    vec2 p = uRect.xy + vUv * uRect.zw;
    gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
  }
`;

const MEDIA_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uAlpha;
  varying vec2 vUv;

  void main() {
    vec4 c = texture2D(uMap, vUv);
    float a = c.a * uAlpha;
    gl_FragColor = vec4(c.rgb * a, a);
  }
`;

/** the screen, from the target, pulled at its foot */
const EDGE_VERT = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const EDGE_FRAG = /* glsl */ `
  uniform sampler2D uScene;
  uniform vec2 uView;
  uniform float uBand;
  uniform float uPull;
  uniform float uFlare;
  uniform float uSplit;
  varying vec2 vUv;

  vec4 at(vec2 p) {
    return texture2D(uScene, vec2(p.x / uView.x, 1.0 - p.y / uView.y));
  }

  void main() {
    // in the layer's pixels, from the top left
    vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uView;
    vec2 c = uView * 0.5;
    float B = uBand * uView.y;

    // how deep into the band, 0 at its top to 1 at the screen's foot
    float s = clamp(1.0 - (uView.y - p.y) / B, 0.0, 1.0);

    // Pulled: sampled further up, so it smears down into the edge…
    vec2 q = p - vec2(0.0, uPull * B * s * s * s);
    // …and flared: sampled nearer the middle across, so it spreads out.
    q.x = c.x + (q.x - c.x) / (1.0 + uFlare * s * s);

    // the colours each pulled a little more or less, so its fringes split
    vec2 d = q - p;
    vec4 r = at(p + d * (1.0 + uSplit));
    vec4 g = at(q);
    vec4 b = at(p + d * (1.0 - uSplit));

    gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
  }
`;

type Entry = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  tex: THREE.Texture;
};

const gl = {
  canvas: null as HTMLCanvasElement | null,
  renderer: null as THREE.WebGLRenderer | null,
  /** it could not be had — the markup it is, for good */
  failed: false,
  /** the pictures, flat */
  scene: new THREE.Scene(),
  /** the screen, pulled */
  screen: new THREE.Scene(),
  camera: new THREE.Camera(),
  geometry: null as THREE.PlaneGeometry | null,
  target: null as THREE.WebGLRenderTarget | null,
  edge: null as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null,
  entries: new Map<HTMLElement, Entry>(),
  /** each picture decoded, or null while it is being */
  bitmaps: new Map<HTMLElement, ImageBitmap | null>(),
  /** anything was drawn last frame, so there is something to clear */
  drawn: false,
  /** the size it was last drawn at, CSS px, and its pixel ratio */
  w: 0,
  h: 0,
  dpr: 0,
  /** where each picture's entrance is read (`.detail-item`) */
  styles: new WeakMap<HTMLElement, CSSStyleDeclaration>(),
};

let reduce: MediaQueryList | null = null;
let phone: MediaQueryList | null = null;

/** the panel layer's canvas, from ./WorksDetail */
export function setEdgeCanvas(canvas: HTMLCanvasElement | null) {
  if (canvas === gl.canvas) return;
  for (const el of new Set([...gl.entries.keys(), ...gl.bitmaps.keys()])) {
    releaseEdge(el);
  }
  if (gl.edge) {
    gl.screen.remove(gl.edge);
    gl.edge.geometry.dispose();
    gl.edge.material.dispose();
    gl.edge = null;
  }
  gl.target?.dispose();
  gl.target = null;
  gl.geometry?.dispose();
  gl.geometry = null;
  gl.renderer?.dispose();
  gl.renderer = null;
  gl.canvas = canvas;
  gl.drawn = false;
  gl.w = gl.h = gl.dpr = 0;
}

/** a picture's drawing let go of, as its markup goes */
export function releaseEdge(el: HTMLElement) {
  gl.bitmaps.get(el)?.close();
  gl.bitmaps.delete(el);
  const entry = gl.entries.get(el);
  if (!entry) return;
  gl.scene.remove(entry.mesh);
  entry.mesh.material.dispose();
  entry.tex.dispose();
  gl.entries.delete(el);
}

/** the renderer and both passes, made the first time they are wanted */
function renderer() {
  if (gl.renderer || gl.failed || !gl.canvas) return gl.renderer;
  try {
    gl.renderer = new THREE.WebGLRenderer({
      canvas: gl.canvas,
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      depth: false,
      powerPreference: "high-performance",
    });
    gl.renderer.setClearColor(0x000000, 0);
    gl.renderer.autoClear = true;
    gl.geometry = new THREE.PlaneGeometry(1, 1);

    gl.target = new THREE.WebGLRenderTarget(1, 1, {
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });

    // one triangle over the whole screen
    const tri = new THREE.BufferGeometry();
    tri.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    tri.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2),
    );
    gl.edge = new THREE.Mesh(
      tri,
      new THREE.ShaderMaterial({
        vertexShader: EDGE_VERT,
        fragmentShader: EDGE_FRAG,
        blending: THREE.NoBlending,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uScene: { value: gl.target.texture },
          uView: { value: new THREE.Vector2() },
          uBand: { value: EDGE.band },
          uPull: { value: EDGE.pull },
          uFlare: { value: EDGE.flare },
          uSplit: { value: EDGE.split },
        },
      }),
    );
    gl.edge.frustumCulled = false;
    gl.screen.add(gl.edge);
  } catch {
    gl.failed = true;
    gl.renderer = null;
  }
  return gl.renderer;
}

/** whether a picture can be drawn yet: in, and from a host that lets it be */
function ready(el: HTMLElement) {
  if (el.getAttribute("crossorigin") == null) return false;
  if (el instanceof HTMLImageElement) return el.complete && el.naturalWidth > 0;
  if (el instanceof HTMLVideoElement) return el.readyState >= 2;
  return false;
}

/**
 * Its texture, as the markup shows it — the same bytes, no colour change, its
 * first row its top (`flipY` off, as an ImageBitmap has to be anyway).
 *
 * A picture is decoded to an ImageBitmap first, off the main thread: handed
 * the `<img>` itself, three sizes its storage partly from the laid-out size
 * and partly from the file's, and the upload overflows it and is left black.
 */
function entryFor(el: HTMLElement): Entry | null {
  const had = gl.entries.get(el);
  if (had) return had;
  if (!ready(el) || !gl.geometry) return null;

  let tex: THREE.Texture;
  if (el instanceof HTMLVideoElement) {
    tex = new THREE.VideoTexture(el);
  } else {
    const bitmap = gl.bitmaps.get(el);
    if (bitmap === undefined) {
      gl.bitmaps.set(el, null);
      createImageBitmap(el as HTMLImageElement).then(
        (b) => {
          if (gl.bitmaps.get(el) === null) gl.bitmaps.set(el, b);
          else b.close();
        },
        () => {},
      );
    }
    if (!bitmap) return null;

    tex = new THREE.Texture(bitmap);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;

  const material = new THREE.ShaderMaterial({
    vertexShader: MEDIA_VERT,
    fragmentShader: MEDIA_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uMap: { value: tex },
      uRect: { value: new THREE.Vector4() },
      uView: { value: new THREE.Vector2() },
      uAlpha: { value: 1 },
    },
  });
  const mesh = new THREE.Mesh(gl.geometry, material);
  mesh.frustumCulled = false;
  gl.scene.add(mesh);

  const entry = { mesh, tex };
  gl.entries.set(el, entry);
  return entry;
}

/** the entrance its markup is at (`.detail-item`): how seen, and how far down */
function entrance(el: HTMLElement) {
  const wrap = el.parentElement;
  if (!wrap) return { alpha: 1, dy: 0 };
  let cs = gl.styles.get(wrap);
  if (!cs) {
    cs = getComputedStyle(wrap);
    gl.styles.set(wrap, cs);
  }
  const t = cs.translate;
  const dy = t && t !== "none" ? parseFloat(t.split(" ")[1] ?? "0") || 0 : 0;
  return { alpha: parseFloat(cs.opacity) || 0, dy };
}

/**
 * A panel's `medias` drawn, at its scroll `y`, and each marked `gl` if it
 * was — or the canvas cleared, with no panel out.
 */
export function drawEdge(medias: EdgeMedia[] | null, y: number) {
  reduce ??= matchMedia("(prefers-reduced-motion: reduce)");
  phone ??= matchMedia("(max-width: 47.99rem)");
  const on = !reduce.matches && !!medias?.length;

  if (medias) for (const m of medias) m.gl = false;
  const r3 = on ? renderer() : gl.renderer;
  const canvas = gl.canvas;
  if (!r3 || !canvas || !gl.target || !gl.edge) return;

  if (!on || !medias) {
    if (gl.drawn) {
      r3.clear();
      gl.drawn = false;
      canvas.style.visibility = "hidden";
    }
    return;
  }

  // its size, as the layer's
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (W !== gl.w || H !== gl.h || dpr !== gl.dpr) {
    r3.setPixelRatio(dpr);
    r3.setSize(W, H, false);
    gl.target.setSize(Math.round(W * dpr), Math.round(H * dpr));
    gl.edge.material.uniforms.uView.value.set(W, H);
    gl.w = W;
    gl.h = H;
    gl.dpr = dpr;
  }

  // a phone's dials or the rest's, read each frame so a turn of the screen
  // past md picks the other set
  const dials = phone.matches ? EDGE_PHONE : EDGE;
  const eu = gl.edge.material.uniforms;
  eu.uBand.value = dials.band;
  eu.uPull.value = dials.pull;
  eu.uFlare.value = dials.flare;
  eu.uSplit.value = dials.split;

  for (const entry of gl.entries.values()) entry.mesh.visible = false;

  let any = false;
  for (const m of medias) {
    const entry = entryFor(m.el);
    if (!entry) continue;
    m.gl = true;

    const { alpha, dy } = entrance(m.el);
    const t = m.top + dy - y;
    // off the screen, or not in yet
    if (alpha <= 0 || t > H || t + m.h < 0) continue;

    const u = entry.mesh.material.uniforms;
    (u.uRect.value as THREE.Vector4).set(m.left, t, m.w, m.h);
    (u.uView.value as THREE.Vector2).set(W, H);
    u.uAlpha.value = alpha;

    entry.mesh.visible = true;
    any = true;
  }

  // hidden while it holds nothing, so it isn't composited over the tunnel
  if (any) {
    r3.setRenderTarget(gl.target);
    r3.render(gl.scene, gl.camera);
    r3.setRenderTarget(null);
    r3.render(gl.screen, gl.camera);
  } else if (gl.drawn) {
    r3.clear();
  }
  if (any !== gl.drawn) canvas.style.visibility = any ? "visible" : "hidden";
  gl.drawn = any;
}
