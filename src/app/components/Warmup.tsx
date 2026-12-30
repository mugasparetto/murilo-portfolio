"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import { useScrollY } from "@/app/hooks/ScrollY";
import {
  gpuHolds,
  gpuSideScenes,
  holdFailed,
  lateHolds,
  openHold,
  openSection,
  type HeroPart,
} from "@/app/loading/gpuHold";
import { isLinked, isUsable } from "@/app/loading/firstUse";
import { intro } from "@/app/loading/intro";
import {
  arrived,
  assetsSettled,
  heroArrived,
  report,
} from "@/app/loading/loadProgress";
import { STAR_MEDIA } from "@/app/loading/weights";

/**
 * Shows every section to the GPU once, before the visitor gets to it: the one
 * the page opens on while it loads, as part of the count, and the others behind
 * the page once the intro is over.
 *
 * Without it, each section's shaders are compiled and its textures uploaded
 * the first time it is drawn, which is in the middle of a scroll. Measured on
 * the Radeon 780M (2026-12-18), the first pass after a load froze for about a
 * second as About came on, and for 250ms as the tunnel did, then stuttered for
 * another half second.
 *
 * Three steps to a section:
 *
 * 1. **Link.** `compile` hands the section's programs to the driver, which
 *    links them on its own threads (KHR_parallel_shader_compile). It walks
 *    hidden objects too. Then each is asked, once a frame, whether it is done.
 *    That is where nearly all the time goes, and none of it is the page's. Its
 *    first use is got out of the way there too: see loading/firstUse.
 * 2. **Draw.** Once, into a small target off screen, with the section forced
 *    visible and nothing culled. That uploads its textures, and runs whatever
 *    the driver only does at a program's first draw.
 * 3. **Wait.** A GPU fence, so a section counts as shown only once the GPU has
 *    caught up with it.
 *
 * The hero is linked in parts, as they mount, and each joins the frame when it
 * is ready (see <GpuHold />). Its draw waits for everything it needs to have
 * arrived. The tunnel, for a page that opens down it, joins whole.
 *
 * Behind the page, both are spread out, a material a frame. The draw is a few
 * milliseconds that way, where a whole section took 50 to 180 (2026-12-29, the
 * 780M); and handing over a section's programs in one go is quick here, but
 * then keeps the GPU's own thread from drawing the page for up to 90. It stops while the page is being scrolled, unless the section is about
 * to come on, and then it goes on without waiting for the GPU in between. If
 * there were still files to come (this starts as they do), the sections get a
 * second go once they are all in.
 *
 * What takes the driver long to link is held out of the page until it has, as
 * the visitor may well get there first: see `LateName` in gpuHold.
 *
 * The target is half float with a depth buffer, like the composer's, and not
 * the screen. A program is built for the kind of target it draws into (its
 * output colour space follows that), so one built for the screen would be
 * built again for the composer.
 *
 * The other sections are hidden while one is drawn, which keeps each draw to
 * that section's own cost. That changes nothing a program depends on, as the
 * scene has no lights.
 *
 * After the composer (priority 1), so each step comes after a real frame.
 */

/** frames after the intro before the other sections start */
const QUIET_FRAMES = 12;
/** frames in a row the page hasn't scrolled for, to count as still */
const STILL_FRAMES = 8;
/** how near a section has to be to be next, in screens */
const NEAR = 1.5;
/** past this, a wait for the driver or the GPU is given up on */
const STEP_TIMEOUT_MS = 8000;

/**
 * The hero's parts and their share of its GPU work, about as long as each takes
 * to link. Parts that aren't there on this screen are left out of the sum.
 */
const PARTS: Record<HeroPart, number> = {
  ground: 0.6,
  figure: 0.2,
  sky: 0.1,
  ring: 0.1,
};
/** the parts' share of the hero's GPU item; the rest is its draw */
const LINKED = 0.8;

const HERO = "scene-hero";
const TUNNEL = "scene-works";

/** each section on the page, by its scene's name */
const ON_PAGE: Record<string, string> = {
  [HERO]: "[data-slice-type='hero']",
  "scene-about": "#about",
  [TUNNEL]: "#works",
  "scene-contact": "#contact",
};

/** whether a section is on the screen, or within {@link NEAR} of it */
function isNear(section: THREE.Object3D) {
  const rect = document
    .querySelector(ON_PAGE[section.name])
    ?.getBoundingClientRect();
  if (!rect) return false;
  const gap = Math.max(rect.top - innerHeight, -rect.bottom);
  return gap < innerHeight * NEAR;
}

type Step =
  | "hero"
  | "tunnel"
  | "pictures"
  | "wait"
  | "link"
  | "linking"
  | "draw"
  | "fence"
  | "done";

/** what a forced draw changed, to put back */
const changed = {
  shown: [] as THREE.Object3D[],
  culled: [] as THREE.Object3D[],
  hidden: [] as THREE.Object3D[],
};

/** whether this is a part still waiting on its own: see `late` in gpuHold */
function isLate(o: THREE.Object3D) {
  for (const hold of lateHolds()) if (hold.group === o) return true;
  return false;
}

/** whether `section` has such a part in it */
function hasLate(section: THREE.Object3D) {
  for (const hold of lateHolds()) {
    for (let o = hold.group.parent; o; o = o.parent) {
      if (o === section) return true;
    }
  }
  return false;
}

/** Makes everything under `o` draw, but for what is still waiting on its own. */
function force(o: THREE.Object3D) {
  if (isLate(o)) return;
  if (!o.visible) {
    o.visible = true;
    changed.shown.push(o);
  }
  if (o.frustumCulled) {
    o.frustumCulled = false;
    changed.culled.push(o);
  }
  for (const child of o.children) force(child);
}

/** a layer nothing else uses, for drawing a few objects out of a section */
const ALONE = 31;

/**
 * What is under `group`, by material: each entry is a program to link and a
 * draw of its own.
 */
function byMaterial(group: THREE.Object3D) {
  const sets = new Map<string, THREE.Object3D[]>();
  const walk = (o: THREE.Object3D) => {
    if (isLate(o)) return;
    const { material } = o as THREE.Mesh;
    if (material) {
      const key = Array.isArray(material)
        ? material.map((m) => m.uuid).join()
        : material.uuid;
      const set = sets.get(key);
      if (set) set.push(o);
      else sets.set(key, [o]);
    }
    o.children.forEach(walk);
  };
  group.children.forEach(walk);
  return [...sets.values()];
}

/**
 * One draw of `section` into `target`: everything in it visible and nothing
 * culled, the other sections out of it. Or only `some` of it.
 */
function drawSection(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  section: THREE.Object3D,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget,
  some?: THREE.Object3D[],
) {
  const { shown, culled, hidden } = changed;

  if (some) {
    camera.layers.set(ALONE);
    for (const o of some) o.layers.enable(ALONE);
  }

  for (const other of scene.children) {
    if (other !== section && other.name.startsWith("scene-") && other.visible) {
      other.visible = false;
      hidden.push(other);
    }
  }

  force(section);

  const previous = gl.getRenderTarget();
  gl.setRenderTarget(target);

  try {
    gl.render(scene, camera);
  } finally {
    gl.setRenderTarget(previous);

    for (const o of shown) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const o of hidden) o.visible = true;
    if (some) {
      camera.layers.enableAll();
      for (const o of some) o.layers.disable(ALONE);
    }
    shown.length = culled.length = hidden.length = 0;
  }
}

/**
 * Hands an object's programs to the driver. Returns their materials, without
 * the ones that are waited for on their own.
 */
function link(
  gl: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene | null,
  target: THREE.WebGLRenderTarget,
): Set<THREE.Material> {
  const previous = gl.getRenderTarget();
  gl.setRenderTarget(target);
  try {
    // the types have it returning nothing; it is what `compileAsync` polls
    const materials = gl.compile(
      object,
      camera,
      scene ?? undefined,
    ) as unknown as Set<THREE.Material>;

    for (const hold of lateHolds()) {
      if (hold.group === object) continue;
      hold.group.traverse((o) => {
        const { material } = o as THREE.Mesh;
        if (material) materials.delete(material as THREE.Material);
      });
    }
    return materials;
  } catch {
    return new Set();
  } finally {
    gl.setRenderTarget(previous);
  }
}

/** {@link link}, for some of a section: adds their materials to `linking`. */
function linkSome(
  gl: THREE.WebGLRenderer,
  some: THREE.Object3D[],
  camera: THREE.PerspectiveCamera,
  state: { camera: THREE.Camera; scene: THREE.Scene },
  target: THREE.WebGLRenderTarget,
  linking: Set<THREE.Material>,
) {
  camera.copy(state.camera as THREE.PerspectiveCamera);
  camera.layers.enableAll();
  for (const o of some) {
    for (const m of link(gl, o, camera, state.scene, target)) linking.add(m);
  }
}

/**
 * Drops the materials that can be drawn without waiting, and says how many are
 * left: see {@link isUsable}.
 */
function stillLinking(gl: THREE.WebGLRenderer, materials: Set<THREE.Material>) {
  for (const material of materials) {
    if (isUsable(gl, material)) materials.delete(material);
  }
  return materials.size;
}

/**
 * Whether what the page opens on still has programs with the driver. Not
 * whether it is all in the frame: getting the first uses out of the way comes
 * after that, a program at a time, and the driver would have nothing to do
 * meanwhile. The next section's take it about as long as all of the hero's, and
 * a visitor who scrolls at once is waiting for them.
 */
function openingBusy(gl: THREE.WebGLRenderer, step: Step) {
  if (step === "tunnel") return true;
  if (step !== "hero") return false;
  for (const hold of gpuHolds()) {
    if (hold.late || hold.open) continue;
    if (!hold.linking) return true;
    for (const m of hold.linking) if (!isLinked(gl, m)) return true;
  }
  return false;
}

export default function Warmup() {
  const gl = useThree((s) => s.gl);
  const { scrollY } = useScrollY();

  const target = useMemo(
    () =>
      new THREE.WebGLRenderTarget(16, 16, {
        type: THREE.HalfFloatType,
        depthBuffer: true,
      }),
    [],
  );
  useEffect(() => () => target.dispose(), [target]);

  // every layer, so nothing is skipped for being on one the camera hasn't
  // enabled; where it looks doesn't matter, as nothing is culled
  const camera = useMemo(() => new THREE.PerspectiveCamera(), []);

  /** the hero's parts and their shares, on this screen */
  const parts = useMemo(() => {
    const ring = window.matchMedia(STAR_MEDIA).matches;
    const names = (Object.keys(PARTS) as HeroPart[]).filter(
      (name) => ring || name !== "ring",
    );
    const all = names.reduce((sum, name) => sum + PARTS[name], 0);
    return { names, all };
  }, []);

  const run = useRef({
    step: (intro.mode === "skip" ? "wait" : intro.mode) as Step,
    quiet: 0,
    queue: [] as THREE.Object3D[],
    index: 0,
    linking: new Set<THREE.Material>(),
    /** what is left to link of the section under way, a material at a time */
    links: null as THREE.Object3D[][] | null,
    /** how many there were to link, for the tunnel's count */
    total: 0,
    /** what is left to draw of the section under way, a material at a time */
    draws: null as THREE.Object3D[][] | null,
    sync: null as WebGLSync | null,
    /** when the step under way started */
    since: 0,
    /** the section the page opened on, drawn under the count or by the page */
    opened: "",
    /** the queue is that section alone, while the page loads */
    counted: false,
    /** the round under way started with files still to come */
    partial: false,
    /** what is left is that second round */
    again: false,
    /** the scroll last frame, and how many frames it has been that */
    y: 0,
    still: 0,
  });

  useFrame((state) => {
    const r = run.current;
    if (r.step === "done" && !lateHolds().size) return;

    const y = scrollY.current;
    r.still = Math.abs(y - r.y) < 0.5 ? r.still + 1 : 0;
    r.y = y;
    const moving = r.still < STILL_FRAMES;

    const now = performance.now();

    // the parts nothing waits for, whichever step the rest is at: but not ahead
    // of what the page is opening on
    if (lateHolds().size && !openingBusy(gl, r.step)) {
      for (const hold of lateHolds()) {
        if (!hold.linking) {
          hold.linking = new Set();
          hold.links = byMaterial(hold.group);
          hold.since = now;
        }
        const some = hold.links?.shift();
        if (some) {
          linkSome(gl, some, camera, state, target, hold.linking);
        } else if (
          !stillLinking(gl, hold.linking) ||
          now - hold.since > STEP_TIMEOUT_MS
        ) {
          openHold(hold);
        }
      }
    }
    if (r.step === "done") return;

    const go = (step: Step) => {
      r.step = step;
      r.since = now;
    };
    const late = now - r.since > STEP_TIMEOUT_MS;

    switch (r.step) {
      // the hero, a part at a time, as they mount
      case "hero": {
        // let go without it: the page is drawing it by now
        if (intro.phase !== "load") {
          r.opened = HERO;
          go("wait");
          return;
        }

        camera.copy(state.camera as THREE.PerspectiveCamera);
        camera.layers.enableAll();

        let linked = 0;
        let ready = 0;

        for (const name of parts.names) {
          if (!holdFailed(name)) continue;
          linked += PARTS[name] / parts.all;
          ready++;
        }

        for (const hold of gpuHolds()) {
          if (hold.late) continue;
          if (!hold.linking) {
            hold.linking = link(gl, hold.group, camera, state.scene, target);
            for (const side of gpuSideScenes()) {
              if (side.hold !== hold.name) continue;
              for (const m of link(gl, side.scene, side.camera, null, target))
                hold.linking.add(m);
            }
            hold.total = hold.linking.size;
          }

          const left = hold.open ? 0 : stillLinking(gl, hold.linking);
          if (!left && !hold.open) openHold(hold);
          if (hold.open) ready++;
          linked +=
            (PARTS[hold.name as HeroPart] / parts.all) *
            (1 - left / Math.max(hold.total, 1));
        }
        report("gpu", LINKED * linked);

        // then the whole of it once, when there is nothing more to come
        const all = ready >= parts.names.length && heroArrived();
        r.quiet = all ? r.quiet + 1 : 0;
        if (r.quiet < 2) return;

        r.queue = state.scene.children.filter((o) => o.name === HERO);
        r.index = 0;
        r.counted = true;
        go(r.queue.length ? "link" : "wait");
        return;
      }

      // the tunnel, for a page that opens down it
      case "tunnel": {
        r.opened = TUNNEL;
        if (intro.phase !== "load") {
          go("wait");
          return;
        }

        const section = state.scene.children.find((o) => o.name === TUNNEL);
        if (!section) return;

        if (!r.total) {
          camera.copy(state.camera as THREE.PerspectiveCamera);
          camera.layers.enableAll();
          r.linking = link(gl, section, camera, state.scene, target);
          r.total = Math.max(1, r.linking.size);
        }
        const left = stillLinking(gl, r.linking);
        report("gpu", LINKED * (1 - left / r.total));
        if (left) return;

        // under the count from here, with the page's own frames
        openSection(section);
        go("pictures");
        return;
      }

      // and the pictures of the work it opens on, which go up with its draw
      case "pictures": {
        if (intro.phase !== "load") {
          go("wait");
          return;
        }
        const section = state.scene.children.find((o) => o.name === TUNNEL);
        if (!section || !arrived("posters")) return;

        r.queue = [section];
        r.index = 0;
        r.counted = true;
        go("draw");
        return;
      }

      // The others, once the intro is out of the way: at once if the visitor is
      // off already. With no intro, once the page has what it asked for.
      case "wait": {
        const ready =
          intro.mode === "skip" || r.again
            ? assetsSettled()
            : intro.phase === "done";
        r.quiet = ready ? r.quiet + 1 : 0;
        const off = moving && intro.phase !== "load" && !r.again;
        if (r.quiet < QUIET_FRAMES && !off) return;

        r.queue = state.scene.children.filter(
          (o) => o.name in ON_PAGE && o.name !== r.opened,
        );
        r.index = 0;
        r.counted = false;
        r.partial = !assetsSettled();
        go(r.queue.length ? "link" : "done");
        return;
      }

      case "link": {
        if (!r.links) {
          r.linking.clear();
          r.links = byMaterial(r.queue[r.index]);
        }
        // all at once under the count, where there is nothing to hold up
        do {
          const some = r.links.shift();
          if (some) linkSome(gl, some, camera, state, target, r.linking);
        } while (r.counted && r.links.length);

        if (r.links.length) return;
        r.links = null;
        go("linking");
        return;
      }

      case "linking": {
        const left =
          stillLinking(gl, r.linking) > 0 ||
          (!r.counted && hasLate(r.queue[r.index]));
        if (!left || late) go("draw");
        return;
      }

      case "draw": {
        const section = r.queue[r.index];

        if (r.counted) {
          drawSection(gl, state.scene, section, camera, target);
        } else {
          const near = moving && isNear(section);
          if (moving && !near) return;

          r.draws ??= byMaterial(section);
          const some = r.draws.shift();
          if (some) {
            drawSection(gl, state.scene, section, camera, target, some);
          }
          if (!r.draws.length) r.draws = null;
          else if (near) return;
        }

        const ctx = gl.getContext() as WebGL2RenderingContext;
        r.sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        ctx.flush();
        go("fence");
        return;
      }

      case "fence": {
        const ctx = gl.getContext() as WebGL2RenderingContext;
        const caughtUp =
          !r.sync ||
          ctx.getSyncParameter(r.sync, ctx.SYNC_STATUS) === ctx.SIGNALED;
        if (!caughtUp && !late) return;

        if (r.sync) ctx.deleteSync(r.sync);
        r.sync = null;

        // more of the same section
        if (r.draws) {
          go("draw");
          return;
        }

        // the last thing the count was waiting for
        if (r.counted) {
          r.opened = r.queue[0].name;
          r.quiet = 0;
          report("gpu", 1);
          go("wait");
          return;
        }

        if (++r.index < r.queue.length) go("link");
        else if (r.partial) {
          r.again = true;
          r.quiet = 0;
          go("wait");
        } else go("done");
        return;
      }
    }
  }, 2);

  return null;
}
