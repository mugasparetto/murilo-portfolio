"use client";

import { create } from "zustand";

/**
 * A work, open in the tunnel: what ./WorksDetail (the address, the panel and
 * the scroll) and ./Paper (the poster coming off the wall, in the frame loop)
 * share.
 *
 * Module-scoped for ./posterDom's reason — one Works section, and a frame
 * loop that reads it sixty times a second — with a small store beside it for
 * the two bits of it React renders by.
 */

/** the poster that comes off the wall, and how far it has come */
export const paper = {
  /** the work whose poster is off its wall, or on its way off or back; -1 none */
  work: -1,
  /**
   * 0 on the wall, 1 settled where it is shown. Moved by ./Paper at a steady
   * pace, towards {@link paper.to}; every ease is applied from this.
   */
  t: 0,
  /** where `t` is heading: 1 to open, 0 to put it back */
  to: 0,
  /**
   * The box it settles in, in CSS px of the canvas's box — measured off the
   * panel's markup by ./WorksDetail, so the layout is CSS's. Zero until then.
   */
  slot: { x: 0, y: 0, w: 0, h: 0 },
};

/**
 * The work the page's address names, or -1: written by ./WorksDetail as it
 * reads it. For ./Posters, whose first pictures are that work's when the page
 * opens on it.
 */
export const opening = { work: -1 };

let waiting: (() => void)[] = [];

/** resolves once the poster has got where it was heading — at once if it is there */
export function paperSettled() {
  if (paper.t === paper.to) return Promise.resolve();
  return new Promise<void>((resolve) => waiting.push(resolve));
}

/** ./Paper, on every frame `t` is where it was heading */
export function settlePaper() {
  if (waiting.length === 0) return;
  const now = waiting;
  waiting = [];
  now.forEach((resolve) => resolve());
}

/**
 * Open a work: its own address, pushed onto the history without a navigation,
 * so the page and its canvas stay where they are. Next's router picks the
 * address up (`usePathname`), and ./WorksDetail opens whatever work it names —
 * which is also what the back button, and a fresh load of the address, do.
 */
export function showWork(url: string | null) {
  if (url && normalPath(location.pathname) !== normalPath(url)) {
    history.pushState(null, "", url);
  }
}

/** close the open work: back to the homepage's address */
export function closeWork() {
  if (normalPath(location.pathname) !== "/") history.pushState(null, "", "/");
}

/** a path without its trailing slash, so `/a/` and `/a` are one work */
export function normalPath(path: string) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

export const useDetail = create<{
  /** the work whose panel is up, or -1 */
  shown: number;
  /**
   * Whether the scroll is held: from the moment a work is asked for until it
   * has been put back. The HUD stands down for all of it.
   */
  held: boolean;
}>(() => ({ shown: -1, held: false }));
