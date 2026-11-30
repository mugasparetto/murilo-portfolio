import * as THREE from "three";

import { buildTunnel, type TunnelGeometry } from "./geometry";
import { frameAt, makeFrame, type CompiledPath } from "./path";
import { tunnelPath } from "./presets";
import {
  makeFluidMaterial,
  makeGridMaterial,
  makePosterMaterial,
  makeShellMaterial,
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

  /** the fluid, on the disc ahead of you and on the pane once you are through */
  poolMat: THREE.ShaderMaterial;
  washMat: THREE.ShaderMaterial;

  /** where the disc goes, or null when the path has no pool */
  poolFrame: {
    position: THREE.Vector3;
    quaternion: THREE.Quaternion;
    radius: number;
  } | null;

  /**
   * The posters, in a scene of their own: drawn after the post chain, over the
   * finished frame, so nothing grades them — see ../scene/Posters. First in it
   * is the shell again, depth only, so a poster round a corner or behind the
   * curl is still hidden by the wall in front of it.
   */
  posterScene: THREE.Scene;
  /**
   * One per card on the path, in the same order, each with its own image. A
   * mesh's `userData.poster` is the work it shows — a work can have several.
   */
  posterMats: THREE.ShaderMaterial[];
  posterMeshes: THREE.Mesh[];
};

/**
 * Keyed by work count and column count, the two things that can differ. One
 * entry in practice: the column count is fixed, and the work count only moves
 * if a Prismic preview changes it mid-session — which leaves the old entry
 * behind rather than disposing something a frame may still be drawing.
 */
const cache = new Map<string, TunnelResources | null>();

export function tunnelResources(
  radial: number,
  works: number,
): TunnelResources | null {
  const key = `${works}:${radial}`;

  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const path = tunnelPath(works);
  const build = buildTunnel(path, radial);

  if (!build) {
    cache.set(key, null);
    return null;
  }

  let poolFrame: TunnelResources["poolFrame"] = null;

  if (path.pool != null) {
    const fr = makeFrame();
    frameAt(path, path.pool, fr);

    poolFrame = {
      position: fr.pos.clone(),
      // the disc's local +Z is the tunnel's -T, so this faces you
      quaternion: fr.quat.clone(),
      radius: fr.tube * 1.06,
    };
  }

  // Always all there: the tunnel's fog is the only thing that takes it into
  // the distance, the same as the walls round it.
  const poolMat = makeFluidMaterial(1, 2.4, true);
  poolMat.uniforms.uFade.value = 1;

  const washMat = makeFluidMaterial(0, 3.4);
  // it hangs a hundred units in front of the camera and is the last thing drawn,
  // so it has nothing to test against and nothing to write for
  washMat.depthTest = false;
  washMat.depthWrite = false;

  const shellMat = makeShellMaterial();

  // The shell's depth, and nothing else: the same geometry, so the same draw
  // range <Scene /> sets on it each frame, and the same offset in depth, so a
  // poster lifted off it by a hair is in front where it should be.
  const posterScene = new THREE.Scene();
  const shellDepth = new THREE.Mesh(
    build.shell,
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: shellMat.polygonOffset,
      polygonOffsetFactor: shellMat.polygonOffsetFactor,
      polygonOffsetUnits: shellMat.polygonOffsetUnits,
    }),
  );
  shellDepth.frustumCulled = false;
  shellDepth.renderOrder = 0;
  posterScene.add(shellDepth);

  const posterMats = build.patches.map(() => makePosterMaterial());
  const posterMeshes = build.patches.map((patch, i) => {
    const mesh = new THREE.Mesh(patch.geometry, posterMats[i]);
    // Small enough to cull, and still: its sphere is computed once in
    // ./geometry, and it is what the pointer is tested against first.
    mesh.renderOrder = 1;
    mesh.userData.poster = patch.work;
    posterScene.add(mesh);
    return mesh;
  });

  const resources: TunnelResources = {
    path,
    build,
    gridMat: makeGridMaterial(),
    shellMat,
    poolMat,
    washMat,
    poolFrame,
    posterScene,
    posterMats,
    posterMeshes,
  };

  cache.set(key, resources);
  return resources;
}
