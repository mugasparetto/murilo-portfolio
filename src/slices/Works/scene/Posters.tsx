"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import { setPageCursor } from "@/app/helpers/cursor";
import { INTERACTIVE } from "@/app/helpers/press";
import { afterLoad, intro } from "@/app/loading/intro";
import { report } from "@/app/loading/loadProgress";

import { flightDistance, posterSpans, TUNNEL } from "../scene-core/presets";
import { posterOnScreen, tunnelResources } from "../scene-core/resources";
import { flight } from "./flight";
import { useCompactFlight } from "./flightPace";
import {
  posterActions,
  posterFocus,
  posterTitle,
  posterView,
} from "./posterDom";
import { opening, paper, useDetail } from "./workDetail";
import type { WorkImages } from "./works";
import { worksProgress } from "./worksScroll";

/**
 * The works, as posters on the tunnel's wall.
 *
 * Each one is the cells of wall it hangs on, drawn again with the work's image
 * on them (see `buildPatches` in ../scene-core/geometry), so it bends with the
 * tube and its edges are the grid's own lines. Geometry rather than markup
 * because of that: a DOM element is flat, and a flat poster across curved
 * cells either leaves the wall's ring showing past its edge or overhangs the
 * columns. It also goes into the fog with the wall and is hidden by it round
 * a corner, which markup cannot be.
 *
 * ── Graded with the frame ─────────────────────────────────────────────────
 *
 * The meshes hang in the tunnel's own group (<Scene /> mounts
 * `posterGroup`), so <EffectComposer /> draws them with everything else and
 * they get the whole grade: the grain, the vignette, and the bloom on any
 * white in the picture. They used to be a pass of their own after the
 * composer, which kept them clean but made them the one thing in the frame
 * without grain, so they looked pasted on.
 *
 * ── What goes with them ───────────────────────────────────────────────────
 *
 * A work hangs two posters — one on a wall, one on the ceiling or the floor —
 * and everything below is by work, not by poster: pointing at either lights
 * both.
 *
 * The posters are black and white until pointed at. Pointed at, a work's
 * posters come up in colour with a glowing white border (see `GLOW`), which
 * is in their shader.
 * Which work is pointed at is worked out here, by testing the pointer against
 * the posters each frame — not only when it moves, because the posters move
 * under a still pointer as the page scrolls. Clicking a poster follows its
 * work's view link, which opens the work in the tunnel (see ./WorksDetail):
 * the work that is up opens where it is, any other is flown to first, as its
 * tick in the HUD does. On a touch screen a tap does the same: one tap on
 * either of a work's posters opens it. The pointer on a work's buttons, or the
 * keyboard's focus in them, shows its posters the same way. Below `lg`, with
 * nothing pointed at, the work that is up shows its poster lit, border and
 * glow. While a work is open, or on its way, none of this runs: the
 * poster is off the wall and the rest of the tunnel is scenery.
 *
 * And the work that is up in the middle of the tunnel — its name, year and
 * buttons (see ./WorksPosters): only ever the one the flight has up (see
 * `posterSpans` in ../scene-core/presets). Pointing at a poster does not
 * change it.
 *
 * Runs its logic at 0.6, after <Scene /> has placed the camera at 0.5, so the
 * posters are tested against the same camera the frame is drawn with.
 */

/** time constants of the eases, in seconds */
const HOVER_EASE = 0.1;
const READY_EASE = 0.3;

/** how long the pointer can be off a poster before it stops counting as on */
const LEAVE_GRACE = 0.15;

/**
 * How far into the fog a poster can be and still be pointed at, as a share of
 * the fog's reach. Past this it is too dim to be worth a border.
 */
const PICK_REACH = 0.7;

/** the site's border, in CSS px — see the poster shader */
const BORDER_PX = 1;

/**
 * A pointed-at poster's glow — see the poster shader. `border` is how much
 * brighter than white the border is drawn: the bloom's threshold is 0.8, so
 * anything over 1 spreads, and the further over, the wider and brighter the
 * halo. `inner` is the white laid just inside the border at its strongest,
 * and `px` how far in that falls off, in CSS px.
 */
const GLOW = { border: 4, inner: 0.05, px: 18 };

/**
 * The images, by URL, kept for the life of the page like the rest of the
 * section's resources — see ../scene-core/resources. Two works with the same
 * picture share one texture.
 */
const textures = new Map<string, Promise<THREE.Texture>>();

function loadTexture(url: string, anisotropy: number) {
  const hit = textures.get(url);
  if (hit) return hit;

  const next = new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().setCrossOrigin("anonymous").load(
      url,
      (tex) => {
        // Drawn into the composer's linear buffer, which is encoded for the
        // screen only at the end of the chain: sampled as sRGB, so the GPU
        // decodes it on the way in.
        tex.colorSpace = THREE.SRGBColorSpace;
        // a wall poster is only ever seen at a slant
        tex.anisotropy = anisotropy;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject,
    );
  });

  // a failed load can be tried again by the next mount
  next.catch(() => textures.delete(url));
  textures.set(url, next);
  return next;
}

/**
 * The work a page that opens down the tunnel opens on, whose pictures its count
 * waits for: the one at its address, or the one that was up where the browser
 * is putting it back. -1 for a page that opens anywhere else.
 */
function openingWork(count: number, compact: boolean) {
  if (intro.mode !== "tunnel" || intro.phase !== "load") return -1;
  if (opening.work >= 0) return opening.work;
  if (intro.at !== "tunnel" || count === 0) return -1;

  const t = Math.min(1, Math.max(0, worksProgress(intro.y)));
  const s = flightDistance(count, t, compact);
  const spans = posterSpans(count);
  let work = 0;
  while (work < count - 1 && s >= spans[work + 1]) work++;
  return work;
}

/** `out` set to the crop that fills a poster of `aspect` with the image */
export function cover(
  image: { width: number; height: number },
  aspect: number,
  out: THREE.Vector4,
) {
  const ratio = image.width / Math.max(1, image.height);

  if (ratio > aspect) {
    const k = aspect / ratio;
    out.set((1 - k) / 2, 0, k, 1);
  } else {
    const k = ratio / aspect;
    out.set(0, (1 - k) / 2, 1, k);
  }
}

/** an ease towards `to` with time constant `tc`, over `dt` seconds */
const approach = (from: number, to: number, dt: number, tc: number) =>
  from + (to - from) * (1 - Math.exp(-dt / tc));

export default function Posters({
  radial,
  count,
  images,
}: {
  radial: number;
  count: number;
  images: readonly WorkImages[];
}) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const compact = useCompactFlight();

  /** what a click on a work's poster does — set by the pointer's effect */
  const goRef = useRef<(work: number) => void>(() => {});

  const scratch = useMemo(
    () => ({
      raycaster: new THREE.Raycaster(),
      ndc: new THREE.Vector2(),
      p: new THREE.Vector3(),
      fwd: new THREE.Vector3(),
    }),
    [],
  );

  /** the pointer, as the window last reported it */
  const pointer = useRef({
    x: 0,
    y: 0,
    /** a mouse or a pen, over the page */
    in: false,
    /** over a link or a button that is not a poster's */
    blocked: false,
    /** the work whose buttons it is over, or -1 */
    over: -1,
    /** whether the last press was a finger */
    touch: false,
    /** a tap still to be tested against the posters, in client px */
    tap: null as { x: number; y: number } | null,
  });

  /**
   * What the frame loop has decided and written, so it writes only changes.
   * `hovered`, `selected` and `active` are works; `ready` and `hover` are per
   * poster, and `shown` and `on` per work's buttons.
   */
  const ui = useRef({
    /** the work under the pointer, and when it last was */
    hovered: -1,
    hoveredAt: 0,
    /** the work a tap picked */
    selected: -1,
    /** the one whose posters show their border */
    active: -1,
    cursor: false,
    title: -1,
    ready: [] as number[],
    hover: [] as number[],
    /** what has been written to the buttons */
    shown: [] as boolean[],
    on: [] as boolean[],
  });

  // ── The pictures ──────────────────────────────────────────────────────
  useEffect(() => {
    const live = tunnelResources(radial, count, compact);
    if (!live) return;

    let alive = true;
    const anisotropy = gl.capabilities.getMaxAnisotropy();

    const hang = (i: number) => {
      const mat = live.posterMats[i];
      const patch = live.build.patches[i];
      const pics = images[patch.work];
      // a work without a picture for this poster hangs its first again
      const url = pics?.[patch.image] ?? pics?.[0];
      if (!url) return;

      return loadTexture(url, anisotropy).then(
        (tex) => {
          if (!alive) return;

          mat.uniforms.uMap.value = tex;
          cover(
            tex.image as { width: number; height: number },
            patch.aspect,
            mat.uniforms.uCrop.value,
          );
          ui.current.ready[i] = 1;
        },
        () => {},
      );
    };

    // only what this screen hangs — a phone never fetches the walls'
    const all = live.build.patches
      .map((_, i) => i)
      .filter((i) => posterOnScreen(live.build.patches[i], compact));

    // The work the page opens on first, and the count waits for it. The rest
    // after it, or after the hero where that is what the page opens on.
    const work = openingWork(count, compact);
    const first = all.filter((i) => live.build.patches[i].work === work);
    const rest = all.filter((i) => !first.includes(i));

    let hung = 0;
    if (!first.length) report("posters", 1);
    const opened = first.map(async (i) => {
      await hang(i);
      report("posters", ++hung / first.length);
    });

    void (first.length ? Promise.all(opened) : afterLoad()).then(() => {
      if (alive) rest.forEach(hang);
    });

    return () => {
      alive = false;
    };
  }, [radial, count, images, gl, compact]);

  // ── The pointer ───────────────────────────────────────────────────────
  useEffect(() => {
    const p = pointer.current;
    const state = ui.current;

    /**
     * A click on a work's poster: its view link, which opens it in the tunnel
     * — where it is if it is the one up, after a flight to it if not.
     */
    const go = (work: number) => {
      posterView(work)?.click();
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;

      p.x = e.clientX;
      p.y = e.clientY;
      p.in = true;

      const t = e.target instanceof Element ? e.target : null;
      const actions = t?.closest("[data-poster-actions]");
      p.over = actions
        ? Number(actions.getAttribute("data-poster-actions"))
        : -1;
      p.blocked = !!t?.closest(INTERACTIVE) && !actions;
    };

    const onLeave = () => {
      p.in = false;
    };

    /**
     * The work a mouse press began on, or -1. A press and a release over
     * different things still make a `click` (on their common ancestor), so a
     * press on the tunnel dragged onto a poster would open it: only a press
     * and a release on the same work's poster do.
     */
    let pressed = -1;

    const onDown = (e: PointerEvent) => {
      p.touch = e.pointerType === "touch";
      if (e.isPrimary) pressed = p.touch ? -1 : state.hovered;
    };

    const onClick = (e: MouseEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest(INTERACTIVE)) return;
      if (useDetail.getState().held) return;

      // A tap waits for the frame loop, which is the only place the flight's
      // camera can be tested against: by now <ParallaxRig /> has put it back
      // on the rest of the page. The mouse has its answer already.
      if (p.touch) {
        p.tap = { x: e.clientX, y: e.clientY };
        return;
      }

      const from = pressed;
      pressed = -1;
      if (state.hovered >= 0 && state.hovered === from) go(state.hovered);
    };

    goRef.current = go;

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("click", onClick);
    window.addEventListener("blur", onLeave);
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("click", onClick);
      window.removeEventListener("blur", onLeave);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (state.cursor) {
        setPageCursor("default");
        state.cursor = false;
      }
    };
  }, [count]);

  useFrame((state, delta) => {
    const live = tunnelResources(radial, count, compact);
    if (!live) return;

    const { posterMats, posterMeshes, build } = live;
    /** posters, and works */
    const n = posterMeshes.length;
    const works = count;
    const u = ui.current;
    const p = pointer.current;
    const dt = Math.min(0.1, delta);

    // Only on a change of its own: the face and the hero's model hold opinions
    // about the cursor too, and assert them from their own handlers.
    const setCursor = (on: boolean) => {
      if (u.cursor === on) return;
      setPageCursor(on ? "pointer" : "default");
      u.cursor = on;
    };

    const setTitle = (index: number) => {
      if (u.title === index) return;
      // the one going drops out of the bottom as the next drops in from the top
      const out = posterTitle(u.title);
      out?.removeAttribute("data-on");
      out?.setAttribute("data-out", "");
      const next = posterTitle(index);
      next?.removeAttribute("data-out");
      next?.setAttribute("data-on", "");
      u.title = index;
    };

    const show = (i: number, shown: boolean, on: boolean) => {
      const el = posterActions(i);
      if (!el) return;

      if (u.shown[i] !== shown) {
        el.toggleAttribute("data-shown", shown);
        u.shown[i] = shown;
      }
      if (u.on[i] !== on) {
        el.toggleAttribute("data-on", on);
        u.on[i] = on;
      }
    };

    if (!flight.active || flight.submersion > 0.5) {
      for (let i = 0; i < works; i++) show(i, false, false);
      setTitle(-1);
      setCursor(false);
      u.hovered = u.selected = u.active = -1;
      p.tap = null;
      return;
    }

    // A work open, or on its way: nothing is pointed at, and its buttons step
    // back for the panel's.
    const held = useDetail.getState().held || paper.work >= 0;

    const camera = state.camera as THREE.PerspectiveCamera;
    const reach = TUNNEL.fogFar * TUNNEL.scale;
    const near = TUNNEL.fogNear * TUNNEL.scale * 0.1;

    scratch.fwd.set(0, 0, -1).transformDirection(camera.matrixWorld);

    /** the work whose poster is under a point on the screen, nearest first, or -1 */
    const pick = (x: number, y: number) => {
      scratch.ndc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
      scratch.raycaster.setFromCamera(scratch.ndc, camera);

      const hits = scratch.raycaster.intersectObjects(posterMeshes, false);
      for (const hit of hits) {
        // the raycaster tests hidden meshes too: the other screen's posters
        if (!hit.object.visible) continue;
        if (hit.distance < reach * PICK_REACH) {
          return hit.object.userData.poster as number;
        }
      }
      return -1;
    };

    // ── What is pointed at ──────────────────────────────────────────────
    //
    // On a work's buttons counts as on its poster. They only take the pointer
    // while their work is up, but a pointer that has not moved since may
    // still be reported over them, so only while they are.
    let under = -1;

    if (held) {
      u.hovered = -1;
      u.selected = -1;
      p.tap = null;
    } else if (p.in && !p.blocked) {
      under = p.over >= 0 && u.on[p.over] ? p.over : pick(p.x, p.y);
    }

    const now = state.clock.elapsedTime;
    if (under >= 0) {
      u.hovered = under;
      u.hoveredAt = now;
    } else if (now - u.hoveredAt > LEAVE_GRACE) {
      u.hovered = -1;
    }

    // ── The work that is up ─────────────────────────────────────────────
    //
    // Only ever the one the flight has up — see `posterSpans` in
    // ../scene-core/presets, which the HUD counts by too. Pointing at a
    // poster lights its border and nothing else.
    let title = -1;
    const spans = posterSpans(count);
    for (let i = 0; i + 1 < spans.length; i++) {
      if (flight.s >= spans[i] && flight.s < spans[i + 1]) {
        title = i;
        break;
      }
    }

    setTitle(title);

    // One tap opens: the work that is up where it is, any other after a
    // flight there, lit on the way.
    if (p.tap) {
      const hit = pick(p.tap.x, p.tap.y);
      p.tap = null;

      u.selected = hit;
      if (hit >= 0) goRef.current(hit);
    }

    const focused = posterFocus.index < works ? posterFocus.index : -1;
    const active =
      u.hovered >= 0
        ? u.hovered
        : focused >= 0
          ? focused
          : u.selected >= 0
            ? u.selected
            : compact
              ? title
              : -1;
    u.active = active;

    setCursor(under >= 0 && under === u.hovered && !p.blocked);

    // ── The posters, and their buttons ──────────────────────────────────
    const ratio = gl.getPixelRatio();
    const fade = 1 - flight.submersion;

    /** whether any of the picked work's posters is still worth pointing at */
    let selectedInView = false;

    for (let i = 0; i < n; i++) {
      const mat = posterMats[i];
      const patch = build.patches[i];

      u.ready[i] ??= 0;
      u.hover[i] ??= 0;

      const ready = approach(
        mat.uniforms.uReady.value,
        u.ready[i],
        dt,
        READY_EASE,
      );
      const hover = approach(
        u.hover[i],
        patch.work === active ? 1 : 0,
        dt,
        HOVER_EASE,
      );
      u.hover[i] = hover;

      mat.uniforms.uReady.value = ready;
      mat.uniforms.uHover.value = hover;
      mat.uniforms.uOpacity.value = fade;
      mat.uniforms.uBorder.value = BORDER_PX * ratio;
      mat.uniforms.uGlow.value = GLOW.border;
      mat.uniforms.uGlowInner.value = GLOW.inner;
      mat.uniforms.uGlowWidth.value = GLOW.px * ratio;

      if (patch.work === u.selected && posterOnScreen(patch, compact)) {
        const depth = scratch.p
          .copy(patch.centre)
          .sub(camera.position)
          .dot(scratch.fwd);
        if (depth > near && depth < reach * PICK_REACH) selectedInView = true;
      }
    }

    // A tap's pick lets go once the middle of each of its work's posters is
    // behind the camera, or so far into the fog it is not worth pointing at.
    if (!selectedInView) u.selected = -1;

    for (let i = 0; i < works; i++) show(i, i === title, i === title && !held);
  }, 0.6);

  const live = tunnelResources(radial, count, compact);
  if (!live) return null;

  // the meshes outlive this node — see ../scene-core/resources
  return <primitive object={live.posterGroup} dispose={null} />;
}
