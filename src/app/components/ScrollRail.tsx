"use client";

import { useMemo } from "react";
import { useLenis } from "lenis/react";
import { useDoorForm } from "@/slices/Hero/scene/doorStretch";
import { useDetail } from "@/slices/Works/scene/workDetail";
import { flyPageTo } from "@/slices/Works/scene/worksScroll";
import Rail, { type RailSource } from "./Rail";

/**
 * How closely a scroller follows the thumb while it is dragged: Lenis's
 * `lerp`, so the camera eases after the pointer the way it eases after the
 * wheel (whose 0.07 would trail a drag by too much). Shared with the open
 * work's rail.
 */
export const DRAG_LERP = 0.2;

/**
 * The page's scrollbar — see ./Rail for the rail itself.
 *
 * The thumb runs on the document's own scroll timeline. While a work is open the page is held still and this
 * steps aside for the work's own rail (src/slices/Works/scene/DetailRail).
 */
export default function ScrollRail() {
  const lenis = useLenis();
  const held = useDetail((s) => s.held);
  // held still under the hero door's form as well, with nothing in its place
  const doorOpen = useDoorForm((s) => s.open);

  const source = useMemo<RailSource | null>(() => {
    if (!lenis) return null;

    const root = document.documentElement;

    return {
      target: window,
      range: () => Math.max(0, root.scrollHeight - root.clientHeight),
      pos: () => window.scrollY,
      drag: (y) => lenis.scrollTo(y, { lerp: DRAG_LERP }),
      fly: (y) => flyPageTo(lenis, y),
      timeline: "scroll(root block)",
      composited: CSS.supports("animation-timeline: scroll()"),
    };
  }, [lenis]);

  return (
    <Rail source={source} hidden={held || doorOpen} position="fixed z-40" />
  );
}
