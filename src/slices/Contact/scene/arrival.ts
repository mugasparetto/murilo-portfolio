"use client";

import { RefObject, useEffect, useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";

import { flight } from "@/slices/Works/scene/flight";
import { setWashCalmOn } from "@/slices/Works/scene/washCalm";

import {
  contactEntrance,
  contactUnder,
  setContactArrived,
} from "./contactSlots";
import { resetSwap } from "./swap";

gsap.registerPlugin(useGSAP);

/**
 * How the contact section comes in, and goes.
 *
 * ── With the water ─────────────────────────────────────────────────────────
 *
 * The section is laid over the Works section's last screen (see ../index), so
 * it is in place on the frame the wash closes over the screen, and before that
 * it would be scrolling up across the plunge. It fades in with the water:
 * its opacity is {@link contactUnder} of the Works scene's submersion, read
 * every frame, so it comes in as the wash closes and goes out as it drains,
 * whichever way and however far the page is scrolled. With no water at all it
 * is `visibility: hidden` (`.contact-stage` in globals.css), out of the tab
 * order. ./ContactScene fades the canvas half on the same value.
 *
 * Should the Works scene never run (no WebGL), the old test stands in: the
 * section's top inside the top strip of the screen ({@link ARRIVE_MARGIN}).
 * Armed from script, so a page whose script never runs still shows the form.
 *
 * ── The entrance ───────────────────────────────────────────────────────────
 *
 * Played once the water starts to show the section, and not again until it
 * has been left: back up the tunnel, its walls round the pool again, which is
 * the section's top past the middle of the screen ({@link LEFT_MARGIN}). A
 * scroll up and back inside the water fades it out and in, and nothing
 * replays. About's arrival, in this section's pieces:
 *
 * - the title's caps rise out of their baseline, and its echoes drop out from
 *   under it one after another, to where they hang;
 * - the intro settles; the form comes a field at a time, each label and then
 *   its rule drawn from the left; the button last;
 * - the direct route, a line at a time;
 * - the figure rises from under the screen's edge, the ring spins up beside
 *   him, the footer closes it.
 *
 * From `lg` up that is one timeline over the whole screen ({@link PHASES}).
 * Below, the blocks are a column, so each plays as it is seen, in order
 * ({@link STACK}): About's queue. There the title and the intro, the first
 * thing seen as the water closes, only fade in with it, and the band has no
 * entrance of its own (it only runs), at his ask. Nothing with reduced motion; the fade with
 * the water stays, being the scroll's own.
 *
 * Blocks with copy whose place is measured (the heading alignment in
 * ./ContactContent) only ever move by transform, which that measuring leaves
 * out, and every transform is handed back when its tween ends.
 */

const LG_QUERY = "(min-width: 64.5625rem)";

const EASE = "power3.out";

/**
 * The strip at the top of the screen the section's top has to be inside to
 * count as arrived when there is no water to go by (see the header). A little
 * more than nothing, so it holds while Lenis eases the last pixels in.
 */
const ARRIVE_MARGIN = "0px 0px -97% 0px";

/**
 * The top half of the screen: once the section's top is below it, the visitor
 * is back up the tunnel, well out of the water (the pool stops filling the
 * screen ~20–25vh up), and has left. The entrance is ready to play again.
 * Below `lg` the column runs on to the page's end, so its top is only ever
 * below this from above it.
 */
const LEFT_MARGIN = "0px 0px -50% 0px";

type Phase =
  | "title"
  | "intro"
  | "form"
  | "direct"
  | "figure"
  | "ring"
  | "footer";

/**
 * Where each part starts in the `lg` entrance, in seconds. The title first,
 * the figure rising under it; the copy down the form column, then across to
 * the direct route; the ring once he is up, the footer last. Each overlaps
 * the one before, so the screen builds without stopping.
 */
const PHASES: Partial<Record<Phase, number>> = {
  title: 0,
  figure: 0.15,
  intro: 0.4,
  form: 0.5,
  direct: 0.7,
  ring: 0.95,
  footer: 1.3,
};

/**
 * Below `lg`, the column top to bottom, with how long after the block above
 * starts each may follow it, in seconds. Not the title nor the intro, which
 * come in with the water alone, nor the band, which only runs.
 */
const STACK: { phase: Phase; after: number }[] = [
  { phase: "form", after: 0 },
  { phase: "direct", after: 0.25 },
  { phase: "footer", after: 0.2 },
  { phase: "figure", after: 0.2 },
];

/** The gap between two fields of the form, and between two lines of the route. */
const FIELD_GAP = 0.1;
const LINE_GAP = 0.08;

type Entrance = { play(): void; reset(): void };

/**
 * One part's timeline, or null when it has nothing here. `block` is its
 * `[data-enter]` element, null for the canvas-only ones from `lg` up.
 */
function build(
  phase: Phase,
  block: HTMLElement | null,
  paused: boolean,
): gsap.core.Timeline | null {
  const tl = gsap.timeline({ paused });

  switch (phase) {
    case "title": {
      if (!block) return null;
      // both svgs, the line and the stacked: one is display:none, and which
      // is the breakpoint's business
      const lines = block.querySelectorAll<SVGElement>("[data-title-line]");
      const echoes = block.querySelectorAll<SVGElement>("[data-echo]");
      if (!lines.length) return null;
      tl.fromTo(
        lines,
        { y: (_: number, el: SVGElement) => Number(el.dataset.rise) },
        {
          y: 0,
          duration: 1.05,
          ease: EASE,
          stagger: 0.08,
          clearProps: "transform",
        },
        0,
      );
      if (echoes.length) {
        tl.fromTo(
          echoes,
          {
            y: (_: number, el: SVGElement) => -Number(el.dataset.drop),
            opacity: 0,
          },
          {
            y: 0,
            opacity: 1,
            duration: 1.1,
            ease: EASE,
            stagger: 0.09,
            clearProps: "transform,opacity",
          },
          0.35,
        );
      }
      return tl;
    }

    case "intro": {
      if (!block) return null;
      tl.fromTo(
        block,
        { autoAlpha: 0, y: 16 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.9,
          ease: EASE,
          clearProps: "transform",
        },
      );
      return tl;
    }

    case "form": {
      if (!block) return null;
      const fields = block.querySelectorAll<HTMLElement>("[data-enter-field]");
      fields.forEach((field, i) => {
        const at = i * FIELD_GAP;
        const label = field.querySelector("label");
        const input = field.querySelector(".contact-field");
        if (label) {
          tl.fromTo(
            label,
            { autoAlpha: 0, y: 10 },
            {
              autoAlpha: 1,
              y: 0,
              duration: 0.7,
              ease: EASE,
              clearProps: "transform",
            },
            at,
          );
        }
        // the rule, drawn from the left: the field is empty, so its clip
        // shows nothing else
        if (input) {
          tl.fromTo(
            input,
            { clipPath: "inset(0% 100% 0% 0%)" },
            {
              clipPath: "inset(0% 0% 0% 0%)",
              duration: 0.9,
              ease: "power2.inOut",
              clearProps: "clipPath",
            },
            at + 0.1,
          );
        }
      });
      const send = block.querySelector("[data-enter-send]");
      if (send) {
        tl.fromTo(
          send,
          { autoAlpha: 0, y: 12 },
          {
            autoAlpha: 1,
            y: 0,
            duration: 0.8,
            ease: EASE,
            clearProps: "transform",
          },
          fields.length * FIELD_GAP + 0.25,
        );
      }
      return tl;
    }

    case "direct": {
      if (!block) return null;
      const items = block.querySelectorAll("[data-enter-item]");
      if (!items.length) return null;
      tl.fromTo(
        items,
        { autoAlpha: 0, y: 12 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: EASE,
          stagger: LINE_GAP,
          clearProps: "transform",
        },
      );
      return tl;
    }

    case "footer": {
      if (!block) return null;
      tl.fromTo(
        block,
        { autoAlpha: 0, y: 8 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.8,
          ease: EASE,
          clearProps: "transform",
        },
      );
      return tl;
    }

    // the canvas half's, as values ./ContactScene reads
    case "figure":
      tl.fromTo(
        contactEntrance,
        { figure: 0 },
        { figure: 1, duration: 1.5, ease: EASE },
      );
      return tl;

    case "ring":
      tl.fromTo(
        contactEntrance,
        { ring: 0 },
        { ring: 1, duration: 1.3, ease: "back.out(1.5)" },
      );
      return tl;
  }
}

/**
 * The section's arrival: see the header. `stage` is ./ContactContent's root;
 * `underWorks` whether it is laid over the Works section (anywhere else there
 * is no water, and it simply plays its entrance once it is seen); `ready`
 * whether the title has been measured and drawn, which the entrance needs.
 */
export function useContactArrival(
  stage: RefObject<HTMLDivElement | null>,
  { underWorks, ready }: { underWorks: boolean; ready: boolean },
) {
  /** whether the entrance has played since the section was last left */
  const played = useRef(false);
  const entrance = useRef<Entrance | null>(null);

  // ── the entrance ──────────────────────────────────────────────────────
  useGSAP(
    () => {
      const root = stage.current;
      if (!root || !ready) return;

      const mm = gsap.matchMedia();

      mm.add(
        // GSAP only calls this while at least one condition matches, so
        // `below` is there to make it run at all under `lg`
        {
          lg: LG_QUERY,
          below: `not all and ${LG_QUERY}`,
          reduce: "(prefers-reduced-motion: reduce)",
        },
        (ctx) => {
          const { lg, reduce } = ctx.conditions as {
            lg: boolean;
            reduce: boolean;
          };
          if (reduce) return;

          const pick = (phase: Phase) =>
            root.querySelector<HTMLElement>(`[data-enter='${phase}']`);
          const phases = lg
            ? (Object.keys(PHASES) as Phase[])
            : STACK.map((s) => s.phase);

          const parts = phases.flatMap((phase) => {
            const block = pick(phase);
            const tl = build(phase, block, !lg);
            return tl ? [{ phase, block, tl }] : [];
          });

          if (lg) {
            const all = gsap.timeline({ paused: true });
            parts.forEach(({ phase, tl }) => all.add(tl, PHASES[phase]));
            // rebuilt while it shows (a resize across `lg`): simply there
            if (played.current) all.progress(1);

            entrance.current = {
              play() {
                if (played.current) return;
                played.current = true;
                all.play(0);
              },
              reset() {
                if (!played.current) return;
                played.current = false;
                all.pause(0);
              },
            };
            return () => {
              entrance.current = null;
            };
          }

          // — below `lg`: down the column in stack order, each block once it
          // is seen, never ahead of the one above it
          const queue = STACK.flatMap(({ phase, after }) => {
            const part = parts.find((p) => p.phase === phase);
            return part?.block ? [{ ...part, block: part.block, after }] : [];
          });
          const seen = new Set<Element>();
          let next = 0;
          let lastStart = -Infinity;
          let timer = 0;

          const pump = () => {
            timer = 0;
            if (!played.current) return;
            while (next < queue.length) {
              const { block, tl, after } = queue[next];
              if (!seen.has(block)) {
                // Already above the screen: jumped past without ever being
                // in view, which the observer never reports. Put in place,
                // so it can't hold up the blocks below.
                if (block.getBoundingClientRect().bottom > 0) return;
                io.unobserve(block);
                tl.progress(1);
              } else {
                const wait = lastStart + after * 1000 - performance.now();
                if (wait > 0) {
                  timer = window.setTimeout(pump, wait);
                  return;
                }
                tl.play(0);
                lastStart = performance.now();
              }
              next++;
            }
          };

          const io = new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                seen.add(entry.target);
                io.unobserve(entry.target);
              });
              if (!timer) pump();
            },
            { rootMargin: "0px 0px -12% 0px" },
          );
          const watch = () => queue.forEach(({ block }) => io.observe(block));

          if (played.current) {
            queue.forEach(({ tl }) => tl.progress(1));
            next = queue.length;
          } else {
            watch();
          }

          entrance.current = {
            play() {
              if (played.current) return;
              played.current = true;
              pump();
            },
            reset() {
              if (!played.current) return;
              played.current = false;
              clearTimeout(timer);
              timer = 0;
              queue.forEach(({ tl }) => tl.pause(0));
              seen.clear();
              next = 0;
              lastStart = -Infinity;
              io.disconnect();
              watch();
            },
          };

          return () => {
            io.disconnect();
            clearTimeout(timer);
            entrance.current = null;
          };
        },
      );

      return () => mm.revert();
    },
    { scope: stage, dependencies: [ready], revertOnUpdate: true },
  );

  // ── with the water ────────────────────────────────────────────────────
  useEffect(() => {
    const el = stage.current;
    if (!el) return;

    // Not over the Works section: no water, nothing hidden; the entrance
    // plays once a good part of the section is in view.
    if (!underWorks) {
      const io = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting) return;
          entrance.current?.play();
          if (played.current) io.disconnect();
        },
        { threshold: 0.3 },
      );
      io.observe(el);
      return () => io.disconnect();
    }

    el.dataset.arrive = "";

    // the stand-in for when there is no water to go by (see the header)
    let here = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        here = entry.isIntersecting;
      },
      { rootMargin: ARRIVE_MARGIN },
    );
    io.observe(el);

    // whether it has been left, for the entrance to play again
    let left = true;
    const away = new IntersectionObserver(
      ([entry]) => {
        left = !entry.isIntersecting;
      },
      { rootMargin: LEFT_MARGIN },
    );
    away.observe(el);

    let shown = -1;

    const tick = () => {
      const under = flight.active
        ? contactUnder(flight.submersion)
        : here
          ? 1
          : 0;

      if (under !== shown) {
        // `visibility` only where it changes, and the opacity off whole: the
        // stage keeps no layer of its own once it is all there
        if ((under > 0) !== (shown > 0)) {
          if (under > 0) el.dataset.shown = "";
          else {
            delete el.dataset.shown;
            resetSwap();
          }
          setContactArrived(under > 0);
          setWashCalmOn(under > 0);
        }
        el.style.opacity = under >= 1 ? "" : String(under);
        shown = under;
      }

      if (under > 0) entrance.current?.play();
      else if (left) entrance.current?.reset();
    };

    gsap.ticker.add(tick);

    return () => {
      gsap.ticker.remove(tick);
      io.disconnect();
      away.disconnect();
      el.style.opacity = "";
      delete el.dataset.shown;
      delete el.dataset.arrive;
      resetSwap();
      setContactArrived(false);
      setWashCalmOn(false);
    };
  }, [stage, underWorks]);
}
