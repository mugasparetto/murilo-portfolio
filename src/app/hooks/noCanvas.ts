"use client";

import { useSyncExternalStore } from "react";

import { intro, onNoCanvas } from "@/app/loading/intro";

/**
 * Whether the page has turned out to have no canvas (see `canvasFailed` in
 * app/loading/intro), for the markup that stands in for what it would have
 * drawn. What only needs hiding or laying out differently is CSS: see "No
 * canvas" in globals.css.
 */
export function useNoCanvas() {
  return useSyncExternalStore(
    onNoCanvas,
    () => !intro.canvas,
    () => false,
  );
}
