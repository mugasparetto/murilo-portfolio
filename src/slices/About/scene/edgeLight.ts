"use client";

import { RefObject, useEffect } from "react";

/**
 * The edge light: a second, brighter stroke over an outline, lit by a radial
 * gradient centred on the pointer, so the side nearest the hand burns brighter
 * and the far side stays at the plain outline.
 *
 * The hook watches one zone (the stat cluster, the services list) and moves
 * every light marked `data-edge-light` inside it to where the pointer is *in
 * that light's own box*, so one pointer lights the facing edges of every
 * shape in the zone at once. A light is one of two things:
 *
 * - an SVG `<radialGradient>` in `userSpaceOnUse` — the stat cards' outlines.
 *   Its `cx`/`cy` are set in its `<svg>`'s viewBox units. (The cards' aspect
 *   is fixed, so their viewBox is never squeezed and the light stays round.)
 * - any HTML element — the services' rules. It gets `--lx`/`--ly`, the pointer
 *   in px from its top left, for a CSS `radial-gradient(… at var(--lx)
 *   var(--ly), …)` to paint itself with.
 *
 * Whether the zone is lit at all is `--edge-lit` on it, 0 or 1, which the lit
 * strokes' opacity reads and eases on a CSS transition: on while the pointer is
 * within {@link REACH} of the zone, off when it wanders away or leaves the
 * window.
 *
 * Like ./Magnet, the pointer is read from the window — the About layer is
 * `pointer-events: none` — and only on a hand that hovers. No loop: one frame
 * per move or scroll, coalesced, and nothing at all away from the zone.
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
    /** size transitions under way in the zone, which move lights under a still pointer */
    let moving = 0;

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
      // keep following while something in the zone is still resizing
      if (moving > 0) schedule();
      if (!pointer) return setLit(false);

      const box = zone.getBoundingClientRect();
      if (!near(box, pointer.x, pointer.y)) return setLit(false);

      // every read first, then every write, so the frame lays out once
      const { x, y } = pointer;
      const writes = [
        ...zone.querySelectorAll<Element>("[data-edge-light]"),
      ].map((light): (() => void) | null => {
        if (light instanceof SVGGradientElement) {
          const svg = light.ownerSVGElement;
          if (!svg) return null;
          const r = svg.getBoundingClientRect();
          const vb = svg.viewBox.baseVal;
          if (!r.width || !r.height || !vb) return null;
          const cx = vb.x + ((x - r.left) * vb.width) / r.width;
          const cy = vb.y + ((y - r.top) * vb.height) / r.height;
          return () => {
            light.setAttribute("cx", cx.toFixed(1));
            light.setAttribute("cy", cy.toFixed(1));
          };
        }
        if (light instanceof HTMLElement) {
          const r = light.getBoundingClientRect();
          const lx = x - r.left;
          const ly = y - r.top;
          return () => {
            light.style.setProperty("--lx", `${lx.toFixed(1)}px`);
            light.style.setProperty("--ly", `${ly.toFixed(1)}px`);
          };
        }
        return null;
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

    // An accordion row opening moves every rule below it. Only transitions of
    // size count; colour and opacity ones move nothing.
    const resizes = (e: TransitionEvent) =>
      /height|grid-template|^top|^bottom/.test(e.propertyName);
    const onRun = (e: TransitionEvent) => {
      if (!resizes(e)) return;
      moving++;
      schedule();
    };
    const onEnd = (e: TransitionEvent) => {
      if (!resizes(e)) return;
      moving = Math.max(0, moving - 1);
      schedule();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    window.addEventListener("scroll", onScroll, { passive: true });
    zone.addEventListener("transitionrun", onRun);
    zone.addEventListener("transitionend", onEnd);
    zone.addEventListener("transitioncancel", onEnd);

    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      window.removeEventListener("scroll", onScroll);
      zone.removeEventListener("transitionrun", onRun);
      zone.removeEventListener("transitionend", onEnd);
      zone.removeEventListener("transitioncancel", onEnd);
      cancelAnimationFrame(raf);
      zone.style.removeProperty("--edge-lit");
    };
  }, [zoneRef]);
}
