"use client";

import type Lenis from "lenis";
import { closeDoorForm, useDoorForm } from "@/slices/Hero/scene/doorStretch";
import { closeWork, useDetail } from "@/slices/Works/scene/workDetail";
import { flyPageTo } from "@/slices/Works/scene/worksScroll";

/**
 * The page's sections, as the nav (<SiteNav />) goes to them.
 */
export const SECTIONS = [
  { label: "About", href: "#about" },
  { label: "Works", href: "#works" },
  { label: "Contact", href: "#contact" },
];

/**
 * Where `href`'s section lands, as a page scroll, or null when there is no
 * such section on the page (yet).
 *
 * `#` is the top. Anything else is where the browser itself would put the
 * element with that id: its top, less its `scroll-margin-top`. The sections
 * that start before they are worth landing on say so there, in CSS, so opening
 * the page at a hash and clicking the nav land on the same spot:
 *
 * - `#about` where the hero's camera flight ends, the foot of the hero, though
 *   the section is pulled up over it between md and lg;
 * - `#works` on the wall title, well into a section that starts over the About
 *   section's foot; see `sectionBox` in slices/Works.
 */
function sectionY(href: string): number | null {
  if (href === "#") return 0;

  const el = document.getElementById(href.slice(1));
  if (!el) return null;

  const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  const y = el.getBoundingClientRect().top + window.scrollY - margin;
  return Math.max(0, Math.round(y));
}

/**
 * Send the page to `href`'s section.
 *
 * Through Lenis rather than the browser's hash jump: Lenis owns the scroll and
 * would put a native jump back on its next frame, and flying there plays the
 * camera through on the way, as scrolling by hand does.
 */
function flyToSection(lenis: Lenis, href: string) {
  const y = sectionY(href);
  if (y !== null) flyPageTo(lenis, y);
}

/**
 * {@link flyToSection}, from wherever the page is. An open work holds the page
 * still (Lenis stopped), so it is put back first and the flight leaves once
 * ../../slices/Works/scene/WorksDetail has let the page go. The hero's door
 * holds it too while its form is open, and lets go at once: the flight leaves
 * as the door shuts.
 */
export function goToSection(lenis: Lenis | undefined, href: string) {
  if (!lenis) return;

  if (useDoorForm.getState().open) {
    closeDoorForm();
    lenis.start();
  }

  if (!useDetail.getState().held) {
    flyToSection(lenis, href);
    return;
  }

  closeWork();
  const off = useDetail.subscribe((s) => {
    if (s.held) return;
    off();
    flyToSection(lenis, href);
  });
}
