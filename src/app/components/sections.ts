"use client";

import type Lenis from "lenis";
import { closeDoorForm, useDoorForm } from "@/slices/Hero/scene/doorStretch";
import { closeWork, useDetail } from "@/slices/Works/scene/workDetail";
import {
  flyPageTo,
  flyToWorks,
  worksEntry,
  worksScrollY,
} from "@/slices/Works/scene/worksScroll";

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
 * - `#` is the top.
 * - `#about` lands where the hero's camera flight ends — the About section's
 *   top without the negative margin that pulls it up over the hero's foot
 *   between md and lg, i.e. the foot of the hero at every width.
 * - `#works` lands on the wall title, the HUD's zero; see `worksEntry`. Null
 *   until the section has measured itself.
 * - anything else goes to the element with that id, if there is one.
 */
function sectionY(href: string): number | null {
  if (href === "#") return 0;

  if (href === "#works") {
    const y = worksScrollY(worksEntry());
    return y > 0 ? y : null;
  }

  const el = document.getElementById(href.slice(1));
  if (!el) return null;

  const lead =
    href === "#about" ? parseFloat(getComputedStyle(el).marginTop) : 0;
  const y = el.getBoundingClientRect().top + window.scrollY - (lead || 0);
  return Math.max(0, Math.round(y));
}

/**
 * Send the page to `href`'s section.
 *
 * Through Lenis rather than the browser's hash jump: Lenis owns the scroll and
 * would put a native jump back on its next frame, and flying there plays the
 * camera through on the way, as scrolling by hand does. `#works` goes through
 * `flyToWorks`, which lands just past the moment so the HUD's count has
 * turned over.
 */
function flyToSection(lenis: Lenis, href: string) {
  if (href === "#works") {
    flyToWorks(lenis, worksEntry());
    return;
  }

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
