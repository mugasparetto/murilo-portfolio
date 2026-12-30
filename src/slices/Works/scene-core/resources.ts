import * as THREE from "three";

import {
  buildTunnel,
  paperGeometry,
  type PosterPatch,
  type TunnelGeometry,
} from "./geometry";
import { frameAt, makeFrame, type CompiledPath } from "./path";
import { tunnelPath } from "./presets";
import {
  makeFluidMaterial,
  makeGridMaterial,
  makePaperMaterial,
  makePoolImageMaterial,
  makePosterMaterial,
  makeShellMaterial,
  POOL,
  POOL_IMAGE_SIZE,
  POOL_OVERLAP,
  type PoolLight,
} from "./tunnelShader";

/**
 * Everything the section draws with, built once and kept.
 *
 * ── Why this is a module singleton and not a `useMemo` ────────────────────
 *
 * Two reasons, and they point the same way.
 *
 * The first is that it is true. There is only ever one Works section on the
 * page, its inputs are how many works Prismic sent and how many columns the
 * wall is ruled into, and fifty thousand vertices of wall is not something to
 * rebuild because a section scrolled out of the registry's margin and back in,
 * or because a development double-mount asked twice. {@link tunnelPath} is
 * kept per count for exactly this reason and this is the rest of the same
 * object.
 *
 * The second is that a frame loop has to *write* to all of it — a uniform, an
 * opacity, a draw range, a poster's image, sixty times a second. A
 * value that came out of a hook is not allowed to be written to (React's
 * compiler enforces it, and it is right to: a component that mutates its own
 * memo is lying about what it depends on). A value that came out of a plain
 * function call is nobody's memo and can be handled the way three.js expects.
 *
 * Nothing here is disposed, which is the honest consequence of the above: these
 * live as long as the page does. The alternative — disposing on unmount and
 * rebuilding on the way back — is the hitch this is avoiding.
 */

export type TunnelResources = {
  path: CompiledPath;
  build: TunnelGeometry;

  /** the wireframe, and the solid shell behind it that fills the depth buffer */
  gridMat: THREE.ShaderMaterial;
  shellMat: THREE.ShaderMaterial;

  /** the hero door's material, on the disc ahead of you and on the pane once you are through */
  poolMat: THREE.ShaderMaterial;
  washMat: THREE.ShaderMaterial;

  /** where the disc goes, or null when the path has no pool */
  poolFrame: {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    radius: number;
  } | null;

  /**
   * The pool's picture for the walls to mirror (`POOL_REFLECTION` in
   * ./tunnelShader): ../scene/Scene draws `scene` into `target` once a frame
   * while the pool is in sight. Null with no pool.
   */
  poolImage: {
    target: THREE.WebGLRenderTarget;
    scene: THREE.Scene;
    camera: THREE.Camera;
  } | null;

  /**
   * The posters, as one group for <Scene /> to hang in the tunnel. Drawn with
   * the rest of it, so they go through the post chain like everything else —
   * see ../scene/Posters.
   */
  posterGroup: THREE.Group;
  /**
   * One per card on the path, in the same order, each with its own image. A
   * mesh's `userData.poster` is the work it shows — a work can have several.
   */
  posterMats: THREE.ShaderMaterial[];
  posterMeshes: THREE.Mesh[];

  /**
   * The poster of the work that is open, as a sheet off the wall — see
   * ../scene/Paper. One mesh, given the sheet of whichever poster it is;
   * {@link paperSheet} makes each one the first time it is asked for.
   */
  paperMesh: THREE.Mesh;
  paperMat: THREE.ShaderMaterial;
  paperSheet: (patch: number) => THREE.BufferGeometry;
};

/**
 * Whether a poster is drawn on this screen: below `lg` (`compact`) the floor's
 * posters, from it up the walls' and the second pictures — see
 * `FLOOR_POSTERS` in ./posters. A mesh that is not is hidden, and not pointed
 * at either.
 */
export function posterOnScreen(patch: PosterPatch, compact: boolean) {
  return (
    patch.screens === null || patch.screens === (compact ? "compact" : "wide")
  );
}

/**
 * The pool's picture, blurred copies of it included: they are its mipmaps, and
 * the walls read nothing sharper than about the second. So it is drawn finer
 * than the door's own image (Hero/scene-core/doorImage), whose texels showed as
 * steps in the pattern's thin streaks with a wall this near the camera.
 */
function makePoolImage(poolMat: THREE.ShaderMaterial) {
  const target = new THREE.WebGLRenderTarget(POOL_IMAGE_SIZE, POOL_IMAGE_SIZE, {
    // the palette runs past 1, which 8 bits would clip
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });

  const pane = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    makePoolImageMaterial(poolMat),
  );
  pane.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(pane);

  return {
    target,
    scene,
    camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
  };
}

/**
 * Keyed by work count, column count and side of `lg`, the things that can
 * differ (the path is longer below `lg` — see `PLUNGE_RUN_COMPACT` in
 * ./presets). One entry per side in practice: the column count is fixed, and
 * the work count only moves if a Prismic preview changes it mid-session — which
 * leaves the old entry behind rather than disposing something a frame may still
 * be drawing.
 */
const cache = new Map<string, TunnelResources | null>();

export function tunnelResources(
  radial: number,
  works: number,
  compact = false,
): TunnelResources | null {
  const key = `${works}:${radial}:${compact}`;

  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const path = tunnelPath(works, compact);
  const build = buildTunnel(path, radial);

  if (!build) {
    cache.set(key, null);
    return null;
  }

  let poolFrame: TunnelResources["poolFrame"] = null;
  /** into the pool's own space, for its light on the walls */
  const poolSpace = new THREE.Matrix4();

  if (path.pool != null) {
    const fr = makeFrame();
    frameAt(path, path.pool, fr);

    poolFrame = {
      position: fr.pos.clone(),
      // the disc's local +Z is the tunnel's -T, so this faces you
      quaternion: fr.quat.clone(),
      radius: fr.tube * POOL_OVERLAP,
    };
    poolSpace
      .compose(fr.pos, fr.quat, new THREE.Vector3().setScalar(fr.tube))
      .invert();
  }

  // Both in the hero door's material — see `makeFluidMaterial`.
  //
  // The disc is always all there: the tunnel's fog is the only thing that takes
  // it into the distance, the same as the walls round it.
  // it alone takes the pointer, on screens that have one — see ../scene/PoolFluid
  const poolMat = makeFluidMaterial({
    rim: 1,
    zoom: POOL.poolZoom,
    fog: true,
    stir: true,
  });
  poolMat.uniforms.uFade.value = 1;

  const washMat = makeFluidMaterial({ rim: 0, zoom: POOL.washZoom });
  // it hangs a hundred units in front of the camera and is the last thing drawn,
  // so it has nothing to test against and nothing to write for
  washMat.depthTest = false;
  washMat.depthWrite = false;

  const poolImage = poolFrame ? makePoolImage(poolMat) : null;
  const poolLight: PoolLight | null = poolImage && {
    uPoolImage: { value: poolImage.target.texture },
    uPoolSpace: { value: poolSpace },
  };

  const shellMat = makeShellMaterial(poolLight);

  // The shell is opaque, so it has filled the depth buffer before any of
  // these is drawn: a poster round a corner or behind the curl is hidden by
  // the wall in front of it, and one lifted off its own cells by a hair (see
  // `POSTER_LIFT` in ./geometry) is in front of them, past the shell's depth
  // offset.
  const posterGroup = new THREE.Group();

  const posterMats = build.patches.map((patch) => {
    const mat = makePosterMaterial();
    // the floor's, below `lg`, are always in colour
    if (patch.screens === "compact") mat.uniforms.uColor.value = 1;
    return mat;
  });
  const posterMeshes = build.patches.map((patch, i) => {
    const mesh = new THREE.Mesh(patch.geometry, posterMats[i]);
    // Small enough to cull, and still: its sphere is computed once in
    // ./geometry, and it is what the pointer is tested against first.
    //
    // After the grid (1): the poster covers the cells it hangs on, so the
    // lines inside it are under the picture, as they would be on a real wall.
    mesh.renderOrder = 2;
    mesh.userData.poster = patch.work;
    posterGroup.add(mesh);
    return mesh;
  });

  const sheets = new Map<number, THREE.BufferGeometry>();
  const paperSheet = (patch: number) => {
    let sheet = sheets.get(patch);
    if (!sheet) {
      sheet = paperGeometry(build.patches[patch]);
      sheets.set(patch, sheet);
    }
    return sheet;
  };

  const paperMat = makePaperMaterial();
  const paperMesh = new THREE.Mesh(new THREE.BufferGeometry(), paperMat);
  // Over the posters (2), under the wash (20). It moves every frame and is
  // laid out in the shader, so it has no bounding sphere worth culling by.
  paperMesh.renderOrder = 3;
  paperMesh.frustumCulled = false;
  paperMesh.visible = false;

  const resources: TunnelResources = {
    path,
    build,
    gridMat: makeGridMaterial(poolLight),
    shellMat,
    poolMat,
    washMat,
    poolFrame,
    poolImage,
    posterGroup,
    posterMats,
    posterMeshes,
    paperMesh,
    paperMat,
    paperSheet,
  };

  cache.set(key, resources);
  return resources;
}
