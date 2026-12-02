"use client";

import type Lenis from "lenis";

import { drawEdge, type EdgeMedia } from "./mediaEdge";
import { posterTitle } from "./posterDom";
import { paper, useDetail } from "./workDetail";

/**
 * An open work's own scroll: its panel runs on past the screen, into the
 * work's pictures and films (see `Panel` in ./WorksDetail), and the poster and
 * the name, which are not in the panel's markup, go up with it.
 *
 * ── Why it is moved from the frame loop ──────────────────────────────────
 *
 * The poster is drawn by ./Paper in the canvas, and the name is the one in the
 * middle of the tunnel (./WorksPosters), moved onto the panel. Neither scrolls
 * with the panel by itself, so each is placed from the panel's offset every
 * frame — and that offset has to be the one the panel is painted at in that
 * same frame, or they slide against it.
 *
 * So each panel scrolls through a Lenis of its own, with `autoRaf` off like
 * the page's, and {@link tickDetailScroll} is where all of them move: first
 * thing in ./Paper's frame, which then reads the offset straight after, the
 * way src/app/hooks/ScrollY does for the page. The wheel and the finger both
 * go through Lenis (`syncTouch`), so both are moved there; the keyboard
 * scrolls natively and is read the same way, a frame late at worst.
 */

/** one of a panel's pictures, and whether its markup was last hidden */
type Media = EdgeMedia & { hidden: boolean };

type PanelScroll = {
  lenis: Lenis;
  el: HTMLElement;
  /** its pictures, measured — see {@link measureMedias} */
  medias: Media[];
};

/** a picture of a panel's, to be measured */
export function panelMedia(el: HTMLElement): Media {
  return { el, top: 0, left: 0, w: 0, h: 0, gl: false, hidden: false };
}

/** where each of panel `p`'s pictures is, unmoved; on any change of size */
export function measureMedias(p: PanelScroll) {
  for (const m of p.medias) {
    // its offsets up to the panel, which take no account of transforms — so
    // not of its entrance (`.detail-item`)
    let top = 0;
    let left = 0;
    let n: HTMLElement | null = m.el;
    while (n && n !== p.el) {
      top += n.offsetTop;
      left += n.offsetLeft;
      n = n.offsetParent as HTMLElement | null;
    }
    m.top = top;
    m.left = left;
    m.w = m.el.offsetWidth;
    m.h = m.el.offsetHeight;
  }
}

/** each picture's markup hidden while ./mediaEdge draws it, and shown if not */
function hideDrawn(p: PanelScroll) {
  for (const m of p.medias) {
    if (m.gl === m.hidden) continue;
    m.el.style.opacity = m.gl ? "0" : "";
    m.hidden = m.gl;
  }
}

export const detailScroll = {
  /** each work's panel, by index, once mounted */
  panels: [] as (PanelScroll | null)[],
  /** how far the panel of the work that is out is scrolled, this frame, px */
  y: 0,
  /** the black behind the panel, which goes up with it — see ./WorksDetail */
  scrim: null as HTMLElement | null,
};

/** how far work `i`'s panel is scrolled, px */
export function panelScroll(i: number) {
  return detailScroll.panels[i]?.el.scrollTop ?? 0;
}

/** back to the top of work `i`'s panel, at once — for the next time it opens */
export function resetPanelScroll(i: number) {
  detailScroll.panels[i]?.lenis.scrollTo(0, { immediate: true, force: true });
}

/** what was last written, so nothing is written on a frame nothing moved */
let nameEl: HTMLElement | null = null;
let nameY = 0;
let scrimY = 0;

/**
 * Every panel's Lenis moved on, then the name and the scrim placed from the
 * offset of the work that is out. ./Paper places the poster from
 * {@link detailScroll.y} itself, after this.
 */
export function tickDetailScroll(time: number) {
  const { panels } = detailScroll;
  for (const p of panels) p?.lenis.raf(time);

  const y = paper.work >= 0 ? panelScroll(paper.work) : 0;
  detailScroll.y = y;

  // its pictures, drawn where they can be, and their markup told
  const out = paper.work >= 0 ? panels[paper.work] : null;
  drawEdge(out?.medias ?? null, y);
  if (out) hideDrawn(out);

  // The name, on its place in the panel. Its flight there is its
  // `transform`, and centring it is its `translate` (`-translate-1/2` in
  // ./WorksPosters) — so the scroll goes into the `translate`, as well as the
  // centring, and the flight runs on undisturbed under it.
  const shown = useDetail.getState().shown;
  const el = shown >= 0 && shown === paper.work ? posterTitle(shown) : null;
  if (el?.hasAttribute("data-detail") && (el !== nameEl || y !== nameY)) {
    el.style.translate = y ? `-50% calc(-50% - ${y}px)` : "";
    nameEl = el;
    nameY = y;
  }

  // The scrim is clear over the poster; up with it, until the poster has
  // gone off the top and the panel is all there is.
  const s = detailScroll.scrim;
  const sy = Math.min(y, paper.slot.y + paper.slot.h);
  if (s && sy !== scrimY) {
    s.style.transform = sy ? `translateY(${-sy}px)` : "";
    scrimY = sy;
  }
}

/**
 * The name, let go of as its work closes: the scroll taken out of its
 * `translate`, and returned, for ./WorksDetail to fold into the `transform`
 * the name flies home from — so it sets off from where it is seen.
 */
export function releaseName(el: HTMLElement) {
  if (el !== nameEl) return 0;

  const y = nameY;
  nameEl = null;
  nameY = 0;
  el.style.translate = "";
  return y;
}
