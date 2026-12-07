"use client";

import { HTMLAttributes, ReactNode, useEffect, useRef } from "react";

/**
 * The hero's magnet (see CircularText), for DOM: while the pointer is inside
 * the box grown by `padding`, the contents chase `1 / strength` of the
 * pointer's offset from the box's centre, and drift home when it leaves.
 *
 * Two boxes, so the zone doesn't move with the thing it attracts: the outer
 * one is never transformed and is what gets measured, the inner one carries
 * the pull. The outer box passes its props through, so it can be the element
 * the layout (and any arrival tween) already targets.
 *
 * While the pointer is in the zone the outer box carries `data-active`, for
 * the contents to answer to (`group-data-active:` on a `group`).
 *
 * The pointer is read from the window rather than from the element: the About
 * layer is `pointer-events: none` so drags reach the head underneath, and the
 * magnet must not change that.
 *
 * Its own rAF, uncapped: SolidIcon's 30 fps ticker is fine for a slow turn and
 * would read as stutter under a hand. It runs only while there is pull to
 * follow or an offset still settling, so off the zone it costs nothing.
 */

/** Follow/release rates, the hero's: pulled in briskly, let go lazily. */
const ATTRACT_LAMBDA = 10;
const RELEASE_LAMBDA = 6;
/** Below this many pixels from its target, the offset is considered settled. */
const SETTLED = 0.05;

type Props = HTMLAttributes<HTMLDivElement> & {
  /** px the zone reaches past the box on every side */
  padding?: number;
  /** the pull is the pointer's offset divided by this */
  strength?: number;
  children: ReactNode;
};

export default function Magnet({
  padding = 40,
  strength = 4,
  children,
  ...rest
}: Props) {
  const home = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const homeEl = home.current;
    const bodyEl = body.current;
    if (!homeEl || !bodyEl) return;

    // a hand to follow, and one that's happy to see things move
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let pointer: { x: number; y: number } | null = null;
    let x = 0;
    let y = 0;
    let raf = 0;
    let last = -1;
    let active = false;

    const tick = (now: number) => {
      const dt = last < 0 ? 1 / 60 : Math.min((now - last) / 1000, 0.1);
      last = now;

      // Re-measured every frame rather than on pointermove: the page can
      // scroll the zone under a still pointer.
      let tx = 0;
      let ty = 0;

      if (pointer) {
        const r = homeEl.getBoundingClientRect();
        const dx = pointer.x - (r.left + r.width / 2);
        const dy = pointer.y - (r.top + r.height / 2);

        if (
          Math.abs(dx) < r.width / 2 + padding &&
          Math.abs(dy) < r.height / 2 + padding
        ) {
          tx = dx / strength;
          ty = dy / strength;
        }
      }

      const pulled = tx !== 0 || ty !== 0;
      if (pulled !== active) {
        active = pulled;
        homeEl.toggleAttribute("data-active", active);
      }

      const k = 1 - Math.exp(-(pulled ? ATTRACT_LAMBDA : RELEASE_LAMBDA) * dt);
      x += (tx - x) * k;
      y += (ty - y) * k;

      const settled =
        Math.abs(tx - x) < SETTLED && Math.abs(ty - y) < SETTLED;

      if (settled && !pulled) {
        x = y = 0;
        bodyEl.style.transform = "";
        raf = 0;
        last = -1;
        return;
      }

      bodyEl.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      raf = requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };

    // Only wake for a pointer somewhere near: a generous ring round the zone,
    // so the loop is already running when the pointer crosses into it.
    const near = (px: number, py: number) => {
      const r = homeEl.getBoundingClientRect();
      const reach = padding * 2;
      return (
        px > r.left - reach &&
        px < r.right + reach &&
        py > r.top - reach &&
        py < r.bottom + reach
      );
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointer = { x: e.clientX, y: e.clientY };
      if (raf || near(pointer.x, pointer.y)) wake();
    };

    const onLeave = (e: PointerEvent) => {
      // out of the window altogether
      if (e.relatedTarget) return;
      pointer = null;
      if (x || y) wake();
    };

    const onScroll = () => {
      if (pointer && near(pointer.x, pointer.y)) wake();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(raf);
      bodyEl.style.transform = "";
      homeEl.removeAttribute("data-active");
    };
  }, [padding, strength]);

  return (
    <div ref={home} {...rest}>
      <div ref={body}>{children}</div>
    </div>
  );
}
