"use client";

import { useLayoutEffect } from "react";

import { suspenseEnd, suspenseStart } from "./loadProgress";

/**
 * A Suspense fallback that says something under it is still loading. It draws
 * nothing, like the `null` it replaces.
 *
 * Use it as the fallback of every Suspense boundary in the scene. A boundary
 * with a `null` fallback hides its loads from ./loadProgress, and <Warmup />
 * would then show the section to the GPU without what is behind it.
 *
 * `hero` for the ones the intro waits for.
 */
export default function Pending({ hero = false }: { hero?: boolean }) {
  useLayoutEffect(() => {
    suspenseStart(hero);
    return () => suspenseEnd(hero);
  }, [hero]);

  return null;
}
