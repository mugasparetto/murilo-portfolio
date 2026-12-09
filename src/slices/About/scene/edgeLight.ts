"use client";

import { RefObject, useEffect } from "react";

/**
 * The edge light: a second, brighter stroke over an outline, lit by a radial
 * gradient centred on the pointer, so the side nearest the hand burns brighter
 * and the far side stays at the plain outline.
 *
 * The hook watches one zone (a card) and moves every light marked
 * `data-edge-light` inside it to where the pointer is *in that light's own
 * box*. A light is an SVG `<radialGradient>` in `userSpaceOnUse`, and its
 * `cx`/`cy` are set in its `<svg>`'s viewBox units. (A card's frame is drawn in
 * its own pixels, so the viewBox is never squeezed and the light stays round.)
 *
 * Whether the zone is lit at all is `--edge-lit` on it, 0 or 1, which the lit
 * strokes' opacity reads and eases on a CSS transition: on while the pointer is
 * within {@link REACH} of the zone, off when it wanders away or leaves the
 * window.
 *
 * The pointer is read from the window, not from the zone's own events: the
 * About layer is `pointer-events: none`, and the light should come up as the
 * hand approaches, before it is over the card. Only on a hand that hovers. No
 * loop: one frame per move or scroll, coalesced, and nothing at all away from
 * the zone.
 */

/** How far past the zone's box the light still answers, as a share of its width. */
const REACH = 0.5;

export function useEdgeLight(zoneRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const zone = zoneRef.current;
    if (!zone) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches)
      return;

    let pointer: { x: number; y: number } | null = null;
    let raf = 0;
    let lit = false;

    const setLit = (on: boolean) => {
      if (on === lit) return;
      lit = on;
      zone.style.setProperty("--edge-lit", on ? "1" : "0");
    };

    const near = (r: DOMRect, px: number, py: number) => {
      const reach = r.width * REACH;
      return (
        px > r.left - reach &&
        px < r.right + reach &&
        py > r.top - reach &&
        py < r.bottom + reach
      );
    };

    const frame = () => {
      raf = 0;
      if (!pointer) return setLit(false);

      const box = zone.getBoundingClientRect();
      if (!near(box, pointer.x, pointer.y)) return setLit(false);

      // every read first, then every write, so the frame lays out once
      const { x, y } = pointer;
      const writes = [
        ...zone.querySelectorAll<SVGGradientElement>(
          "radialGradient[data-edge-light]",
        ),
      ].map((light): (() => void) | null => {
        const svg = light.ownerSVGElement;
        if (!svg) return null;
        const r = svg.getBoundingClientRect();
        const vb = svg.viewBox.baseVal;
        if (!r.width || !r.height || !vb?.width || !vb.height) return null;
        const cx = vb.x + ((x - r.left) * vb.width) / r.width;
        const cy = vb.y + ((y - r.top) * vb.height) / r.height;
        return () => {
          light.setAttribute("cx", cx.toFixed(1));
          light.setAttribute("cy", cy.toFixed(1));
        };
      });

      for (const write of writes) write?.();
      setLit(true);
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointer = { x: e.clientX, y: e.clientY };
      schedule();
    };

    const onLeave = (e: PointerEvent) => {
      // out of the window altogether
      if (e.relatedTarget) return;
      pointer = null;
      schedule();
    };

    // the page can scroll the zone under a still pointer
    const onScroll = () => {
      if (pointer) schedule();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
      zone.style.removeProperty("--edge-lit");
    };
  }, [zoneRef]);
}
