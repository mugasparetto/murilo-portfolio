"use client";

import { useMemo } from "react";

import Rail, { type RailSource } from "@/app/components/Rail";
import { DRAG_LERP } from "@/app/components/ScrollRail";
import { detailScroll } from "./detailScroll";
import { flyPageTo } from "./worksScroll";

/**
 * Where a mark's place lands when it is gone to: this share of the panel's
 * height below its top, so the picture or the links arrive with a little air
 * over them rather than flush against the edge of the screen.
 */
const MARK_LEAD = 0.1;

/** `el`'s top within `scroller`'s content, untouched by transforms */
function topIn(el: HTMLElement, scroller: HTMLElement) {
  let top = 0;
  let n: HTMLElement | null = el;
  while (n && n !== scroller) {
    top += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return top;
}

/**
 * An open work's scrollbar: ./Rail on the work's panel (`Panel` in
 * ./WorksDetail), standing where the page's stood, which steps aside for it.
 *
 * `index` is the work whose panel is up, or still fading out — the one whose
 * scroll it shows — so the thumb stays put while the rail leaves. The thumb
 * runs on that panel's own scroll timeline, `--detail-scroll`, which the panel
 * names (`[data-rail]`) and the layer makes reachable from here
 * (`timeline-scope`) — see `.detail-layer` in globals.css.
 *
 * Its marks are the places in the panel tagged `data-rail-mark`: the work's
 * pictures, and the way on to the next. Everything moves through the panel's
 * own Lenis, which ./detailScroll moves from the frame loop.
 */
export default function DetailRail({
  index,
  open,
}: {
  index: number;
  open: boolean;
}) {
  const source = useMemo<RailSource | null>(() => {
    const p = index >= 0 ? detailScroll.panels[index] : null;
    if (!p) return null;

    const { lenis, el } = p;
    const body = el.firstElementChild;
    const range = () => Math.max(0, el.scrollHeight - el.clientHeight);

    return {
      target: el,
      observe: body ? [el, body] : [el],
      range,
      pos: () => el.scrollTop,
      marks: () =>
        [...el.querySelectorAll<HTMLElement>("[data-rail-mark]")].map((m) => {
          const y = Math.round(
            Math.min(range(), topIn(m, el) - el.clientHeight * MARK_LEAD),
          );
          return {
            label: m.dataset.railMark ?? "",
            y,
            go: () => flyPageTo(lenis, y),
          };
        }),
      drag: (y) => lenis.scrollTo(y, { lerp: DRAG_LERP }),
      fly: (y) => flyPageTo(lenis, y),
      timeline: "--detail-scroll",
      composited: CSS.supports("timeline-scope", "--detail-scroll"),
    };
  }, [index]);

  return (
    <Rail
      source={source}
      hidden={!open}
      // in with the panel's lines, which wait for the poster to settle
      showDelay={800}
      position="absolute z-1"
    />
  );
}
