import * as THREE from "three";

/**
 * World-space silhouette of the About backdrop — the black plane that wipes up
 * over the hero as the page scrolls into that section.
 *
 * The hero's overlays (<NameOverlay />, <HeadlineOverlay />) are DOM sitting on
 * top of the canvas, so no amount of depth testing can put them behind it. They
 * clip themselves against this instead, the same way the name clips itself
 * against the door.
 *
 * <About />'s scene publishes it on mount and the hero reads it, which is why
 * the handle lives out here rather than in either slice. It's a singleton for
 * the same reason <ParallaxRig />'s cancel matrix is: there is only ever one
 * backdrop, and it never moves once it's built.
 *
 * The loop is closed implicitly and runs counter-clockwise on screen —
 * bottom-left, along the bottom, up the right edge, back along the curved top —
 * so a consumer can punch it straight out of a clockwise outer contour.
 */
let outline: readonly THREE.Vector3[] | null = null;

export function publishBackdrop(points: readonly THREE.Vector3[] | null) {
  outline = points;
}

export function backdropOutline() {
  return outline;
}

/**
 * The highest point of the silhouette, in world space — the leading edge, the
 * one that reaches a given overlay first as the plane rises.
 *
 * An overlay anchored to this travels exactly as that edge does, so whatever
 * gap it starts with it keeps, and the edge can never catch it. Written into
 * `out` so the frame loop never allocates; null before <About /> has mounted
 * and published, which is also when there's nothing to hide behind.
 */
export function backdropCrest(out: THREE.Vector3) {
  if (!outline || outline.length === 0) return null;

  let crest = outline[0];
  for (let i = 1; i < outline.length; i++) {
    if (outline[i].y > crest.y) crest = outline[i];
  }

  return out.copy(crest);
}

/**
 * The outline's plane and the axes that flatten it to 2D, derived once per
 * published outline. The backdrop is a flat mesh, so every point of the loop
 * lies in one plane.
 */
let flat: {
  source: readonly THREE.Vector3[];
  plane: THREE.Plane;
  /** the two world axes the polygon test keeps: the normal's weakest pair */
  u: "x" | "y" | "z";
  v: "x" | "y" | "z";
} | null = null;

function flatOutline() {
  if (!outline || outline.length < 3) return null;
  if (flat?.source === outline) return flat;

  // Newell's method: a robust normal for a planar loop, with no need to pick
  // three points that happen not to be collinear
  const n = new THREE.Vector3();
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  if (n.lengthSq() === 0) return null;
  n.normalize();

  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  const [u, v]: ["x" | "y" | "z", "x" | "y" | "z"] =
    az >= ax && az >= ay ? ["x", "y"] : ay >= ax ? ["x", "z"] : ["y", "z"];

  flat = {
    source: outline,
    plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, outline[0]),
    u,
    v,
  };
  return flat;
}

const hitScratch = new THREE.Vector3();

/**
 * Whether the backdrop stands between the eye and something `distance` along
 * `ray` — that is, whether a pointer hit that far out is actually covered.
 *
 * R3F raycasts only objects with handlers, and the backdrop has none, so a hit
 * on something behind it (the hero's solids, say) still arrives as if nothing
 * were in the way. A pick that should respect the plane asks this first.
 */
export function backdropHides(ray: THREE.Ray, distance: number) {
  const f = flatOutline();
  if (!f || !outline) return false;

  const hit = ray.intersectPlane(f.plane, hitScratch);
  if (!hit || ray.origin.distanceTo(hit) >= distance) return false;

  // even-odd point-in-polygon on the flattened loop
  const px = hit[f.u];
  const py = hit[f.v];
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const xi = outline[i][f.u];
    const yi = outline[i][f.v];
    const xj = outline[j][f.u];
    const yj = outline[j][f.v];
    if (
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** how far the cut-out's outer contour reaches past the clipped box, in px */
const BLEED = 200;

/**
 * Most points a clipped polygon can come out with, per input point. Each of the
 * rect's four sides can add at most one point per edge that re-enters, so at
 * most half again what went in: 1.5^4 ≈ 5.1.
 */
const CLIP_GROWTH = 6;

/**
 * Intersect the polygon in `src` (x/y interleaved, `n` numbers) with the rect
 * x0..x1 × y0..y1 (Sutherland–Hodgman, one side at a time) and return how many
 * numbers it wrote back into `src`. `tmp` is scratch as long as `src`.
 *
 * Winding is kept, so a loop punched out of a contour stays punched out.
 *
 * This is what keeps the mask a `clip-path` makes no bigger than the box. The
 * compositor rasterizes such a clip into a mask texture covering the path's
 * whole bounding box. A silhouette projected from a camera close to it runs
 * thousands of pixels off screen: at the About handover one was 8756×2610 CSS
 * px, two ~100 MB textures (the name's and the headline's). They took ~1 s to
 * allocate, and another ~180 ms of GPU work to re-raster each time the camera
 * moved the path. Only the part inside the contour can ever show, so the rest
 * goes.
 */
export function clipPolygonToRect(
  src: Float64Array,
  tmp: Float64Array,
  n: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  let a = src;
  let b = tmp;

  // side: 0 left (x >= x0), 1 right (x <= x1), 2 top (y >= y0), 3 bottom (y <= y1)
  for (let side = 0; side < 4 && n > 0; side++) {
    const axis = side < 2 ? 0 : 1;
    const edge = side === 0 ? x0 : side === 1 ? x1 : side === 2 ? y0 : y1;
    const keepAbove = side === 0 || side === 2;
    let m = 0;

    for (let i = 0; i < n; i += 2) {
      const j = i === 0 ? n - 2 : i - 2;
      const sx = a[j];
      const sy = a[j + 1];
      const ex = a[i];
      const ey = a[i + 1];
      const s = axis === 0 ? sx : sy;
      const e = axis === 0 ? ex : ey;
      const sIn = keepAbove ? s >= edge : s <= edge;
      const eIn = keepAbove ? e >= edge : e <= edge;

      if (sIn !== eIn) {
        // where the edge s→e crosses the side
        const t = (edge - s) / (e - s);
        if (axis === 0) {
          b[m++] = edge;
          b[m++] = sy + (ey - sy) * t;
        } else {
          b[m++] = sx + (ex - sx) * t;
          b[m++] = edge;
        }
      }
      if (eIn) {
        b[m++] = ex;
        b[m++] = ey;
      }
    }

    const swap = a;
    a = b;
    b = swap;
    n = m;
  }

  if (a !== src) src.set(a.subarray(0, n));
  return n;
}

/**
 * Per-element scratch for {@link clipToBackdrop}. Holds the projected outline,
 * the last set actually written, and the cheap comparands that let an unchanged
 * frame bail before it builds a string — all preallocated, so the frame loop
 * never allocates.
 *
 * One per clipped element: two elements sharing a state would each see the
 * other's numbers as "already written" and skip their own update.
 */
export type BackdropClip = {
  /** projected outline cut to the box plus its bleed, x/y interleaved, in whole pixels */
  poly: Int32Array;
  written: Int32Array;
  /** the projection before and while it is cut to the box */
  raw: Float64Array;
  rawTmp: Float64Array;
  scratch: THREE.Vector3;
  count: number;
  cut: boolean | null;
  boxH: number;
};

export function createBackdropClip(): BackdropClip {
  // room for 64 points. The outline is about 30, and one that doesn't fit
  // isn't truncated: it skips the clip and shows the whole overlay, so leave
  // plenty of headroom.
  return {
    poly: new Int32Array(128 * CLIP_GROWTH),
    written: new Int32Array(128 * CLIP_GROWTH),
    raw: new Float64Array(128 * CLIP_GROWTH),
    rawTmp: new Float64Array(128 * CLIP_GROWTH),
    scratch: new THREE.Vector3(),
    count: 0,
    cut: null,
    boxH: NaN,
  };
}

/**
 * Punch the backdrop's silhouette out of `el` via `clip-path`.
 *
 * The polygon is projected into the element's own box, which is assumed to span
 * the viewport's full width starting at `offsetY` from its top and to be `boxH`
 * tall — the shape both hero overlays have, whether they're pinned to the
 * viewport or translated with the camera.
 *
 * Whole pixels, so a slow camera move doesn't rewrite the path — and so repaint
 * the type — every single frame.
 */
export function clipToBackdrop(
  state: BackdropClip,
  el: HTMLElement,
  camera: THREE.Camera,
  width: number,
  height: number,
  offsetY: number,
  boxH: number,
) {
  const { poly, written, raw, rawTmp, scratch } = state;

  // The only thing here that can dirty the element, so it stays "none" until
  // the About plane has actually risen far enough to reach it — which for most
  // of the hero it hasn't.
  const outline = backdropOutline();
  let n = 0;
  let cut = false;

  if (outline && outline.length * 2 * CLIP_GROWTH <= raw.length) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let ahead = true;

    for (let i = 0; i < outline.length; i++) {
      scratch.copy(outline[i]).applyMatrix4(camera.matrixWorldInverse);

      // a point behind the eye projects to a mirrored, meaningless place. The
      // backdrop never gets there, but a mask built from one would swallow the
      // whole block, so bail rather than guess.
      if (scratch.z > -1) {
        ahead = false;
        break;
      }

      scratch.applyMatrix4(camera.projectionMatrix);

      const px = Math.round((scratch.x * 0.5 + 0.5) * width);
      const py = Math.round((1 - (scratch.y * 0.5 + 0.5)) * height) - offsetY;

      raw[n++] = px;
      raw[n++] = py;

      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }

    cut = ahead && maxX > 0 && minX < width && maxY > 0 && minY < boxH;

    // cut to the outer contour, so the path's bounds are the contour's: see
    // clipPolygonToRect
    if (cut) {
      n = clipPolygonToRect(
        raw,
        rawTmp,
        n,
        -BLEED,
        -BLEED,
        width + BLEED,
        boxH + BLEED,
      );
      for (let i = 0; i < n; i++) poly[i] = Math.round(raw[i]);
      // a concave loop can overlap the box's bounds and still miss the box
      if (n < 6) cut = false;
    }
  }

  if (!cut) n = 0;

  // integer compare before anything else: writing `clip-path` repaints the
  // element, so it has to be earned
  let moved = cut !== state.cut || n !== state.count || boxH !== state.boxH;

  if (cut && !moved) {
    for (let i = 0; i < n; i++) {
      if (poly[i] !== written[i]) {
        moved = true;
        break;
      }
    }
  }

  if (!moved) return;

  if (!cut) {
    el.style.clipPath = "none";
  } else {
    // outer contour clockwise, the outline counter-clockwise against it, so it
    // punches through under either fill rule — which spares `path()` an
    // `evenodd` argument, the part with the thinnest support
    let d = `M${-BLEED} ${-BLEED}H${width + BLEED}V${boxH + BLEED}H${-BLEED}Z`;

    for (let i = 0; i < n; i += 2) {
      d += `${i ? "L" : "M"}${poly[i]} ${poly[i + 1]}`;
    }

    el.style.clipPath = `path("${d}Z")`;
    for (let i = 0; i < n; i++) written[i] = poly[i];
  }

  state.cut = cut;
  state.count = n;
  state.boxH = boxH;
}
