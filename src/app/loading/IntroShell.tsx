import type { CSSProperties } from "react";
import { preload } from "react-dom";

import { doorRestRect } from "@/slices/Hero/scene-core/doorRest";

/**
 * The intro's first paint: the hero door's outline, exactly where the canvas
 * will draw it, with LOADING and the count either side of its foot. Plain
 * server HTML and CSS, so it is there before any of the app's script; see
 * ./intro for the whole sequence.
 *
 * Shown only under `html[data-intro]`, which the inline head script sets
 * (./headScript), so a page whose script never runs shows no loader at all.
 * <IntroController /> takes it from there: it writes the count, fades the
 * outline once the canvas has drawn its own, and hides the whole thing once
 * the reveal is over. Nothing here re-renders: it is not a client component.
 *
 * A page that opens down the Works tunnel gets the label and the count alone,
 * in the middle, and the whole of this is its black cover (`data-intro` is
 * `tunnel`; see globals.css).
 *
 * Where the door stands is {@link doorRestRect}, in `vh`, from the scene's own
 * params: the fov is vertical, so the door at rest is a fixed rect per
 * breakpoint whatever the screen's width. The whole door, down to its own
 * foot: below md the top step covers the last ~1vh of it, and the canvas
 * outline is drawn over the step while loading to match (see <Door />). The
 * rules are in globals.css, under `.intro-shell`.
 *
 * The outline is an SVG stroke rather than a CSS outline or border. Those are
 * snapped to whole pixels, which put the line up to a pixel inside the
 * canvas's at a pixel ratio above 1. A stroke lands where it is put, half
 * either side of the edge, as the canvas's line does. Its viewBox is one unit
 * wide and 100 tall, fitted (`meet`) into a box 100vh tall: the height always
 * decides, so one unit is 1vh at any width, and x = 0 is the middle.
 */

const WIDE = doorRestRect(false);
const COMPACT = doorRestRect(true);

/** the door's rect in the SVG's units (vh, from the middle) */
function DoorRect({ r, className }: { r: typeof WIDE; className: string }) {
  return (
    <rect
      className={className}
      x={r.center - r.width / 2}
      y={r.top}
      width={r.width}
      height={r.foot - r.top}
      vectorEffect="non-scaling-stroke"
    />
  );
}

/** the door's rect for both layouts, as numbers in vh; globals.css picks one */
const rectVars = {
  "--door-top-sm": COMPACT.top,
  "--door-h-sm": COMPACT.foot - COMPACT.top,
  "--door-w-sm": COMPACT.width,
  "--door-c-sm": COMPACT.center,
  "--door-top-md": WIDE.top,
  "--door-h-md": WIDE.foot - WIDE.top,
  "--door-w-md": WIDE.width,
  "--door-c-md": WIDE.center,
} as CSSProperties;

/**
 * Both faces, asked for by the HTML so that they come along with the page's
 * script rather than after it. What else the count waits for depends on where
 * the page opens, so the head script asks for it.
 */
function preloadFonts() {
  for (const face of ["Normal-Regular", "Extended-Black"]) {
    preload(`/fonts/PPMonument${face}.woff2`, {
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    });
  }
}

export default function IntroShell() {
  preloadFonts();

  return (
    <div
      id="intro"
      className="intro-shell"
      role="progressbar"
      aria-label="Loading"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
      // its value, and the count below, are written before hydration
      suppressHydrationWarning
      style={rectVars}
    >
      <svg
        className="intro-door"
        viewBox="-0.5 0 1 100"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden
        focusable="false"
      >
        <DoorRect r={COMPACT} className="intro-door-sm" />
        <DoorRect r={WIDE} className="intro-door-md" />
      </svg>
      <span className="intro-label" aria-hidden>
        Loading
      </span>
      <span className="intro-count" aria-hidden suppressHydrationWarning>
        000
      </span>
    </div>
  );
}
