"use client";

import { useEffect, useRef } from "react";
import { useLenis } from "lenis/react";

import { useDoorForm } from "@/slices/Hero/scene/doorStretch";
import { paper, useDetail } from "@/slices/Works/scene/workDetail";

import { groundOpen, lateHolds } from "./gpuHold";
import {
  intro,
  introUniforms,
  onDoorDrawn,
  onNoCanvas,
  restIntro,
  setIntroPhase,
} from "./intro";
import {
  assetsSettled,
  loadMovedAt,
  loadProgress,
  loadReady,
  report,
} from "./loadProgress";
import { createReveal, type Reveal } from "./reveal";
import { FOLLOW, GIVE_UP_MS, NEARLY, STALLED_MS } from "./weights";

/**
 * Runs the intro once the app is up: see ./intro for the sequence.
 *
 * Takes over from the inline head script (./headScript), which held the page,
 * picked the mode and started the count, and from <IntroShell />'s first paint:
 *
 * - holds the scroll (Lenis here; the native scroll is held by globals.css
 *   under `data-intro-hold`) until the reveal starts;
 * - hands the door over: once the canvas has drawn its outline under the HTML
 *   one, the HTML one fades;
 * - carries the count on from where the head script had it, and fills the door
 *   to it;
 * - starts the reveal once both are at 100, or once the page has waited long
 *   enough ({@link STALLED_MS}, {@link GIVE_UP_MS}), or at once if there turns
 *   out to be no canvas to wait for;
 * - takes it all down at the end, and in every other way out (an unmount
 *   mid-way, Fast Refresh), so the page is never left held.
 *
 * A page that opens down the Works tunnel has no door in any of that: only the
 * count, over a tunnel that comes together behind it.
 *
 * Its own frame loop runs only until the reveal starts. Nothing here renders.
 */

/** frames between the canvas drawing its outline and the HTML one going */
const HANDOVER_FRAMES = 2;

/**
 * The most the door fills per second, while it catches up with the count, and
 * the seconds its light takes to come up on the ground, once there is a ground.
 */
const POUR = 1.6;
const LIGHT_UP = 0.5;

/** The shown count, one frame on, towards `target`: see {@link FOLLOW}. */
function follow(shown: number, target: number, dt: number) {
  if (target <= shown) return shown;
  const step = (target - shown) * (1 - Math.exp(-dt * FOLLOW.ease));
  const held = Math.max(FOLLOW.min * dt, Math.min(FOLLOW.max * dt, step));
  return Math.min(target, shown + held);
}

/**
 * Whether the tunnel is as it will be left: the work at the page's address open
 * and settled, or the contact's figure in, for a page put back down there.
 */
function tunnelSettled() {
  if (intro.at === "contact") {
    for (const hold of lateHolds()) if (hold.name === "contact") return false;
    return assetsSettled();
  }
  const { held, shown } = useDetail.getState();
  return !held || (shown >= 0 && paper.t === paper.to);
}

export default function IntroController() {
  const lenis = useLenis();
  const lenisRef = useRef(lenis);

  useEffect(() => {
    lenisRef.current = lenis;
    // held for as long as the page is
    if (lenis && intro.phase === "load") lenis.stop();
  }, [lenis]);

  useEffect(() => {
    // the app is up, which is the first thing the count waits for
    report("js", 1);
    const head = window.__intro;
    if (head) {
      head.claimed = true;
      head.stop?.();
    }

    // no intro, or one an unmount has already ended
    if (intro.phase !== "load") return;

    const root = document.documentElement;
    const shell = document.getElementById("intro");
    const count = shell?.querySelector(".intro-count");
    const door = intro.mode === "hero";

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    introUniforms.uSlosh.value = still ? 0 : 1;

    const startedAt = performance.now();
    let last = startedAt;
    let raf = 0;
    let reveal: Reveal | null = null;
    // there is nothing to hand over without a door
    let handed = !door;

    // painted from here on, though not to be seen: see `data-intro-paint` in
    // globals.css
    const held = document.querySelectorAll<HTMLElement>(
      "main, [data-intro-hide]",
    );
    held.forEach((el) => (el.inert = true));
    root.setAttribute("data-intro-paint", "");

    let shown = head?.shown ?? 0;
    let written = -1;
    let filled = 0;
    let lit = 0;

    // the canvas has drawn the door: a frame or two for that frame to reach
    // the screen, then the HTML outline over it can go
    let handover = 0;
    const offDrawn = onDoorDrawn(() => {
      let frames = HANDOVER_FRAMES;
      const wait = () => {
        if (--frames > 0) {
          handover = requestAnimationFrame(wait);
          return;
        }
        handed = true;
        shell?.setAttribute("data-handed", "");
      };
      handover = requestAnimationFrame(wait);
    });

    /** the count, as text and for a screen reader, when it has changed */
    const write = () => {
      // 100 is only ever 100: float dust below it would show 99
      const n = shown >= 1 ? 100 : Math.floor(shown * 100);
      if (n === written) return;
      written = n;
      if (count) count.textContent = String(n).padStart(3, "0");
      shell?.setAttribute("aria-valuenow", String(n));
    };

    /**
     * Puts the page back where it was left, if the browser could not. It tries
     * before the app is up, when the phone layout's sections are still their
     * shorter selves, and a page left near its foot lands short of it.
     */
    let away = intro.at !== "";
    const putBack = () => {
      const l = lenisRef.current;
      if (!l || l.limit < intro.y - 1) return;
      away = false;
      if (window.scrollY < intro.y - 1) {
        l.scrollTo(intro.y, { immediate: true, force: true });
      }
    };

    /** lets the page go: the scroll, the UI, the pointer's sway */
    const release = () => {
      root.removeAttribute("data-intro-hold");
      root.removeAttribute("data-intro-paint");
      held.forEach((el) => (el.inert = false));
      intro.sway = 1;

      // unless something else is holding it
      const l = lenisRef.current;
      if (l && !useDoorForm.getState().open && !useDetail.getState().held) {
        l.start();
      }
    };

    const finish = () => {
      restIntro();
      setIntroPhase("done");
      root.removeAttribute("data-intro");
      root.removeAttribute("data-intro-ui");
    };

    const start = () => {
      if (intro.phase !== "load") return;
      cancelAnimationFrame(raf);
      shell?.setAttribute("data-leaving", "");
      setIntroPhase("reveal");
      // the hero is put where it comes in from before the page is let go
      reveal = createReveal(finish);
      release();
      reveal.play();
    };

    const tick = (now: number) => {
      // a frame that was held up doesn't make the count leap
      const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1);
      last = now;

      if (away) putBack();

      // 100 only once there is a door on the canvas to fill to it
      const ready = handed && loadReady() && (door || tunnelSettled());
      shown = follow(shown, ready ? 1 : Math.min(loadProgress(), NEARLY), dt);
      write();

      if (!door) filled = shown;
      else if (handed) {
        filled = Math.min(shown, filled + POUR * dt);
        introUniforms.uDrain.value = 1 - filled;
        if (groundOpen()) lit = Math.min(1, lit + dt / LIGHT_UP);
        intro.light = filled * lit;
      }

      const waited = now - startedAt;
      const stalled = now - Math.max(loadMovedAt(), startedAt) > STALLED_MS;
      if ((shown >= 1 && filled >= 1) || stalled || waited > GIVE_UP_MS) {
        start();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);

    // a page with no tunnel in it: not found, or the slice simulator
    if (!door && !document.getElementById("works")) start();
    const offNoCanvas = onNoCanvas(start);

    return () => {
      offNoCanvas();
      offDrawn();
      cancelAnimationFrame(raf);
      cancelAnimationFrame(handover);
      // unmounted mid-way (Fast Refresh): never leave the page held, nor
      // anything part of the way in
      reveal?.finish();
      if (intro.phase !== "done") {
        release();
        finish();
      }
    };
  }, []);

  return null;
}
