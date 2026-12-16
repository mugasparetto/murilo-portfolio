"use client";

import { useEffect, useId, useRef, type CSSProperties } from "react";
import { useLenis } from "lenis/react";

import { CLICK_SLOP, isPressClaimed } from "@/app/helpers/press";
import { SCROLL_KEYS, TYPING } from "@/app/helpers/scrollKeys";
import { useCoarsePointer } from "@/app/hooks/pointer";
import ContactForm, { LABEL } from "@/slices/Contact/scene/ContactForm";
import { useDetail } from "@/slices/Works/scene/workDetail";
import { flyPageTo } from "@/slices/Works/scene/worksScroll";

import { blockInset } from "./Name";
import {
  closeDoorForm,
  doorOpener,
  forgetDoorPanel,
  publishDoorPanel,
  useDoorForm,
} from "./doorStretch";

/**
 * The contact form inside the hero's door: the contact section's own form, on a
 * panel the size of the door once it has stretched.
 *
 * The panel is laid out whenever the door is measured and then only moved, cut
 * and shown, all of it from the frame loop: see ./doorStretch, which says how it
 * comes and goes. Everything in it is sized in `--u`, a 380th of the door's
 * height, so it fits that height on any screen. The floors on the type are what
 * stop it fitting on a short one, and there the panel is taller than the door
 * and the door follows it.
 *
 * While it is open the page is held still, as under an open work
 * (../../Works/scene/WorksDetail), and the same things let it go: the button,
 * Escape, a click beside it, or the nav. What was typed stays for next time.
 */

/** The door's width for its height, once open, and the least that takes two columns. */
const WIDTH = "max(calc(var(--door-h)*2.5),40rem)";

/** when the keyboard goes to the first field, in ms: as that field comes up */
const FOCUS_AFTER = 850;

/** what Tab stops at */
const TABBABLE =
  "a[href], button:not(:disabled), input:not([tabindex='-1']), textarea";

export default function DoorForm() {
  const open = useDoorForm((s) => s.open);
  const rest = useDoorForm((s) => s.rest);
  const lenis = useLenis();
  const coarse = useCoarsePointer();

  const panelRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const warpRef = useRef<SVGFEDisplacementMapElement>(null);
  const blurRef = useRef<SVGFEGaussianBlurElement>(null);

  // React's generated ids carry delimiters that aren't valid in `url(#…)`
  const id = `door-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  // ── handed to the frame loop ──────────────────────────────────────────
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    publishDoorPanel({ panel, sheet: sheetRef.current });

    const ro = new ResizeObserver(() =>
      publishDoorPanel({
        size: { w: panel.offsetWidth, h: panel.offsetHeight },
      }),
    );
    ro.observe(panel, { box: "border-box" });

    return () => {
      ro.disconnect();
      forgetDoorPanel();
      closeDoorForm();
    };
  }, []);

  // The filter redraws the whole sheet every frame it runs. A phone has no room
  // for that beside the scene, and there the form comes up without it.
  useEffect(() => {
    publishDoorPanel(
      coarse
        ? { warp: null, blur: null }
        : { warp: warpRef.current, blur: blurRef.current },
    );
  }, [coarse]);

  // ── the page, held under it ───────────────────────────────────────────
  // At the top, too: a little way down, the figure has climbed the steps into
  // the door, and further on the door has shut.
  useEffect(() => {
    if (!open || !lenis) return;

    lenis.stop();
    flyPageTo(lenis, 0, undefined, { force: true });

    return () => {
      // unless a work has taken it over meanwhile
      if (!useDetail.getState().held) lenis.start();
    };
  }, [open, lenis]);

  useEffect(
    () =>
      useDetail.subscribe((s) => {
        if (s.held) closeDoorForm();
      }),
    [],
  );

  // ── the ways out, and the keyboard kept inside ────────────────────────
  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;

    const focus = window.setTimeout(() => {
      // a field taking focus on a touch screen would bring the keyboard up
      const first = matchMedia("(pointer: coarse)").matches
        ? null
        : panel?.querySelector<HTMLElement>("input");
      (first ?? panel)?.focus({ preventScroll: true });
    }, FOCUS_AFTER);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeDoorForm();
        return;
      }

      const target = e.target instanceof Element ? e.target : null;

      if (e.key === "Tab" && panel) {
        const stops = [...panel.querySelectorAll<HTMLElement>(TABBABLE)];
        const first = stops[0];
        const last = stops[stops.length - 1];
        const inside = panel.contains(target) && target !== panel;
        const goTo = e.shiftKey
          ? !inside || target === first
            ? last
            : null
          : !inside || target === last
            ? first
            : null;
        if (goTo) {
          e.preventDefault();
          goTo.focus({ preventScroll: true });
        }
        return;
      }

      // Space is also how a button is pressed
      const pressing = e.key === " " && target?.closest("a, button");
      if (SCROLL_KEYS.has(e.key) && !pressing && !target?.closest(TYPING)) {
        e.preventDefault();
      }
    };

    // A click beside it, if it began there too and did not move: not a drag
    // that selected some text. One on a solid in the sky is claimed, and <Sky />
    // closes this itself if the press turned out not to turn it.
    let press: { x: number; y: number } | null = null;
    // The nav isn't beside it: its links close it themselves (goToSection).
    const outside = (e: Event) =>
      e.target instanceof Element &&
      !panel?.contains(e.target) &&
      !e.target.closest("nav");

    const onDown = (e: PointerEvent) => {
      press =
        e.isPrimary && e.button === 0 && outside(e) && !isPressClaimed(e)
          ? { x: e.clientX, y: e.clientY }
          : null;
    };
    const onClick = (e: MouseEvent) => {
      const from = press;
      press = null;
      if (!from || !outside(e)) return;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP)
        return;
      closeDoorForm();
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("click", onClick);

    return () => {
      window.clearTimeout(focus);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("click", onClick);

      // back to the button it was opened from, unless something else has
      // taken the keyboard meanwhile. `inert` may already have dropped it.
      const active = document.activeElement;
      if (!active || active === document.body || panel?.contains(active)) {
        requestAnimationFrame(() =>
          doorOpener()?.focus({ preventScroll: true }),
        );
      }
    };
  }, [open]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      tabIndex={-1}
      inert={!open}
      className="door-form @container pointer-events-auto fixed top-0 left-0 z-2 flex w-[min(calc(100%-2*var(--block-inset)),var(--door-w))] outline-none md:w-[min(calc(100%-2*var(--block-inset-md)),var(--door-w))]"
      style={
        {
          ...blockInset,
          "--door-h": `${rest.h}px`,
          "--door-w": WIDTH,
          "--u": `${rest.h / 380}px`,
          minHeight: rest.h,
          willChange: "transform",
          // shown by the frame loop, once it has been put over the door
          visibility: "hidden",
        } as CSSProperties
      }
    >
      <svg aria-hidden className="absolute size-0">
        <filter
          id={`${id}-warp`}
          x="-5%"
          y="-10%"
          width="110%"
          height="120%"
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.006 0.016"
            numOctaves={2}
            seed={7}
            result="fluid"
          />
          <feDisplacementMap
            ref={warpRef}
            in="SourceGraphic"
            in2="fluid"
            scale={0}
            xChannelSelector="R"
            yChannelSelector="G"
          />
          <feGaussianBlur ref={blurRef} stdDeviation={0} />
        </filter>
      </svg>

      <div
        ref={sheetRef}
        className="flex w-full flex-col gap-[max(16px,calc(30*var(--u)))] px-[max(20px,calc(38*var(--u)))] py-[max(17px,calc(27*var(--u)))]"
      >
        <header className="door-item flex items-center justify-between gap-4">
          <h2
            id={`${id}-title`}
            className="m-0 font-display text-[max(18px,calc(25*var(--u)))] leading-none font-extrabold text-black uppercase"
          >
            Get in touch
          </h2>

          <button
            type="button"
            onClick={closeDoorForm}
            className={`${LABEL} -m-2.5 flex cursor-pointer items-center gap-2 p-2.5 outline-black focus-visible:outline-2 focus-visible:-outline-offset-2`}
          >
            Close
            <svg
              aria-hidden
              viewBox="0 0 10 10"
              className="size-[0.8em]"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path d="M1 1L9 9M9 1L1 9" />
            </svg>
          </button>
        </header>

        <ContactForm layout="door" labelledBy={`${id}-title`} />
      </div>
    </div>
  );
}
