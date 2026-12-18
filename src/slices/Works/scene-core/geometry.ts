import * as THREE from "three";

import {
  frameAt,
  makeFrame,
  surfaceNormal,
  surfacePoint,
  type CompiledCard,
  type CompiledPath,
} from "./path";
import { TUNNEL } from "./presets";

/**
 * The wall, built once.
 *
 * Marching along the spine with the rings spaced by the local cell size is what
 * keeps the squares square: the tube flares and narrows over the flight, and a
 * fixed ring spacing would stretch the cells wherever it did. Cell size is
 * `2*PI*tube / radial`, so a ring is exactly one cell further on than the last
 * whatever the radius is doing.
 *
 * ── Why the index buffer is ordered along the path ────────────────────────
 *
 * The obvious way to index a grid is one loop per direction: every longitudinal
 * line end to end, then every ring. That draws in two passes and both of them
 * touch the whole tunnel, which for a flight this long is thirty thousand world
 * units of geometry vertex-shaded on every frame to show the two thousand in
 * front of the camera.
 *
 * Ordering by *sample* instead — for each ring: its own forward segments, then
 * its own ring segments — makes every index for a given position along the
 * spine contiguous, so the visible stretch is one `setDrawRange`. `rowStartLine`
 * below is the offset table that makes it addressable, and ../scene/Scene sets
 * the range from the camera's distance each frame. The same trick, and a table
 * of its own, for the shell's triangles.
 */

export type TunnelGeometry = {
  grid: THREE.BufferGeometry;
  shell: THREE.BufferGeometry;
  /** distance along the spine of every sample, ascending */
  sList: Float64Array;
  /** index into the line index buffer where each sample's segments begin */
  rowStartLine: Uint32Array;
  /** the same for the shell's triangles */
  rowStartTri: Uint32Array;
  /** one per card on the path, in the same order */
  patches: PosterPatch[];
};

/** one poster: the cells it takes, with its image's uv on them, and where it is */
export type PosterPatch = {
  geometry: THREE.BufferGeometry;
  /** distance along the spine of its middle, and of its near and far edges */
  s: number;
  from: number;
  to: number;
  tube: number;
  /** the middle of its face, and the way it faces: in towards the axis */
  centre: THREE.Vector3;
  inward: THREE.Vector3;
  /**
   * its image's width over its height, as hung and with its stretch along the
   * tunnel taken out — the shape the cover fit crops the picture to
   */
  aspect: number;
  /** the work it shows, and which of that work's pictures */
  work: number;
  image: number;
  /** the screens it is drawn on, null for all — see `TunnelCard` in ./path */
  screens: CompiledCard["screens"];
  /**
   * What taking it off the wall needs — see `paperGeometry` below and
   * ../scene/Paper. The image's +x and +y as world directions at its middle;
   * with `inward` they are a right-handed frame.
   */
  right: THREE.Vector3;
  up: THREE.Vector3;
  /**
   * The picture as a flat sheet, in world units: its width along `right` and
   * its height along `up`. Their ratio is `aspect`, so the cover crop fits it
   * as it fits the wall.
   */
  width: number;
  height: number;
  /** how the image's x and y run over the rows (along) and columns (round) */
  map: { x: AxisMap; y: AxisMap };
  /** each row's share of the way along, 0 to 1, and how many columns round */
  rows: Float32Array;
  columns: number;
};

/** an image axis on a patch: along the tunnel or round it, and which way */
type AxisMap = { along: boolean; flip: boolean };

/**
 * Above this the build is refused rather than attempted. A path long enough or
 * a column count high enough to reach it would spend seconds in the main thread
 * and hundreds of megabytes; better to draw nothing and say why.
 */
const MAX_VERTICES = 500_000;

export function buildTunnel(
  path: CompiledPath,
  radial: number,
): TunnelGeometry | null {
  const fr = makeFrame();
  const v = new THREE.Vector3();

  /* ---- where the rings go ------------------------------------------- */

  const sValues: number[] = [];
  const isRing: boolean[] = [];
  const ringAt: number[] = [];

  let s = 0;
  let guard = 0;

  while (s < path.total && guard++ < 30_000) {
    frameAt(path, s, fr);
    const cell = (2 * Math.PI * fr.tube) / radial;

    ringAt.push(sValues.length);
    sValues.push(s);
    isRing.push(true);

    for (let k = 1; k < TUNNEL.subdiv; k++) {
      sValues.push(s + (cell * k) / TUNNEL.subdiv);
      isRing.push(false);
    }

    s += cell;
  }

  ringAt.push(sValues.length);
  sValues.push(path.total);
  isRing.push(true);

  const uCount = radial + 1;
  const sCount = sValues.length;

  if (sCount * uCount > MAX_VERTICES) {
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        `[works tunnel] ${sCount * uCount} vertices is past the ${MAX_VERTICES} ceiling — shorten the path or drop the column count`,
      );
    }
    return null;
  }

  /* ---- the surface --------------------------------------------------- */

  const pos = new Float32Array(sCount * uCount * 3);
  const col = new Float32Array(sCount * uCount * 3);
  // the wall's outward normal, for the grid's hover spotlight only: it meets
  // the cursor's ray with the tangent plane at each line
  const nrm = new Float32Array(sCount * uCount * 3);
  const n = new THREE.Vector3();

  const base = new THREE.Color(TUNNEL.colorBase);
  const hot = new THREE.Color(TUNNEL.colorHot);
  const c = new THREE.Color();

  for (let i = 0; i < sCount; i++) {
    frameAt(path, Math.min(sValues[i], path.total), fr);

    // Brightest through the throat, where the wall is actually curling, and
    // at {@link TUNNEL.level} where it is flat — which is the level the About
    // section's grid hands over at. The two multipliers are what the wall gains
    // on top of that: a third again once it has closed into a tube, and a good
    // deal more than that while it is closing.
    const glow = Math.sin(Math.PI * Math.min(1, Math.max(0, fr.wrap)));
    c.copy(base)
      .lerp(hot, glow * 0.85)
      .multiplyScalar(TUNNEL.level * (1 + 0.36 * fr.wrap + 0.64 * glow));

    for (let j = 0; j < uCount; j++) {
      surfacePoint(-0.5 + j / radial, fr, v);
      surfaceNormal(-0.5 + j / radial, fr, n);

      const k = (i * uCount + j) * 3;
      pos[k] = v.x;
      pos[k + 1] = v.y;
      pos[k + 2] = v.z;
      nrm[k] = n.x;
      nrm[k + 1] = n.y;
      nrm[k + 2] = n.z;
      col[k] = c.r;
      col[k + 1] = c.g;
      col[k + 2] = c.b;
    }
  }

  /* ---- indices, ordered along the path -------------------------------- */

  const lineIdx: number[] = [];
  const rowStartLine = new Uint32Array(sCount + 1);

  for (let i = 0; i < sCount; i++) {
    rowStartLine[i] = lineIdx.length;

    if (i < sCount - 1) {
      for (let j = 0; j < uCount; j++) {
        lineIdx.push(i * uCount + j, (i + 1) * uCount + j);
      }
    }

    if (isRing[i]) {
      for (let j = 0; j < radial; j++) {
        lineIdx.push(i * uCount + j, i * uCount + j + 1);
      }
    }
  }

  rowStartLine[sCount] = lineIdx.length;

  const triIdx: number[] = [];
  const rowStartTri = new Uint32Array(sCount + 1);

  for (let i = 0; i < sCount; i++) {
    rowStartTri[i] = triIdx.length;

    if (i < sCount - 1) {
      for (let j = 0; j < radial; j++) {
        const a = i * uCount + j;
        const b = a + 1;
        const d = a + uCount;
        const e = d + 1;
        triIdx.push(a, d, b, b, d, e);
      }
    }
  }

  rowStartTri[sCount] = triIdx.length;

  /* ---- the two geometries, sharing one set of vertices ---------------- */

  const posAttr = new THREE.Float32BufferAttribute(pos, 3);

  const grid = new THREE.BufferGeometry();
  grid.setAttribute("position", posAttr);
  grid.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  grid.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  grid.setIndex(lineIdx);

  const shell = new THREE.BufferGeometry();
  shell.setAttribute("position", posAttr);
  shell.setIndex(triIdx);

  // Neither carries a bounding sphere, and neither should. Both meshes are
  // mounted with `frustumCulled={false}`: one object spanning the whole flight
  // has a bounding sphere the size of the world, on screen at every scroll
  // position there is, so the draw range is the culling. Three only computes a
  // sphere when something asks, and with culling off and no raycasting on
  // either of them, nothing does.

  const patches = buildPatches(path, radial, sValues, isRing, ringAt);

  return {
    grid,
    shell,
    sList: Float64Array.from(sValues),
    rowStartLine,
    rowStartTri,
    patches,
  };
}

/* ==========================================================================
   The posters
   ========================================================================== */

/**
 * How far in off the wall a poster is laid, as a share of the tube's radius:
 * enough to stay clear of the shell's depth (see ../scene/Posters), too little
 * to see.
 */
const POSTER_LIFT = 0.003;

function buildPatches(
  path: CompiledPath,
  radial: number,
  sValues: number[],
  isRing: boolean[],
  ringAt: number[],
): PosterPatch[] {
  const fr = makeFrame();

  return path.cards.map((cd) => {
    // snap to real grid lines: the nearest ring, the nearest column. A poster
    // that did not would read as a decal laid over the wall rather than as
    // the cells of it it takes.
    let r0 = 0;
    for (let r = 0; r < ringAt.length; r++) {
      if (sValues[ringAt[r]] <= cd.s) r0 = r;
    }
    r0 = Math.max(
      0,
      Math.min(ringAt.length - 1 - cd.h, r0 - Math.floor(cd.h / 2)),
    );

    const a = ringAt[r0];
    const b = ringAt[r0 + cd.h];

    // On a closed tube the strip's two edges are one seam along the floor, so
    // a poster may sit across it — one in the middle of the floor has to. The
    // surface is periodic in `u` once closed, so the columns past the edge are
    // simply the ones on the far side of the seam. Anywhere still opening, the
    // edge is a real edge and the poster is kept inside it.
    let j0 = Math.round((cd.u + 0.5) * radial - cd.w / 2);
    if (frameAt(path, cd.s, fr).wrap < 1 - 1e-6) {
      j0 = Math.max(0, Math.min(radial - cd.w, j0));
    }

    const sMid = (sValues[a] + sValues[b]) / 2;
    const uMid = -0.5 + (j0 + cd.w / 2) / radial;

    // ── Which way is up ───────────────────────────────────────────────────
    //
    // Read once, at the poster's middle. On a wall the image's top is towards
    // the crown. On the ceiling or the floor there is no such way, so its top
    // is down the tunnel, as it is seen coming: on the floor that is ahead,
    // and on the ceiling — looked at from underneath — back towards the
    // camera. Its right then follows from up and the way it faces, which is
    // in towards the axis, so it is never mirrored.
    frameAt(path, sMid, fr);

    const centre = surfacePoint(uMid, fr, new THREE.Vector3());
    const inward = surfaceNormal(uMid, fr, new THREE.Vector3()).negate();
    const along = fr.T.clone();
    // round the tube, the way `u` grows
    const around = new THREE.Vector3().crossVectors(inward, along);

    const phi = uMid * fr.wrap * Math.PI * 2;
    const up = new THREE.Vector3();

    if (Math.abs(Math.sin(phi)) >= 0.5) {
      up.copy(around).multiplyScalar(-Math.sign(uMid));
    } else if (Math.cos(phi) > 0) {
      up.copy(along).negate();
    } else {
      up.copy(along);
    }

    const right = new THREE.Vector3().crossVectors(up, inward);

    /** which way round the image's x or y runs: along or round, and which way */
    const axis = (dir: THREE.Vector3): AxisMap => {
      const t = dir.dot(along);
      const r = dir.dot(around);

      return Math.abs(t) > Math.abs(r)
        ? { along: true, flip: t < 0 }
        : { along: false, flip: r < 0 };
    };
    const xAxis = axis(right);
    const yAxis = axis(up);

    /** the image's x or y at a vertex `p` of the way along and `q` round */
    const read = (ax: AxisMap, p: number, q: number) => {
      const v = ax.along ? p : q;
      return ax.flip ? 1 - v : v;
    };

    // ── The surface ───────────────────────────────────────────────────────
    //
    // Sampled at the wall's own vertices, every sample along and every column
    // round, so it is the shell's flat facets exactly: a poster bent to the
    // true circle between two columns would sit outside the facet, behind the
    // shell, and fail the depth test it is drawn against.
    const pos: number[] = [];
    const uv: number[] = [];
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();

    const rows = b - a;
    const tube = fr.tube;
    const lift = POSTER_LIFT * tube;
    const rowAt = new Float32Array(rows + 1);

    for (let i = a; i <= b; i++) {
      frameAt(path, Math.min(sValues[i], path.total), fr);
      const pAlong = (sValues[i] - sValues[a]) / (sValues[b] - sValues[a]);
      rowAt[i - a] = pAlong;

      for (let j = 0; j <= cd.w; j++) {
        const u = -0.5 + (j0 + j) / radial;
        surfacePoint(u, fr, p);
        surfaceNormal(u, fr, n);
        p.addScaledVector(n, -lift);

        pos.push(p.x, p.y, p.z);
        uv.push(read(xAxis, pAlong, j / cd.w), read(yAxis, pAlong, j / cd.w));
      }
    }

    const index: number[] = [];
    const stride = cd.w + 1;
    for (let ri = 0; ri < rows; ri++) {
      for (let cj = 0; cj < cd.w; cj++) {
        const q = ri * stride + cj;
        index.push(q, q + stride, q + 1, q + 1, q + stride, q + stride + 1);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();

    // the image's shape, for its cover fit: its x and y as world lengths,
    // the length along the tunnel as the picture covers it once drawn out
    const lengthAlong = (sValues[b] - sValues[a]) / cd.stretch;
    const lengthAround = (cd.w * 2 * Math.PI * tube) / radial;

    return {
      right,
      up,
      width: xAxis.along ? lengthAlong : lengthAround,
      height: yAxis.along ? lengthAlong : lengthAround,
      map: { x: xAxis, y: yAxis },
      rows: rowAt,
      columns: cd.w,
      geometry,
      s: sMid,
      from: sValues[a],
      to: sValues[b],
      tube,
      centre: centre.addScaledVector(inward, lift),
      inward,
      aspect: xAxis.along
        ? lengthAlong / lengthAround
        : lengthAround / lengthAlong,
      work: cd.work,
      image: cd.image,
      screens: cd.screens,
    };
  });
}

/**
 * A poster again, as a sheet that can come off the wall — see ../scene/Paper.
 *
 * Its `uv` is the image's own, on an even `nx` by `ny` grid, so the sheet can
 * bend smoothly anywhere: the poster's own mesh has a vertex only where the
 * wall has one, a handful along and five or so round. Its `position` is where
 * that point of the image is on the wall, read off the poster's own vertices
 * by bilinear interpolation. Between two of them that is a straight line, which
 * is what the wall's facets are, so the sheet starts out lying exactly where the
 * poster does — not on the true circle between columns, which would be behind
 * the shell.
 */
export function paperGeometry(patch: PosterPatch, nx = 48, ny = 32) {
  const src = patch.geometry.getAttribute("position") as THREE.BufferAttribute;
  const { rows, columns, map } = patch;
  const stride = columns + 1;
  const last = rows.length - 1;

  const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
  const uv = new Float32Array((nx + 1) * (ny + 1) * 2);

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const d = new THREE.Vector3();

  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = i / nx;
      const y = j / ny;

      // back from the image's x and y to the way along and the way round
      const fx = map.x.flip ? 1 - x : x;
      const fy = map.y.flip ? 1 - y : y;
      const along = map.x.along ? fx : fy;
      const round = map.x.along ? fy : fx;

      // the row pair it falls between: rows are evenly spaced on a straight,
      // not quite elsewhere, so searched rather than divided
      let r = 0;
      while (r < last - 1 && rows[r + 1] < along) r++;
      const span = Math.max(1e-9, rows[r + 1] - rows[r]);
      const fr = Math.min(1, Math.max(0, (along - rows[r]) / span));

      const q = round * columns;
      const col = Math.min(columns - 1, Math.max(0, Math.floor(q)));
      const fc = q - col;

      const k = r * stride + col;
      a.fromBufferAttribute(src, k);
      b.fromBufferAttribute(src, k + 1);
      c.fromBufferAttribute(src, k + stride);
      d.fromBufferAttribute(src, k + stride + 1);
      a.lerp(b, fc);
      c.lerp(d, fc);
      a.lerp(c, fr);

      const v = j * (nx + 1) + i;
      pos[v * 3] = a.x;
      pos[v * 3 + 1] = a.y;
      pos[v * 3 + 2] = a.z;
      uv[v * 2] = x;
      uv[v * 2 + 1] = y;
    }
  }

  const index: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const q = j * (nx + 1) + i;
      index.push(q, q + 1, q + nx + 1, q + 1, q + nx + 2, q + nx + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/**
 * The stretch of samples worth drawing from a camera at `s`: everything within
 * the fade's reach, in both directions.
 *
 * Both, because "ahead along the spine" is not "ahead in view" for the whole
 * flight. On the wall the camera looks square across the spine while falling
 * down it, so the surface it can see runs as far behind it as in front; only
 * once `aim` has come up is forward the only direction that matters. A
 * symmetric window costs one extra fade's worth of geometry and is right at
 * both ends.
 */
export function visibleRange(sList: Float64Array, s: number, reach: number) {
  return [lowerBound(sList, s - reach), lowerBound(sList, s + reach)] as const;
}

function lowerBound(list: Float64Array, x: number) {
  let lo = 0;
  let hi = list.length - 1;

  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < x) lo = mid + 1;
    else hi = mid;
  }

  return lo;
}
