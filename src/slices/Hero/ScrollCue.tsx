"use client";

import { useEffect, useState, type CSSProperties } from "react";

import { intro, onCue } from "@/app/loading/intro";

import { GLASS } from "./scene/Headline";
import { useDoorForm } from "./scene/doorStretch";
import { blockInset } from "./scene/Name";

/** how far the page has to move before the cue counts as heard, in px */
const DISMISS_AT = 40;

/**
 * Held back on first paint so it arrives after the name and headline. Only
 * where the page has no intro; the intro says when, where there is one.
 */
const ENTER_DELAY = 1200;

/** how many chevrons go round: the loop in globals.css is cut for three */
const CHEVRONS = 3;

/**
 * Where the patch behind the cue shows: whole behind the row and gone by its
 * box's edges, with the ramps rounded off like the headline's. The left one
 * ends where the text starts. There is none on the right, where the box ends at
 * the screen's edge: the margin is so narrow that a fade there only brought
 * back stubs of the grid's lines.
 */
const glassMask: CSSProperties = {
  maskImage: [
    "linear-gradient(to right, transparent, rgb(0 0 0 / 0.2) 15px, rgb(0 0 0 / 0.8) 45px, #000 60px)",
    "linear-gradient(to bottom, transparent, rgb(0 0 0 / 0.2) 9px, rgb(0 0 0 / 0.8) 26px, #000 35px, #000 calc(100% - 35px), rgb(0 0 0 / 0.8) calc(100% - 26px), rgb(0 0 0 / 0.2) calc(100% - 9px), transparent)",
  ].join(", "),
  maskComposite: "intersect",
};

/**
 * The "there's more below" hint in the hero's bottom-right corner.
 *
 * It's the counterweight to the rest of the fold: the headline and CTA hang
 * off the left edge of the name block, the nav sits bottom-centre at md and
 * bottom-left below it, and this takes the one corner left, at the same height
 * as the nav, so the two read as one row. It ends where the name does, at the
 * inset the headline starts from on the left.
 *
 * Plain DOM with no driver: unlike the name and headline it doesn't travel
 * with the camera. It leaves as soon as the reader starts scrolling and comes
 * back at the top, which a threshold toggle does with one write per crossing
 * — no per-frame work, and nothing for the About backdrop to clip.
 *
 * The patch behind it and the row fade separately, rather than through one
 * opacity on the box around them: a `backdrop-filter` can't see past an ancestor
 * that isn't fully opaque, so its blur would only snap in once the fade ended.
 *
 * The motion is in globals.css, under `scroll-cue-chevron`.
 */
export default function ScrollCue() {
  const [atTop, setShown] = useState(false);
  // and not while the page is held under the door's form
  const held = useDoorForm((s) => s.open);
  const shown = atTop && !held;

  useEffect(() => {
    let ready = false;
    const update = () => setShown(ready && window.scrollY < DISMISS_AT);

    // a reload partway down the page keeps it hidden from the start, rather
    // than fading it in over the About section
    const enter = () => {
      ready = true;
      update();
    };
    const skipped = intro.mode !== "hero";
    const timer = skipped ? window.setTimeout(enter, ENTER_DELAY) : 0;
    const offCue = skipped ? () => {} : onCue(enter);

    window.addEventListener("scroll", update, { passive: true });
    return () => {
      window.clearTimeout(timer);
      offCue();
      window.removeEventListener("scroll", update);
    };
  }, []);

  // `visibility` goes with the opacity, so a cue that has left leaves no blur
  // for the compositor to redo every frame
  const fade = `transition-[opacity,visibility] duration-700 ease-out ${shown ? "visible opacity-100" : "invisible opacity-0"}`;

  return (
    <div
      aria-hidden
      // bottom and height match <SiteNav />'s box at each tier — 40px at the
      // inset below md, the 50px pill 24px up from md — so the cue sits on the
      // nav's centre line.
      // --cue-right is the headline's inset, so past the name's 1920px cap
      // (TITLE_MAX) it stays with the name's edge
      className={`pointer-events-none fixed right-(--cue-right) bottom-(--block-inset) z-1 h-10 transition-[translate] duration-700 ease-out select-none [--cue-right:var(--block-inset)] md:bottom-6 md:[--cue-right:max(var(--block-inset-md),calc((100vw-1920px)/2))] md:h-12.5 ${shown ? "translate-y-0" : "translate-y-2"}`}
      style={blockInset}
    >
      {/* the terrain's grid runs right through this corner, so it gets the
          headline's glass. It reaches the screen's edge on the right */}
      <div
        data-intro-paint-too=""
        className={`absolute -inset-y-6 -left-15 -right-(--cue-right) ${GLASS} ${fade}`}
        style={glassMask}
      />

      <div
        data-intro-paint-too=""
        className={`relative flex h-full items-center gap-3 ${fade}`}
      >
        {/* on two lines between md and lg, where one would run under the nav:
            it's centred by then, and a portrait tablet leaves little beside it */}
        <span className="text-[0.625rem] tracking-[0.2em] text-white/80 uppercase md:text-xs md:max-lg:text-right md:max-lg:leading-3.5">
          Scroll to <br className="hidden md:max-lg:inline" />
          explore
        </span>

        {/* chevrons rolling down the page: two on show, and a third so that one
            can come in as another leaves. The box is the height of two */}
        <span className="relative block h-[calc(0.4375rem+var(--step))] w-3 [--step:0.625rem]">
          {Array.from({ length: CHEVRONS }, (_, i) => (
            <svg
              key={i}
              viewBox="0 0 12 7"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.25}
              className="scroll-cue-chevron absolute top-0 left-0 block h-[0.4375rem] w-full text-white"
              style={{ "--i": i } as CSSProperties}
            >
              {/* out to the box's sides, so its ink ends where the name's does */}
              <path d="M.5 .5 6 6 11.5 .5" />
            </svg>
          ))}
        </span>
      </div>
    </div>
  );
}
