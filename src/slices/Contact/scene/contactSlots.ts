"use client";

import { useSyncExternalStore } from "react";
import { publishWashCalm } from "@/slices/Works/scene/washCalm";

/**
 * What the contact section's canvas half (./ContactScene) needs from its DOM
 * half (./ContactContent and ../index): where to draw, whether to, and when to
 * point.
 *
 * ── The boxes ──────────────────────────────────────────────────────────────
 *
 * The things in the section that are drawn in the canvas get a box each, in
 * *page* coordinates:
 *
 * - `figure`: the human stands in it, feet on its bottom edge, head at its
 *   top. It may run on past the section's foot, which clips it: the figure is
 *   cut off by the bottom of the screen from `lg` up, as a portrait is.
 * - `badge`: the hero's circular "available for new projects" is fitted
 *   inside it, from `lg` up (`hidden` below, so no box and no ring).
 * - `band`: below `lg` only, the same words as a band running right to left,
 *   filling it (`lg:hidden`).
 * - `cut`: below `lg` only, where the figure is the column's last block. It
 *   is cut off sharp at the bottom of this box (the section's foot), as the
 *   screen's edge cuts it from `lg` up. No box (`lg:hidden`), no cut.
 *
 * The same arrangement as the About head's (see ../../About/scene/faceSlot.ts,
 * which explains it at length). The boxes are ordinary page content, so their
 * document position only moves on a reflow, and that is when they are
 * measured. The frame loop then subtracts the scroll it has already read:
 * screen y = page y - scroll. No `getBoundingClientRect()` per frame.
 *
 * None of them may be sticky or transformed, or its measured page position
 * stops being where it is drawn.
 *
 * ── The calm behind the copy ───────────────────────────────────────────────
 *
 * The intro column and the form are measured on the same reflows, their union
 * handed to the wash as the box it calms behind — see
 * ../../Works/scene/washCalm.
 *
 * ── Whether it has arrived ─────────────────────────────────────────────────
 *
 * The section is laid over the last screen of the Works tunnel, and comes and
 * goes with the water closing over it: see ./arrival. One flag says whether
 * it shows at all, set from the DOM side and read by both halves; how much,
 * and how far the entrance has got, are {@link contactUnder} and
 * {@link contactEntrance}.
 */

/**
 * What the ring says, from `lg` up, and the band below it: one line, so the
 * two never drift apart. The `*`s are its separators, set in the same face.
 */
export const AVAILABLE = "AVAILABLE FOR * NEW PROJECTS * ";

export type ContactSlot = {
  /** viewport x of the box's left edge; the page never scrolls sideways */
  left: number;
  /** the box's top edge in *document* coordinates */
  pageTop: number;
  width: number;
  height: number;
};

export type ContactSlotName = "figure" | "badge" | "band" | "cut";

const NAMES: ContactSlotName[] = ["figure", "badge", "band", "cut"];

const els: Record<ContactSlotName, HTMLElement | null> = {
  figure: null,
  badge: null,
  band: null,
  cut: null,
};

const slots: Record<ContactSlotName, ContactSlot | null> = {
  figure: null,
  badge: null,
  band: null,
  cut: null,
};

function measure(name: ContactSlotName) {
  const el = els[name];
  if (!el) {
    slots[name] = null;
    return;
  }

  // the rect and the scroll read together, outside the frame loop: they only
  // add up to a page position when they are read at the same moment
  const box = el.getBoundingClientRect();

  slots[name] =
    box.width > 0 && box.height > 0
      ? {
          left: box.left,
          pageTop: box.top + window.scrollY,
          width: box.width,
          height: box.height,
        }
      : null;
}

/** How far the wash's calm patch reaches past the copy, in CSS px. */
const CALM_PAD = 44;

const calmEls: { info: HTMLElement | null; form: HTMLElement | null } = {
  info: null,
  form: null,
};

function measureCalm() {
  publishWashCalm([calmEls.info, calmEls.form], CALM_PAD);
}

/** Re-read every box. Called by ../index whenever the page could have reflowed. */
export function measureContactSlots() {
  NAMES.forEach(measure);
  measureCalm();
}

/** Where a box is, for <ContactScene />. Null before it is laid out, or hidden. */
export function readContactSlot(name: ContactSlotName) {
  return slots[name];
}

/**
 * Ref callbacks, module-level so that they are stable: a new function each
 * render would make React detach and re-attach the element every time.
 * Measured on the spot, for an element that arrives after the observer was set
 * up.
 */
function publisher(name: ContactSlotName) {
  return (el: HTMLElement | null) => {
    els[name] = el;
    measure(name);
  };
}

export const publishFigureSlot = publisher("figure");
export const publishBadgeSlot = publisher("badge");
export const publishBandSlot = publisher("band");
export const publishCutSlot = publisher("cut");

/** The two blocks of copy the wash calms behind, as ref callbacks too. */
export function publishCalmInfo(el: HTMLElement | null) {
  calmEls.info = el;
  measureCalm();
}

export function publishCalmForm(el: HTMLElement | null) {
  calmEls.form = el;
  measureCalm();
}

/**
 * The water the section comes in with, as the Works scene's `submersion` (0
 * above the pool's surface, 1 under it): the section fades in over
 * `from`..`to` as the camera goes through the surface, and out over the same
 * stretch on the way back up (./arrival).
 *
 * That crossing is the last ~19vh of the Works section's scroll, the same at
 * any work count and either side of `lg` (0.25 is ~14vh before the end, 0.5
 * ~10vh, 0.9 ~4vh). The pool fills the screen from a little before it (~25vh
 * at 16:10, ~20vh on an ultrawide), so the whole fade happens with nothing
 * but water behind the copy: it is gone as the tunnel's walls come back
 * round the pool, and not before. Taken from the very start of the crossing
 * for that reason: the wash's own alpha says little, the pool's surface under
 * it being the same water.
 */
export const CONTACT_WATER = { from: 0.02, to: 0.9 };

/**
 * How much of the section shows at a submersion, 0..1. Straight: the
 * submersion is already eased along the scroll.
 */
export function contactUnder(submersion: number) {
  const { from, to } = CONTACT_WATER;
  return Math.min(1, Math.max(0, (submersion - from) / (to - from)));
}

/**
 * How far the canvas half's own entrances have got, 0..1, eased: the figure
 * rising from under the screen's edge (or the column's foot), the ring
 * spinning up. The DOM half's entrance tweens them with
 * the copy (./arrival); ./ContactScene reads them each frame, times how much of
 * the section shows. 1 when nothing plays them (reduced motion, no script).
 */
export const contactEntrance = { figure: 1, ring: 1 };

let arrived = false;
const arrivedListeners = new Set<() => void>();

/** Whether the section shows at all (any water over it) — see ./arrival. */
export function contactArrived() {
  return arrived;
}

export function setContactArrived(next: boolean) {
  if (arrived === next) return;
  arrived = next;
  arrivedListeners.forEach((fn) => fn());
}

function subscribeArrived(fn: () => void) {
  arrivedListeners.add(fn);
  return () => {
    arrivedListeners.delete(fn);
  };
}

/**
 * {@link contactArrived} for a render: the site nav steps back while the
 * section is up (see src/app/components/SiteNav).
 */
export function useContactArrived() {
  return useSyncExternalStore(subscribeArrived, contactArrived, () => false);
}

let points = 0;

/**
 * Ask the figure to point at the visitor: the form calls it when a message has
 * gone. ./ContactScene plays its Pointing clip whenever this count moves.
 */
export function pointAtVisitor() {
  points++;
}

export function pointCount() {
  return points;
}
