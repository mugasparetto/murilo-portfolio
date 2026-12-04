"use client";

import { useMemo } from "react";
import { useLenis } from "lenis/react";
import { useDetail } from "@/slices/Works/scene/workDetail";
import { flyPageTo } from "@/slices/Works/scene/worksScroll";
import Rail, { type RailSource } from "./Rail";
import { goToSection, SECTIONS, sectionY } from "./sections";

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
 * Its marks are the nav's sections, and a mark goes to its section exactly as
 * the nav's link to it would (./sections). The thumb runs on the document's
 * own scroll timeline. While a work is open the page is held still and this
 * steps aside for the work's own rail (src/slices/Works/scene/DetailRail).
 */
export default function ScrollRail() {
  const lenis = useLenis();
  const held = useDetail((s) => s.held);

  const source = useMemo<RailSource | null>(() => {
    if (!lenis) return null;

    const root = document.documentElement;
    const main = document.querySelector("main");

    return {
      target: window,
      observe: main ? [main] : [],
      range: () => Math.max(0, root.scrollHeight - root.clientHeight),
      pos: () => window.scrollY,
      marks: () =>
        SECTIONS.flatMap(({ label, href }) => {
          const y = sectionY(href);
          return y === null
            ? []
            : [{ label, y, go: () => goToSection(lenis, href) }];
        }),
      drag: (y) => lenis.scrollTo(y, { lerp: DRAG_LERP }),
      fly: (y) => flyPageTo(lenis, y),
      timeline: "scroll(root block)",
      composited: CSS.supports("animation-timeline: scroll()"),
    };
  }, [lenis]);

  return <Rail source={source} hidden={held} position="fixed z-40" />;
}
