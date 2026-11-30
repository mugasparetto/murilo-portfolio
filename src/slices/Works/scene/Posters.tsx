"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import { setPageCursor } from "@/app/helpers/cursor";

import { posterSpans, TUNNEL } from "../scene-core/presets";
import { tunnelResources } from "../scene-core/resources";
import { flight } from "./flight";
import {
  posterActions,
  posterFocus,
  posterTitle,
  posterView,
} from "./posterDom";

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
 * ── Drawn after the post chain ────────────────────────────────────────────
 *
 * In the scene, a poster would be graded with the rest of the frame: the bloom
 * puts a halo round any white in it, the vignette takes half its brightness at
 * the side of the screen, which is where a wall poster is, and the grain goes
 * over the picture. So the posters are a scene of their own, drawn at priority
 * 1.5, after <EffectComposer /> has put the finished frame on the screen at 1
 * and before <ParallaxRig /> moves the camera off the flight at 10. They are
 * drawn over that frame as they are, the image's own colours, against the
 * shell's depth so a wall in front still hides them.
 *
 * ── What goes with them ───────────────────────────────────────────────────
 *
 * Pointed at, a poster shows a white border and its two buttons, live site
 * and view project. The border is in the poster's shader. The buttons are
 * markup (see ./WorksPosters), placed here every frame on the poster's
 * middle. Which poster is pointed at is worked out here too, by testing the
 * pointer against the posters each frame — not only when it moves, because
 * the posters move under a still pointer as the page scrolls. Clicking a
 * poster follows its view link. On a touch screen there is nothing to point
 * with, so a tap picks a poster and shows its buttons, and a second tap on it
 * opens it. A button with the keyboard's focus shows its poster the same way.
 *
 * And the work's name, in the middle of the tunnel: the one pointed at, or
 * failing that, the one the flight has up (see `posterSpans` in
 * ../scene-core/presets).
 *
 * Runs its logic at 0.6, after <Scene /> has placed the camera at 0.5, so the
 * buttons are placed against the same camera the frame is drawn with.
 */

/** time constants of the eases, in seconds */
const HOVER_EASE = 0.1;
const READY_EASE = 0.3;

/** how long the pointer can be off a poster before it stops counting as on */
const LEAVE_GRACE = 0.15;

/** the least room kept between a poster's buttons and the screen's edge, px */
const MARGIN = 16;

/** how far round a poster's buttons the pointer still counts as on them, px */
const BUTTON_SLOP = 12;

/**
 * How far into the fog a poster can be and still be pointed at, as a share of
 * the fog's reach. Past this it is too dim to be worth a border.
 */
const PICK_REACH = 0.7;

/** the site's border, in CSS px — see the poster shader */
const BORDER_PX = 2;

/** what a link, a field or a button looks like to the pointer */
const INTERACTIVE = "a, button, input, select, textarea, label, [role='button']";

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
        // Drawn straight over the finished frame, which is already in display
        // space, so the bytes go to the screen as they are.
        tex.colorSpace = THREE.NoColorSpace;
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

/** `out` set to the crop that fills a poster of `aspect` with the image */
function cover(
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

type Box = { x: number; y: number; w: number; h: number };

export default function Posters({
  radial,
  count,
  images,
}: {
  radial: number;
  count: number;
  images: (string | null)[];
}) {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);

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
    /** whether the last press was a finger */
    touch: false,
    /** a tap still to be tested against the posters, in client px */
    tap: null as { x: number; y: number } | null,
  });

  /** what the frame loop has decided and written, so it writes only changes */
  const ui = useRef({
    /** the poster under the pointer, and when it last was */
    hovered: -1,
    hoveredAt: 0,
    /** the poster a tap picked */
    selected: -1,
    /** the one showing its border and buttons */
    active: -1,
    cursor: false,
    title: -1,
    ready: [] as number[],
    hover: [] as number[],
    shown: [] as boolean[],
    on: [] as boolean[],
    box: [] as Box[],
    placed: [] as string[],
  });

  // ── The pictures ──────────────────────────────────────────────────────
  useEffect(() => {
    const live = tunnelResources(radial, count);
    if (!live) return;

    let alive = true;
    const anisotropy = gl.capabilities.getMaxAnisotropy();

    live.posterMats.forEach((mat, i) => {
      const url = images[i];
      if (!url) return;

      loadTexture(url, anisotropy).then(
        (tex) => {
          if (!alive) return;

          mat.uniforms.uMap.value = tex;
          cover(
            tex.image as { width: number; height: number },
            live.build.patches[i].aspect,
            mat.uniforms.uCrop.value,
          );
          ui.current.ready[i] = 1;
        },
        () => {},
      );
    });

    return () => {
      alive = false;
    };
  }, [radial, count, images, gl]);

  // ── The pointer ───────────────────────────────────────────────────────
  useEffect(() => {
    const p = pointer.current;
    const state = ui.current;

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;

      p.x = e.clientX;
      p.y = e.clientY;
      p.in = true;

      const t = e.target instanceof Element ? e.target : null;
      p.blocked =
        !!t?.closest(INTERACTIVE) && !t.closest("[data-poster-actions]");
    };

    const onLeave = () => {
      p.in = false;
    };

    const onDown = (e: PointerEvent) => {
      p.touch = e.pointerType === "touch";
    };

    const onClick = (e: MouseEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest(INTERACTIVE)) return;

      // A tap waits for the frame loop, which is the only place the flight's
      // camera can be tested against: by now <ParallaxRig /> has put it back
      // on the rest of the page. The mouse has its answer already.
      if (p.touch) {
        p.tap = { x: e.clientX, y: e.clientY };
        return;
      }

      if (state.hovered >= 0) posterView(state.hovered)?.click();
    };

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
  }, []);

  useFrame((state, delta) => {
    const live = tunnelResources(radial, count);
    if (!live) return;

    const { posterMats, posterMeshes, build } = live;
    const n = posterMeshes.length;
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
      for (let i = 0; i < n; i++) show(i, false, false);
      setTitle(-1);
      setCursor(false);
      u.hovered = u.selected = u.active = -1;
      p.tap = null;
      return;
    }

    const camera = state.camera as THREE.PerspectiveCamera;
    const reach = TUNNEL.fogFar * TUNNEL.scale;
    const near = TUNNEL.fogNear * TUNNEL.scale * 0.1;

    scratch.fwd.set(0, 0, -1).transformDirection(camera.matrixWorld);

    /** the poster under a point on the screen, nearest first, or -1 */
    const pick = (x: number, y: number) => {
      scratch.ndc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
      scratch.raycaster.setFromCamera(scratch.ndc, camera);

      const hits = scratch.raycaster.intersectObjects(posterMeshes, false);
      for (const hit of hits) {
        if (hit.distance < reach * PICK_REACH) {
          return hit.object.userData.poster as number;
        }
      }
      return -1;
    };

    // ── What is pointed at ──────────────────────────────────────────────
    //
    // On a poster's buttons counts as on the poster, so the pointer can go
    // from one to the other without the buttons going. They are only ever
    // on screen for the poster that is active, so that is the one to test.
    let under = -1;

    if (p.in && !p.blocked) {
      const box = u.active >= 0 ? u.box[u.active] : undefined;
      const onButtons =
        box !== undefined &&
        u.shown[u.active] &&
        p.x >= box.x - BUTTON_SLOP &&
        p.x <= box.x + box.w + BUTTON_SLOP &&
        p.y >= box.y - BUTTON_SLOP &&
        p.y <= box.y + box.h + BUTTON_SLOP;

      under = onButtons ? u.active : pick(p.x, p.y);
    }

    const now = state.clock.elapsedTime;
    if (under >= 0) {
      u.hovered = under;
      u.hoveredAt = now;
    } else if (now - u.hoveredAt > LEAVE_GRACE) {
      u.hovered = -1;
    }

    if (p.tap) {
      const hit = pick(p.tap.x, p.tap.y);
      p.tap = null;

      if (hit >= 0 && hit === u.selected) posterView(hit)?.click();
      else u.selected = hit;
    }

    const focused = posterFocus.index < n ? posterFocus.index : -1;
    const active =
      u.hovered >= 0 ? u.hovered : focused >= 0 ? focused : u.selected;
    u.active = active;

    setCursor(under >= 0 && under === u.hovered && !p.blocked);

    // ── The posters, and their buttons ──────────────────────────────────
    const ratio = gl.getPixelRatio();
    const fade = 1 - flight.submersion;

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
      const hover = approach(u.hover[i], i === active ? 1 : 0, dt, HOVER_EASE);
      u.hover[i] = hover;

      mat.uniforms.uReady.value = ready;
      mat.uniforms.uHover.value = hover;
      mat.uniforms.uOpacity.value = fade;
      mat.uniforms.uBorder.value = BORDER_PX * ratio;

      // The buttons go on the poster's middle, kept on the screen. Not at all
      // while the middle is behind the camera, or so far into the fog it is
      // not worth pointing at.
      const depth = scratch.p
        .copy(patch.centre)
        .sub(camera.position)
        .dot(scratch.fwd);

      const shown = depth > near && depth < reach * PICK_REACH;
      show(i, shown, shown && i === active);

      if (!shown) {
        if (i === u.selected) u.selected = -1;
        continue;
      }

      const el = posterActions(i);
      if (!el) continue;

      scratch.p.copy(patch.centre).project(camera);

      const box = (u.box[i] ??= { x: 0, y: 0, w: 0, h: 0 });
      // read once it is on screen, which is the first time it has a size
      if (box.w === 0) {
        box.w = el.offsetWidth;
        box.h = el.offsetHeight;
      }

      const cx = (scratch.p.x * 0.5 + 0.5) * size.width;
      const cy = (-scratch.p.y * 0.5 + 0.5) * size.height;
      box.x = Math.min(
        Math.max(cx - box.w / 2, MARGIN),
        size.width - box.w - MARGIN,
      );
      box.y = Math.min(
        Math.max(cy - box.h / 2, MARGIN),
        size.height - box.h - MARGIN,
      );

      const placed = `translate3d(${box.x.toFixed(1)}px,${box.y.toFixed(1)}px,0)`;
      if (u.placed[i] !== placed) {
        el.style.transform = placed;
        u.placed[i] = placed;
      }
    }

    // ── The name in the middle ──────────────────────────────────────────
    //
    // The one pointed at, or else the one the flight has up — see
    // `posterSpans` in ../scene-core/presets, which the HUD counts by too.
    let title = active;

    if (title < 0) {
      const spans = posterSpans(count);
      for (let i = 0; i + 1 < spans.length; i++) {
        if (flight.s >= spans[i] && flight.s < spans[i + 1]) {
          title = i;
          break;
        }
      }
    }

    setTitle(title);
  }, 0.6);

  // ── The pass ──────────────────────────────────────────────────────────
  useFrame((state) => {
    const live = tunnelResources(radial, count);
    if (!live || !flight.active || live.posterMeshes.length === 0) return;

    // Nothing to draw unless a poster is within the fog's reach.
    const reach = TUNNEL.fogFar * TUNNEL.scale;
    const near = live.build.patches.some(
      (patch) => patch.to > flight.s - reach && patch.from < flight.s + reach,
    );
    if (!near) return;

    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.setRenderTarget(null);
    gl.clearDepth();
    gl.render(live.posterScene, state.camera);
    gl.autoClear = auto;
  }, 1.5);

  return null;
}
