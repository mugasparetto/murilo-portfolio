"use client";

/**
 * The handle between the posters' markup and the frame loop that drives it.
 *
 * The posters themselves are geometry (see ./Posters), but what goes with
 * them is DOM: the two buttons a poster shows when it is pointed at, and the
 * work's name in the middle of the tunnel. Where the buttons go is a 3D
 * question — the middle of a poster on the wall, wherever the camera has got
 * to — so it is only known inside a `useFrame`, and which name is up changes
 * with the flight. So the markup publishes its elements here on mount and
 * <Posters />, inside the <Canvas />, writes their transforms and attributes
 * straight onto them, the way the hero's name and its driver meet. Routing a
 * per-frame transform through React state would re-render every poster's
 * buttons sixty times a second to move one box.
 *
 * Module-scoped: there is only ever one Works section, and its posters are
 * numbered by the path the tunnel is compiled from, which is compiled for as
 * many works as there are — so poster `i` is always work `i`.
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
