"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** how long after the last scroll the rail stays lit, in ms */
const LIT_FOR = 900;

/** px either side of the thumb that still count as grabbing it */
const GRAB_SLOP = 6;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** a mark on the rail: where it sits, as a scroll in px, and how to get there */
export type RailMark = { label: string; y: number; go: () => void };

/**
 * What a rail stands for: one scroller, and the ways it is moved. The page's
 * is in ./ScrollRail; an open work's panel has one of its own
 * (src/slices/Works/scene/DetailRail).
 */
export type RailSource = {
  /** where its `scroll` events are heard: `window`, or the scroller */
  target: Window | HTMLElement;
  /** boxes whose change of size moves the marks */
  observe: Element[];
  /** how far it scrolls, px */
  range: () => number;
  /** how far it is scrolled, px */
  pos: () => number;
  /** its marks, measured — called on every change of size */
  marks: () => RailMark[];
  /** follow the thumb while it is dragged */
  drag: (y: number) => void;
  /** a click on the track: go there */
  fly: (y: number) => void;
  /**
   * The thumb's `animation-timeline`, and whether this browser can run it.
   * Where it can't, the thumb is placed from `scroll` events instead.
   */
  timeline: string;
  composited: boolean;
};

type Tick = { label: string; at: number; go: () => void };

/**
 * A scrollbar, in the site's own hand: the scroll cue's hairline track with a
 * bright segment on it, standing at the right edge, with a mark for each of
 * the places along it worth going to.
 *
 * Shown only on a fine pointer that can hover (globals.css, `.scroll-rail`),
 * which is also the only place the native bar is hidden for it.
 *
 * ── The thumb is placed by the scroll itself ──────────────────────────────
 *
 * Its position is a scroll-driven animation on the source's timeline
 * (`--rail-timeline`), so it is composited and nothing here runs per frame.
 * Where that timeline isn't supported a `scroll` listener writes the progress
 * into `--rail-p` instead, a frame late, which for a scrollbar is plenty.
 *
 * ── Every move goes through the source ────────────────────────────────────
 *
 * Both scrollers on this site are Lenis's, so a drag asks the source for each
 * new position, a click on the track flies there, and a mark goes to its place
 * the way the rest of the site would get there.
 *
 * `hidden` fades it out (after `showDelay` ms, it fades back in) and takes it
 * out of the pointer's way. The two levels keep that delay off the lighting
 * up, which has to answer at once.
 */
export default function Rail({
  source,
  hidden,
  showDelay = 0,
  position,
}: {
  source: RailSource | null;
  hidden: boolean;
  showDelay?: number;
  /** placement classes: `fixed` for the page's, `absolute` inside a layer */
  position: string;
}) {
  const railRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);

  const [ticks, setTicks] = useState<Tick[]>([]);
  const [scrolling, setScrolling] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Where each mark sits along the rail. Measured when the scroller's content
  // changes size, once the fonts are in, and on every approach to the rail —
  // some marks only know where they are once their section has measured
  // itself, so the first pass can come too early for them.
  const measure = useCallback(() => {
    const range = source?.range() ?? 0;
    if (!source || range <= 0) {
      setTicks((prev) => (prev.length ? [] : prev));
      return;
    }

    const next = source
      .marks()
      .filter((m) => m.y > 0)
      .map(({ label, y, go }) => ({ label, at: clamp01(y / range), go }));

    setTicks((prev) =>
      prev.length === next.length &&
      prev.every(
        (t, i) =>
          t.label === next[i].label && Math.abs(t.at - next[i].at) < 1e-4,
      )
        ? prev
        : next,
    );
  }, [source]);

  useEffect(() => {
    if (!source) return;

    // an observer reports once as it starts observing, which is the first pass
    const ro = new ResizeObserver(() => measure());
    for (const el of source.observe) ro.observe(el);
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);

    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [source, measure]);

  // Lit while it moves, then back to a whisper. One write per scroll gesture
  // each way, not per event. Where the thumb has no timeline, this is also
  // where it is placed.
  useEffect(() => {
    if (!source) return;

    let lit = false;
    let timer = 0;

    const place = () => {
      const range = source.range();
      railRef.current?.style.setProperty(
        "--rail-p",
        String(range > 0 ? clamp01(source.pos() / range) : 0),
      );
    };

    const onScroll = () => {
      if (!source.composited) place();

      if (!lit) {
        lit = true;
        setScrolling(true);
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        lit = false;
        setScrolling(false);
      }, LIT_FOR);
    };

    if (!source.composited) place();
    source.target.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      source.target.removeEventListener("scroll", onScroll);
    };
  }, [source]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (e.button !== 0 || !source || !track || !thumb) return;

    const tr = track.getBoundingClientRect();
    // the thumb's box as it is drawn, its scroll-driven translate included
    const th = thumb.getBoundingClientRect();
    const span = tr.height - th.height;
    const range = source.range();
    if (span <= 0 || range <= 0) return;

    const onThumb =
      e.clientY >= th.top - GRAB_SLOP && e.clientY <= th.bottom + GRAB_SLOP;

    // A tick off the thumb takes its own click. On the thumb the thumb wins,
    // so the rail can be dragged away from the mark it is sitting on.
    if (!onThumb && (e.target as Element).closest("button")) return;

    e.preventDefault();

    // the scroll that puts the thumb's top `grab` px above the pointer
    const scrollFor = (clientY: number, grab: number) =>
      clamp01((clientY - tr.top - grab) / span) * range;

    // Off the thumb: fly there, the thumb's middle landing on the pointer.
    if (!onThumb) {
      source.fly(Math.round(scrollFor(e.clientY, th.height / 2)));
      return;
    }

    // On it: drag, holding the thumb where it was taken hold of.
    const grab = clamp01((e.clientY - th.top) / th.height) * th.height;
    track.setPointerCapture(e.pointerId);
    setDragging(true);

    const move = (ev: PointerEvent) => source.drag(scrollFor(ev.clientY, grab));

    const end = () => {
      track.removeEventListener("pointermove", move);
      track.removeEventListener("pointerup", end);
      track.removeEventListener("pointercancel", end);
      track.removeEventListener("lostpointercapture", end);
      setDragging(false);
    };

    track.addEventListener("pointermove", move);
    track.addEventListener("pointerup", end);
    track.addEventListener("pointercancel", end);
    track.addEventListener("lostpointercapture", end);
  };

  const lit = scrolling || dragging;
  const off = hidden || !source;

  return (
    <div
      aria-hidden
      className={`scroll-rail ${position} top-1/2 right-1 -translate-y-1/2 transition-opacity duration-500 ease-out select-none ${off ? "pointer-events-none opacity-0" : "pointer-events-auto opacity-100"}`}
      style={{
        transitionDelay: off ? "0ms" : `${showDelay}ms`,
        ...(source && ({ "--rail-timeline": source.timeline } as object)),
      }}
    >
      <div
        ref={railRef}
        data-dragging={dragging || undefined}
        onPointerEnter={measure}
        className={`group transition-opacity duration-500 ease-out ${lit ? "opacity-100" : "opacity-60 hover:opacity-100"}`}
      >
        <div
          ref={trackRef}
          onPointerDown={onPointerDown}
          className="relative h-(--rail-h) w-6 cursor-pointer touch-none"
        >
          {/* the hairline, haloed off the terrain's grid like the scroll cue */}
          <div className="absolute inset-y-0 left-1/2 -ml-px w-0.5 bg-white/30 shadow-[0_0_6px_2px_#000]" />

          {/* a mark where each place lands, which goes there when clicked */}
          {ticks.map(({ label, at, go }) => (
            <button
              key={label}
              type="button"
              tabIndex={-1}
              onClick={go}
              className="group/tick absolute inset-x-0 h-3 -translate-y-1/2 cursor-pointer"
              style={{
                top: `calc(${at} * (var(--rail-h) - var(--rail-thumb)) + var(--rail-thumb) / 2)`,
              }}
            >
              <span className="absolute top-1/2 left-1/2 h-px w-3 -translate-x-1/2 bg-white/60 transition-[width,background-color] duration-300 ease-out group-hover/tick:w-4 group-hover/tick:bg-white" />
              <span className="absolute top-1/2 right-full mr-1 translate-x-1 -translate-y-1/2 text-[0.6875rem] tracking-[0.2em] whitespace-nowrap text-white/80 uppercase opacity-0 transition-[opacity,translate] duration-300 ease-out [text-shadow:0_0_10px_#000,0_0_10px_#000] group-hover:translate-x-0 group-hover:opacity-100 group-hover/tick:text-white group-data-dragging:translate-x-0 group-data-dragging:opacity-100">
                {label}
              </span>
            </button>
          ))}

          {/* the thumb: placed by the scroll (globals.css,
              `.scroll-rail-thumb`), and fattened under the pointer so it reads
              as something to hold */}
          <div
            ref={thumbRef}
            className="scroll-rail-thumb pointer-events-none absolute top-0 left-1/2 -ml-px h-(--rail-thumb) w-0.75 bg-white transition-[scale] duration-300 ease-out group-hover:scale-x-150 group-data-dragging:scale-x-200"
          />
        </div>
      </div>
    </div>
  );
}
