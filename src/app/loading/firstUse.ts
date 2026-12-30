import type * as THREE from "three";

/**
 * Gets a program's first use out of the way before anything is drawn with it.
 *
 * Linked isn't the end of it. The first time three draws with a program it asks
 * the driver what uniforms and attributes it has, and the main thread waits for
 * the answer, which only comes once the GPU process has got through everything
 * queued ahead of the question. Asked in the middle of a frame, right behind
 * the first draws of other new programs, that added up to about a second of
 * blocked page while the hero loaded (2026-12-30, cold profile, the 780M).
 *
 * three keeps the answers. So each program is asked by itself, when a fence
 * says there is nothing queued, and its first draw then has nothing to wait
 * for.
 */

/** the part of three's `WebGLProgram` this needs */
type Program = {
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): unknown;
};

function programOf(gl: THREE.WebGLRenderer, material: THREE.Material) {
  return (gl.properties.get(material) as { currentProgram?: Program })
    .currentProgram;
}

/** a GPU that hasn't caught up after this long is asked all the same */
const FENCE_TIMEOUT_MS = 1000;

const used = new WeakSet<Program>();

let fence: WebGLSync | null = null;
let fencedAt = 0;

/**
 * Whether the GPU has got through what it had been given. Never waits: a "no"
 * leaves a fence behind for a later frame to look at. A "yes" is good for one
 * question, so there is at most one a frame.
 */
function idle(gl: THREE.WebGLRenderer) {
  const ctx = gl.getContext() as WebGL2RenderingContext;

  if (!fence) {
    fence = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
    fencedAt = performance.now();
    ctx.flush();
    return false;
  }

  const passed = ctx.getSyncParameter(fence, ctx.SYNC_STATUS) === ctx.SIGNALED;
  if (!passed && performance.now() - fencedAt < FENCE_TIMEOUT_MS) return false;

  ctx.deleteSync(fence);
  fence = null;
  return true;
}

/** Whether the driver is done with `material`'s program, used yet or not. */
export function isLinked(gl: THREE.WebGLRenderer, material: THREE.Material) {
  const program = programOf(gl, material);
  return !program || program.isReady();
}

/**
 * Whether `material` can be drawn with nothing to wait for: its program linked,
 * and its first use done with. To be asked once a frame until it is.
 */
export function isUsable(gl: THREE.WebGLRenderer, material: THREE.Material) {
  const program = programOf(gl, material);
  if (!program || used.has(program)) return true;
  if (!program.isReady() || !idle(gl)) return false;

  program.getUniforms();
  program.getAttributes();
  used.add(program);
  return true;
}
