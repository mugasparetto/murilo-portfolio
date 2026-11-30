"use client";

/**
 * The handle between the posters' markup and the frame loop that drives it.
 *
 * The posters themselves are geometry (see ./Posters), but what goes with
 * them is DOM: the work's name, year and two buttons in the middle of the
 * tunnel. Which work is up is a question of the flight and of which poster the
 * pointer is on — a 3D question, only answered inside a `useFrame`. So the
 * markup publishes its elements here on mount and <Posters />, inside the
 * <Canvas />, writes their attributes straight onto them, the way the hero's
 * name and its driver meet, rather than re-rendering through React state
 * every frame.
 *
 * Module-scoped: there is only ever one Works section, and everything here is
 * numbered by work — the path the tunnel is compiled from says which work each
 * of its posters shows, and a work can hang more than one.
 */

const actions: (HTMLElement | null)[] = [];
const views: (HTMLAnchorElement | null)[] = [];
const titles: (HTMLElement | null)[] = [];

/** a poster's buttons, as one group */
export function publishPosterActions(index: number, el: HTMLElement | null) {
  actions[index] = el;
}

export function posterActions(index: number) {
  return actions[index] ?? null;
}

/** its "view project" link — what a click on the poster itself follows */
export function publishPosterView(
  index: number,
  el: HTMLAnchorElement | null,
) {
  views[index] = el;
}

export function posterView(index: number) {
  return views[index] ?? null;
}

/** the work's name, for the middle of the tunnel */
export function publishPosterTitle(index: number, el: HTMLElement | null) {
  titles[index] = el;
}

export function posterTitle(index: number) {
  return titles[index] ?? null;
}

/**
 * The poster whose buttons hold the keyboard's focus, or -1. Set by the
 * markup as focus comes and goes, and read by the frame loop, which shows that
 * poster as pointed at — border and all — for as long as it is there.
 */
export const posterFocus = { index: -1 };
