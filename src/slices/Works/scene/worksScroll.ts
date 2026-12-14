"use client";

import type Lenis from "lenis";

import { cssVh } from "@/app/helpers/viewport";

/**
 * Where the Works section sits on the page, and therefore how far through the
 * flight the tunnel is.
 *
 * Its own module for ../../About/scene/aboutExit's reasons, and it is the same
 * shape: a page position measured on reflow, turned into a per-frame answer by
 * a subtraction against a scroll the frame loop has already read. Nothing here
 * runs on scroll, and nothing in the frame asks the DOM anything.
 *
 * ── Why the section measures itself instead of taking a `vh` window ────────
 *
 * <ScrollRig />'s windows are absolute: `startVh: 115, endVh: 250` quoted
 * against the page as a whole. That works for the hero, whose height is a
 * number typed in its own class. This section starts wherever the About section
 * happens to end, and the About section's height is a function of how many
 * skills are in Prismic — so an absolute window would need editing every time
 * someone added one, and would be wrong until they did. Measuring the element
 * is the same figure without the standing appointment.
 *
 * The window starts with the section's own scroll: 0 the moment its top
 * reaches the top of the viewport. It runs at the flight's pace, `flightVh` of
 * scroll from 0 to 1, and the section is that long *less the end under the
 * water* (`washVh` in ../scene-core/presets, cut by ../index): its foot
 * reaches the foot of the screen on the frame the wash is whole, short of 1,
 * and the Contact slice laid over its last screen carries the page on from
 * there. So the progress is read against the flight's length rather than the
 * section's height, or cutting the end off would speed the whole flight up.
 * The stretch the section does cover is exactly the one over which it is the
 * only thing on screen, which is what the takeover of the camera needs it to
 * be.
 *
 * `cssVh` and not `innerHeight`, for the reason the helper gives at length: the
 * section's height is written in CSS `vh`, so the travel it leaves has to be
 * measured in CSS `vh` too. On iOS the two are an address bar apart.
 *
 * Module-scoped like its neighbours: there is only ever one Works section.
 */

const state: { el: HTMLElement | null; top: number; height: number } = {
  el: null,
  top: 0,
  height: 0,
};

/**
 * How long the flight is and how much of it the handover takes, both in vh of
 * the section's own scroll: what ../../About/scene/Scene needs to read the
 * flight's progress the way this section does.
 *
 * Published rather than worked out over there, because both depend on how many
 * works Prismic sent and only this section knows that. Until it publishes, the
 * section has not been measured either, so {@link worksProgress} says "not
 * here" and nothing reads them.
 */
const figures = { flightVh: 1, handoverVh: 0, entryT: 0, published: false };

/**
 * Re-read the section's box.
 *
 * `window.scrollY` read beside the rect rather than <ScrollYProvider />'s
 * figure — ../../About/scene/faceSlot's argument: a viewport rect and a scroll
 * only add up to a page position when they are read at the same moment.
 */
export function measureWorks() {
  const el = state.el;

  if (!el) {
    state.height = 0;
    return;
  }

  const rect = el.getBoundingClientRect();
  state.top = rect.top + window.scrollY;
  state.height = rect.height;
}

/**
 * How far through the flight the scroll is — below 0 before the section is
 * reached, above 1 once it is past, and -1 for "nothing measured yet", which
 * reads the same as "not here" everywhere it is used.
 *
 * Deliberately unclamped in between, because the two ends are not the same
 * question as the middle: the tunnel is only drawn, and only takes the camera,
 * while this is inside [0, 1], and the sign is how it knows.
 */
export function worksProgress(scrollY: number) {
  const travel = flightTravel();
  if (travel <= 0) return -1;

  return (scrollY - state.top) / travel;
}

/**
 * The whole flight's scroll in px, 0 until both the section and its figures
 * are in. Not the section's height less a screen: the section stops short of
 * the end of the flight (see the header).
 */
function flightTravel() {
  if (!figures.published || state.height <= 0) return 0;
  return (figures.flightVh / 100) * cssVh();
}

/**
 * The page scroll at which the flight is `progress` of the way through —
 * {@link worksProgress} the other way round, for sending the page to a point
 * along the flight.
 */
export function worksScrollY(progress: number) {
  return state.top + progress * flightTravel();
}

/**
 * A fly-to's length in seconds. It grows with the distance, but by less and
 * less, so the next card over is a short hop and the far end of the tunnel is
 * not a long wait.
 */
const flyDuration = (screens: number) =>
  Math.min(2.4, 0.8 + 0.5 * Math.sqrt(screens));

/** ease in and out: pull away from where the page was, settle on the card */
const flyEase = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/**
 * Fly the page to `progress` along the flight: a scroll, so the tunnel plays
 * through on the way exactly as if it had been scrolled by hand. What the HUD's
 * ticks and the posters on the wall both do when clicked.
 *
 * Through Lenis, not `window.scrollTo`, because Lenis owns the scroll: a
 * native scroll would be overwritten on its next frame. A wheel or a finger
 * during the flight takes over from it, as it does from any Lenis scroll.
 *
 * `onArrive` runs once the page is there, and only if the flight got there
 * itself: a wheel, a finger or another fly-to taking over from it replaces
 * Lenis's callbacks, so it never runs.
 *
 * `force` flies while Lenis is stopped — which is how ./WorksDetail holds the
 * page still under a work it is flying to — and `immediate` jumps.
 */
export function flyToWorks(
  lenis: Lenis | undefined,
  progress: number,
  onArrive?: () => void,
  { force = false, immediate = false } = {},
) {
  // Onto the moment itself, so the HUD's cursor stops on the mark for it. A
  // couple of pixels past, because that is the exact moment the count turns
  // over, and a scroll rounded to the device pixel can stop just short of it
  // with the count one behind. Two pixels of a flight thousands long is
  // nothing on the rail.
  const y = Math.ceil(worksScrollY(progress)) + 2;
  flyPageTo(lenis, y, onArrive, { force, immediate });
}

/**
 * Fly the page to scroll `y`, the way {@link flyToWorks} does — the same
 * length and easing, so the nav's jumps between sections feel like the HUD's
 * hops along the tunnel. Reduced motion jumps.
 *
 * Any Lenis, not only the page's: an open work's panel flies with it too (its
 * scroll rail). The distance is read off the Lenis given, which for the page's
 * is `window.scrollY`.
 */
export function flyPageTo(
  lenis: Lenis | undefined,
  y: number,
  onArrive?: () => void,
  { force = false, immediate = false } = {},
) {
  if (!lenis) return;

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  lenis.scrollTo(y, {
    duration: flyDuration(Math.abs(y - lenis.actualScroll) / innerHeight),
    easing: flyEase,
    immediate: still || immediate,
    force,
    onComplete: onArrive,
  });
}

/** Hands the flight's figures over — see {@link figures}. */
export function publishWorksFlight(
  flightVh: number,
  handoverVh: number,
  entryT: number,
) {
  figures.flightVh = Math.max(1, flightVh);
  figures.handoverVh = Math.max(0, handoverVh);
  figures.entryT = Math.max(0, entryT);
  figures.published = true;
}

/** how long the flight is, in vh of scroll — see {@link figures} */
export function worksFlightVh() {
  return figures.flightVh;
}

/** how much of the flight the handover takes, in vh — see {@link figures} */
export function worksHandoverVh() {
  return figures.handoverVh;
}

/**
 * How far past the HUD's zero the nav's "Works" lands, in vh of scroll. At the
 * zero itself the wall title is only just up, sitting on the foot of the
 * screen behind the nav; this much further carries it up to about the middle.
 */
const ENTRY_LEAD_VH = 30;

/**
 * Where the nav's "Works" lands, as section progress: {@link ENTRY_LEAD_VH}
 * past the HUD's zero, where the wall starts to curl — see ./hud's `revealT`.
 */
export function worksEntry() {
  return figures.entryT + ENTRY_LEAD_VH / figures.flightVh;
}

/** Hands the section over: <Works /> calls it with the element on mount. */
export function publishWorks(el: HTMLElement | null) {
  state.el = el;
  measureWorks();
}
