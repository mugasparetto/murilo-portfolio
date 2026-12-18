import * as THREE from "three";

import { SPOT } from "@/app/helpers/gridSpotlight";
import { terrainHeight, terrainHeightBound } from "./terrainHeight";

/**
 * Where the hover spotlight lands in the hero: the point under the cursor, on
 * the ground or on a step. The ground and the steps light everything within
 * `SPOT.terrain.radius` of it, in world units — a round pool on the flat that
 * goes into perspective with it, a patch that follows a hill's shape, and
 * nothing on a hill *behind* the point. That last part is the reason this
 * exists: a fragment cannot know on its own whether the cursor's ray was
 * stopped before it reached it, and lit by its own reckoning a hill rising
 * behind the floor under the cursor caught the light too.
 *
 * The ground is displaced on the GPU, so the ray is marched here against the
 * same triangles the mesh draws, built from ./terrainHeight. The steps are
 * plain boxes and are raycast.
 */

/**
 * Shared *objects*: the ground's and the steps' materials spread these in.
 * `uSpotHit` is the point in world space, with w how much of the light it
 * gets — eased, so the pool fades rather than blinks as the cursor goes over
 * the sky and back.
 */
export const groundSpotUniforms = {
  uSpotHit: { value: new THREE.Vector4(0, 0, 0, 0) },
};

/**
 * The steps, as <Steps /> registers them: their root, and the material their
 * solid faces wear — only meshes wearing it are hit, so the figure standing on
 * them and their outlines are not.
 */
const stepSolids: { root: THREE.Object3D | null; material: THREE.Material | null } =
  { root: null, material: null };

export function registerStepSolids(
  root: THREE.Object3D | null,
  material: THREE.Material | null,
) {
  stepSolids.root = root;
  stepSolids.material = material;
}

/** The ground's lattice this frame, as <Terrain /> lays it out. */
export type GroundLattice = {
  /** the terrain group: its world matrix is the frame the field lives in */
  frame: THREE.Object3D;
  width: number;
  colStep: number;
  rowStep: number;
  /** z of the nearest vertex row of the nearest tile, in the terrain's frame */
  nearRow: number;
  /** z past which there is no ground: the far end of the tiles, or the mask */
  farZ: number;
  /** z in front of which the ground is cut away */
  clipZ: number;
};

/* ---- the ground's surface, as the mesh draws it --------------------------- */

const heights = new Map<number, number>();
let lattice: GroundLattice;

/** a vertex's height, cached for the frame: neighbouring cells share them */
function vertexHeight(i: number, m: number) {
  const key = m * 4096 + i;
  let h = heights.get(key);
  if (h === undefined) {
    h = terrainHeight(
      -lattice.width * 0.5 + i * lattice.colStep,
      lattice.nearRow - m * lattice.rowStep,
    );
    heights.set(key, h);
  }
  return h;
}

/**
 * The mesh's height at (x, z), or null off the ground. Each cell is two
 * triangles split along the diagonal from its far right corner to its near
 * left one — `PlaneGeometry`'s split, as the mesh lies flat; see
 * `terrainCutChunk`.
 */
function meshHeight(x: number, z: number): number | null {
  const L = lattice;
  const half = L.width * 0.5;
  if (x < -half || x > half || z > L.clipZ || z < L.farZ) return null;

  const cols = Math.round(L.width / L.colStep);
  const i = Math.min(Math.floor((x + half) / L.colStep), cols - 1);
  const m = Math.floor((L.nearRow - z) / L.rowStep);
  if (m < 0) return null;

  // u across the cell, v from its far row (0) to its near row (1)
  const u = (x + half - i * L.colStep) / L.colStep;
  const v = 1 - (L.nearRow - z - m * L.rowStep) / L.rowStep;

  const far = m + 1;
  const near = m;

  if (u + v <= 1) {
    const a = vertexHeight(i, far);
    return (
      a + u * (vertexHeight(i + 1, far) - a) + v * (vertexHeight(i, near) - a)
    );
  }

  const c = vertexHeight(i + 1, near);
  return (
    c +
    (1 - u) * (vertexHeight(i, near) - c) +
    (1 - v) * (vertexHeight(i + 1, far) - c)
  );
}

/** how far a ray looking back toward the camera's side is followed */
const MAX_REACH = 60000;

/**
 * The first t past `t` where `v0 + r * t` is a whole number, or Infinity if
 * it never moves. A hair past t, so a point already on a whole number moves on.
 */
function nextWhole(v0: number, r: number, t: number) {
  if (Math.abs(r) < 1e-12) return Infinity;
  const v = v0 + r * t;
  const k = r > 0 ? Math.floor(v + 1e-9) + 1 : Math.ceil(v - 1e-9) - 1;
  return (k - v0) / r;
}

/**
 * The ray's height over the mesh at t, or Infinity where it is plainly above
 * it — over the cheap bound — or where there is no ground.
 */
function gapAt(o: THREE.Vector3, d: THREE.Vector3, t: number, bound: boolean) {
  const x = o.x + d.x * t;
  const y = o.y + d.y * t;
  const z = o.z + d.z * t;
  if (bound && y > terrainHeightBound(x, z)) return Infinity;
  const h = meshHeight(x, z);
  return h === null ? Infinity : y - h;
}

/**
 * Where a ray, in the terrain's frame, first meets the mesh: the distance along
 * it, or null.
 *
 * Exact, not sampled. The mesh is flat across each triangle, and its triangles
 * are cut by three families of lines — the columns, the rows, and the
 * diagonals — each evenly spaced along the ray. Between one crossing of any of
 * them and the next, the ray's height over the mesh is a straight line, so it
 * goes under somewhere in that stretch only if it is under at the end of it,
 * and where is one division. A sampled march skipped the peaks of ridges seen
 * edge on — the light went through the hill under the cursor and landed out of
 * sight behind it.
 */
function marchGround(o: THREE.Vector3, d: THREE.Vector3): number | null {
  const L = lattice;
  const half = L.width * 0.5;

  // Only the stretch over the ground: from where the ray crosses the cut (the
  // camera stands in front of it) to where it leaves by the far end or a side.
  if (o.z > L.clipZ && d.z >= 0) return null;
  const tStart = o.z > L.clipZ ? (L.clipZ - o.z) / d.z + 1e-6 : 0;
  let tEnd = d.z < 0 ? (L.farZ - o.z) / d.z : MAX_REACH;
  if (d.x > 1e-9) tEnd = Math.min(tEnd, (half - o.x) / d.x);
  if (d.x < -1e-9) tEnd = Math.min(tEnd, (-half - o.x) / d.x);
  if (tEnd <= tStart) return null;

  // U counts columns, W rows, U + W the diagonals (each cell's runs from its
  // far right corner to its near left one, which is U + W whole)
  const u0 = (o.x + half) / L.colStep;
  const ur = d.x / L.colStep;
  const w0 = (o.z - L.nearRow) / L.rowStep;
  const wr = d.z / L.rowStep;
  const s0 = u0 + w0;
  const sr = ur + wr;

  let tA = tStart;
  let fA = gapAt(o, d, tA, true);
  // already under it where it comes over the cut: it went in under the cut
  // face, which is all that shows there
  if (fA <= 0) return null;

  let nu = nextWhole(u0, ur, tA);
  let nw = nextWhole(w0, wr, tA);
  let ns = nextWhole(s0, sr, tA);

  for (let guard = 0; guard < 20000; guard++) {
    const tB = Math.min(nu, nw, ns, tEnd);
    const fB = gapAt(o, d, tB, true);

    if (fB <= 0) {
      const fa = Number.isFinite(fA) ? fA : gapAt(o, d, tA, false);
      if (!Number.isFinite(fa)) return tB;
      return tA + ((tB - tA) * fa) / (fa - fB);
    }
    if (tB >= tEnd) return null;

    if (nu <= tB) nu = nextWhole(u0, ur, tB);
    if (nw <= tB) nw = nextWhole(w0, wr, tB);
    if (ns <= tB) ns = nextWhole(s0, sr, tB);
    tA = tB;
    fA = fB;
  }

  return null;
}

/* ---- the hit -------------------------------------------------------------- */

const raycaster = new THREE.Raycaster();
const inverse = new THREE.Matrix4();
const localO = new THREE.Vector3();
const localD = new THREE.Vector3();
const worldO = new THREE.Vector3();
const worldD = new THREE.Vector3();
const found = new THREE.Vector3();
const meshes: THREE.Mesh[] = [];
const hits: THREE.Intersection[] = [];

let strength = 0;

/**
 * Finds the point under the cursor and writes it to {@link groundSpotUniforms}.
 * Run after every camera writer and before the composer renders, so the pose
 * it casts from is the one the frame is drawn with.
 *
 * `ray` is the cursor's ray in view space and its strength — `uSpotRay`.
 */
export function updateGroundSpot(
  camera: THREE.Camera,
  ray: THREE.Vector4,
  ground: GroundLattice,
  dt: number,
) {
  const out = groundSpotUniforms.uSpotHit.value;
  let hit = false;

  if (ray.w > 0.001) {
    camera.updateMatrixWorld();
    worldO.setFromMatrixPosition(camera.matrixWorld);
    worldD.set(ray.x, ray.y, ray.z).transformDirection(camera.matrixWorld);

    let best = Infinity;

    // the ground, in its own frame
    lattice = ground;
    heights.clear();
    ground.frame.updateWorldMatrix(true, false);
    inverse.copy(ground.frame.matrixWorld).invert();
    localO.copy(worldO).applyMatrix4(inverse);
    localD.copy(worldD).transformDirection(inverse);

    const t = marchGround(localO, localD);
    if (t !== null) {
      found
        .copy(localD)
        .multiplyScalar(t)
        .add(localO)
        .applyMatrix4(ground.frame.matrixWorld);
      best = found.distanceTo(worldO);
      out.set(found.x, found.y, found.z, out.w);
      hit = true;
    }

    // the steps, if one is nearer
    const { root, material } = stepSolids;
    if (root && material) {
      meshes.length = 0;
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === material)
          meshes.push(o as THREE.Mesh);
      });
      root.updateWorldMatrix(true, true);
      raycaster.set(worldO, worldD);
      hits.length = 0;
      raycaster.intersectObjects(meshes, false, hits);
      const h = hits[0];
      if (h && h.distance < best) {
        out.set(h.point.x, h.point.y, h.point.z, out.w);
        hit = true;
      }
    }
  }

  strength = THREE.MathUtils.damp(
    strength,
    hit ? 1 : 0,
    hit ? SPOT.fadeIn * 2 : SPOT.fadeOut * 2,
    dt,
  );
  out.w = strength < 0.001 ? 0 : strength;
}
