"use client";

/**
 * A calm patch in the wash, behind copy laid on it, and a slower wash while
 * someone types.
 *
 * The wash is the whole frame under the pool's surface, and the contact
 * section (../../Contact) is set on it in black. Behind its copy the fluid is
 * lightened and a little desaturated, feathered out at the edges, so the type
 * reads without a plate under it; and while a field of its form has focus the
 * fluid slows down and calms a shade more. ./Scene does both, from what is
 * published here.
 *
 * The box is in *page* coordinates, measured on reflow (as the contact's
 * canvas boxes are), and ./Scene subtracts the scroll it has already read each
 * frame. `on` says whether the copy is showing at all: the patch comes and
 * goes with it, eased in ./Scene.
 *
 * `dark` is how far the whole wash has gone to black, 0..1: the contact's
 * figure has the fluid instead (../../Contact/scene/swap). Already eased.
 *
 * A module object rather than a store: nothing re-renders on it, it is only
 * read in the frame loop.
 */
export type WashCalmBox = {
  /** viewport x of the box's left edge; the page never scrolls sideways */
  left: number;
  /** the box's top edge in document coordinates */
  pageTop: number;
  width: number;
  height: number;
};

export const washCalm: {
  box: WashCalmBox | null;
  on: boolean;
  typing: boolean;
  dark: number;
} = { box: null, on: false, typing: false, dark: 0 };

/** Measure `els` together (their union), padded by `pad` CSS px. */
export function publishWashCalm(els: (Element | null)[], pad: number) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;

  for (const el of els) {
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  }

  washCalm.box =
    x1 > x0
      ? {
          left: x0 - pad,
          pageTop: y0 + window.scrollY - pad,
          width: x1 - x0 + 2 * pad,
          height: y1 - y0 + 2 * pad,
        }
      : null;
}

export function setWashCalmOn(on: boolean) {
  washCalm.on = on;
}

export function setWashTyping(typing: boolean) {
  washCalm.typing = typing;
}

export function setWashDark(dark: number) {
  washCalm.dark = dark;
}
