"use client";

import { create } from "zustand";

/**
 * Sections laid over the wash, which the Works scene has to stay drawn for.
 *
 * Once the camera is under the pool's surface the wash is the whole frame, and
 * a section laid on it has it for its background: the Contact slice, at the
 * end of the tunnel (../../Contact). The Works section hides its scene when its
 * own box is a long way off screen, and a section on the wash can run on past
 * that box's foot (the contact does below `lg`, where it stacks into a couple
 * of screens). So ../index keeps its scene drawn while any of these is near
 * as well.
 *
 * A store rather than a prop: they are separate slices.
 */
export const useOverWash = create<{ els: readonly HTMLElement[] }>(() => ({
  els: [],
}));

/** Lay `el` on the wash, until the function this returns takes it off. */
export function publishOverWash(el: HTMLElement) {
  useOverWash.setState((s) => ({ els: [...s.els, el] }));

  return () =>
    useOverWash.setState((s) => ({ els: s.els.filter((e) => e !== el) }));
}
