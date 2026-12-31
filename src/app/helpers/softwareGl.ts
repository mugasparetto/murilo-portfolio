/**
 * The drivers that draw WebGL with the processor, by the name they give:
 * Chrome's own (SwiftShader), Windows' (Basic Render Driver) and Linux's
 * (llvmpipe, softpipe).
 */
const SOFTWARE = /swiftshader|basic render|llvmpipe|softpipe|software/i;

declare global {
  interface Window {
    /**
     * Set by the tests (tests/helpers.ts), whose machines have no graphics
     * card, to have the scene drawn in software all the same. Never by the site.
     */
    __drawInSoftware?: boolean;
  }
}

/**
 * Whether there is no graphics card behind this context: an office's virtual
 * machine, a remote desktop, a driver the browser has given up on. The scene
 * does run there, a few frames a second at best and after more than ten seconds
 * of loading (2026-12-30).
 *
 * By name, as the browser won't say it otherwise: a context asked for with
 * `failIfMajorPerformanceCaveat` was still given one by SwiftShader.
 */
export function drawnInSoftware(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
) {
  if (window.__drawInSoftware) return false;

  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = gl.getParameter(
    info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
  );
  return SOFTWARE.test(String(name));
}
