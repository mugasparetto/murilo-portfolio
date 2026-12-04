"use client";

import { useSyncExternalStore } from "react";

/**
 * Which launch the flight flies: the paced one below `lg`, where the About
 * column is still on screen over the throat — see `throatLaunchFor` in
 * ../scene-core/presets.
 *
 * One answer for the whole section, read from one place, because every reader
 * of the flight has to agree on it: the section's height, the camera, the HUD's
 * ticks and the nav's landing are all the same mapping from scroll to spine,
 * and two of them on different launches would put the page somewhere the
 * camera is not.
 *
 * A media query rather than `innerWidth` against a number, so it is `lg` by the
 * stylesheet's own definition. Frame callbacks and the detail's flights read
 * {@link compactFlight} when they run; renders that memoise on it subscribe
 * through {@link useCompactFlight}, so a tablet turned across `lg` re-lays the
 * section out.
 */

const QUERY = "(min-width: 64.5625rem)";

let mql: MediaQueryList | null = null;

function query() {
  if (typeof window === "undefined") return null;
  mql ??= window.matchMedia(QUERY);
  return mql;
}

/** below `lg` — false on the server, where there is no screen to be below */
export function compactFlight() {
  const q = query();
  return q ? !q.matches : false;
}

function subscribe(onChange: () => void) {
  const q = query();
  if (!q) return () => {};

  q.addEventListener("change", onChange);
  return () => q.removeEventListener("change", onChange);
}

export function useCompactFlight() {
  return useSyncExternalStore(subscribe, compactFlight, () => false);
}
