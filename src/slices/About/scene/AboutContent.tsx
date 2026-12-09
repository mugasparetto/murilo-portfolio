"use client";

import {
  CSSProperties,
  RefObject,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Content, KeyTextField } from "@prismicio/client";

import gsap from "gsap";
import SplitText from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

import Magnet from "./Magnet";
import { useEdgeLight } from "./edgeLight";
import SolidIcon, { solidForRow } from "./SolidIcon";
import { measureAboutExit, publishAboutExit } from "./aboutExit";
import { measureFaceSlot, publishFaceSlot } from "./faceSlot";
import {
  aboutOnScreen,
  aboutOnScreenOnServer,
  onAboutVisibility,
} from "./aboutVisibility";

gsap.registerPlugin(useGSAP, SplitText);

/**
 * The fields of the slice that reach the DOM. The meta list (where, when,
 * since) is design rather than copy and stays hard-coded below.
 *
 * The slice's `description` is not one of them: the v5 composition has no
 * paragraph, and the headline says it all on its own.
 */
type Props = {
  /**
   * The section, for the two page positions <Scene /> is placed from — see
   * ./faceSlot and ./aboutExit. Only read from a passive effect: it is a ref to
   * this component's *parent*, so it is still null during layout.
   */
  sectionRef: RefObject<HTMLElement | null>;
  title: KeyTextField;
  numbers: Content.AboutSliceDefaultPrimary["numbers"];
  skills: Content.AboutSliceDefaultPrimary["skills"];
};

/**
 * The About section's copy — the "v5" composition: one still screen around the
 * face, nothing pinned and nothing scrolled through.
 *
 * The section's other halves are scene geometry and stay there: the giant
 * "ABOUT" with its stroked echoes is <Title />, the grid is <Lines />, the
 * sliced face is <Head /> (centred, which is what the columns here are
 * mirrored around), and the bar along the bottom is <SiteNav />.
 *
 * ── Layout ────────────────────────────────────────────────────────────────
 *
 * From `lg` up the section is exactly one screen and the four blocks are
 * placed in it, mirrored around the face:
 *
 * - top left, the headline;
 * - bottom left, the stat cards: interlocking, each notched towards the
 *   middle of the cluster, with the dodecahedron turning in the gap;
 * - top right, the services, an accordion with one row always open, each row
 *   led by its own small solid, turning;
 * - bottom right, the meta list — where, what time it is there, since when.
 *
 * Every figure is the design frame's own (1906 × 947). Positions are shares of
 * the screen, anchored to the edge each block hangs off, so the margins hold
 * on any window shape. Sizes are in `--u`, one design pixel: the frame fitted
 * inside the screen, `min(100cqw / 1906, 100cqh / 947)`, so the type scales
 * with the window and a short or very wide one can't push a block into the
 * face. The stat cluster has a unit of its own, `--k`, one pixel of its 514px
 * design width, so the cards keep their shape at any size, column included.
 *
 * Both units are unregistered custom properties holding container-query
 * lengths, which is the point of them: a `cqw` inside one resolves where it is
 * *used*, against that element's container. So `--u` is declared on the root
 * (a size container from `lg` up) and `--k` on the cluster (an inline-size
 * container), and every descendant that reads one is measuring the right box.
 *
 * Below `lg` the blocks stack in source order — headline, the hole the face
 * sits in, cards, services, meta — and `--u` is a flat 0.75px, with the type
 * given floors where that would be too small to read.
 */

/** The `lg` breakpoint, in a form a media query in script can use. */
const LG_QUERY = "(min-width: 64.5625rem)";

/**
 * The translucent black behind the stat cards, as the design draws it.
 *
 * NB the blur only works while nothing above the card is a backdrop root —
 * an ancestor with opacity below 1, a filter, a clip-path or a mask cuts the
 * backdrop off at that ancestor. Which is why the arrival fades the card's
 * *children* and only moves the card itself; see {@link useArrival}.
 */
const PLATE = "bg-[rgba(8,8,8,0.55)] backdrop-blur-lg";

/** v5's ease, `cubic-bezier(.2, .7, .2, 1)`, for the CSS transitions. */
const EASE_CSS = "ease-[cubic-bezier(0.2,0.7,0.2,1)]";

/** …and the GSAP curve closest to it, for the arrival. */
const EASE = "power3.out";

/* --------------------------------------------------------------------------
   The column's foot, below `lg`
   -------------------------------------------------------------------------- */

/**
 * The room left under the last block in the column, which is what the page
 * ends on below `lg`.
 *
 * <SiteNav /> is fixed to the bottom left, so the last thing in the column has
 * to clear it: the bar's own inset (`--block-inset` below md, `1.5rem` from md
 * up — the larger of the two, one figure serving both), the bar itself (a
 * 2.5rem square below md, a row of links a shade under 3rem from md up), and a
 * little air over it.
 */
const NAV_CLEAR_SM = "calc(max(var(--block-inset), 1.5rem) + 3rem + 1.25rem)";

/**
 * How far the section's foot is pulled up into the last block, below `lg`.
 *
 * The foot is what the Works flight is timed off (see ./aboutExit and the
 * Works section's overlap), and below `lg` the column ends right on it — so
 * without this, on the frame the tunnel took over, the last block sat in the
 * top quarter of the screen with empty grid under it. Ending the box this much
 * higher than its content starts the flight that much sooner, and the block
 * rides on up over the throat as the wall's title comes in under it.
 *
 * A negative margin on the last block, not a shorter section: the root is a
 * flex column below `lg`, so the margin comes off its height rather than
 * collapsing through it.
 */
const FOOT_PULL_SM = "35vh";

/* --------------------------------------------------------------------------
   The stat cards' shapes
   -------------------------------------------------------------------------- */

/** A card in the design: 248 × 177 of the cluster's 514 × 372, radius 12. */
const CARD_W = 248;
const CARD_H = 177;
const CARD_R = 12;

/** The notch each card has cut out of the corner facing the middle. */
const NOTCH_W = 62;
const NOTCH_H = 45;

/** A corner of the cluster — where a card sits, and the way its copy hangs. */
type Corner = "tl" | "bl" | "br" | "tr";

/**
 * The order the cards fill the cluster in: the design's three — top left,
 * bottom left, bottom right, which leaves the top right open over the solid —
 * and then that last corner for a fourth.
 */
const STAT_CORNERS: readonly Corner[] = ["tl", "bl", "br", "tr"];

/** The notch is always in the corner facing the middle, i.e. the opposite one. */
const NOTCH_OF: Record<Corner, Corner> = {
  tl: "br",
  bl: "tr",
  br: "tl",
  tr: "bl",
};

/** A card's outline, clockwise from its top left, before rounding. */
function notchedOutline(notch: Corner): [number, number][] {
  const w = CARD_W;
  const h = CARD_H;
  const nw = NOTCH_W;
  const nh = NOTCH_H;

  switch (notch) {
    case "br":
      return [
        [0, 0],
        [w, 0],
        [w, h - nh],
        [w - nw, h - nh],
        [w - nw, h],
        [0, h],
      ];
    case "tr":
      return [
        [0, 0],
        [w - nw, 0],
        [w - nw, nh],
        [w, nh],
        [w, h],
        [0, h],
      ];
    case "tl":
      return [
        [nw, 0],
        [w, 0],
        [w, h],
        [0, h],
        [0, nh],
        [nw, nh],
      ];
    case "bl":
      return [
        [0, 0],
        [w, 0],
        [w, h],
        [nw, h],
        [nw, h - nh],
        [0, h - nh],
      ];
  }
}

/**
 * A closed polygon with every corner rounded to `r`, as a path, scaled by
 * `sx` and `sy` on the way out.
 *
 * The scale is for the clip path, which is written in `objectBoundingBox`
 * units: the card's 248 × 177 squeezed into a unit square. That squeeze is
 * uneven, so a circular corner has to go in as an ellipse — `r / 248` across
 * and `r / 177` down — to come back out of it round. Convex corners sweep
 * clockwise and the notch's inner corner the other way, which the sign of the
 * turn decides.
 */
function roundedPath(pts: [number, number][], r: number, sx = 1, sy = 1) {
  const n = pts.length;
  const f = (v: number) => +v.toFixed(5);
  let d = "";

  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[(i - 1 + n) % n];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];

    const l1 = Math.hypot(x1 - x0, y1 - y0);
    const l2 = Math.hypot(x2 - x1, y2 - y1);
    const d1 = [(x1 - x0) / l1, (y1 - y0) / l1];
    const d2 = [(x2 - x1) / l2, (y2 - y1) / l2];
    const rr = Math.min(r, l1 / 2, l2 / 2);

    const ax = x1 - d1[0] * rr;
    const ay = y1 - d1[1] * rr;
    const bx = x1 + d2[0] * rr;
    const by = y1 + d2[1] * rr;
    const sweep = d1[0] * d2[1] - d1[1] * d2[0] > 0 ? 1 : 0;

    d +=
      `${i ? "L" : "M"}${f(ax * sx)} ${f(ay * sy)}` +
      `A${f(rr * sx)} ${f(rr * sy)} 0 0 ${sweep} ${f(bx * sx)} ${f(by * sy)}`;
  }

  return d + "Z";
}

/** Each notch's outline, in the card's own 248 × 177 — for the stroke. */
const OUTLINE = Object.fromEntries(
  STAT_CORNERS.map((c) => [c, roundedPath(notchedOutline(c), CARD_R)]),
) as Record<Corner, string>;

/** …and in the unit square, for the clip path the plate is cut with. */
const CLIP = Object.fromEntries(
  STAT_CORNERS.map((c) => [
    c,
    roundedPath(notchedOutline(c), CARD_R, 1 / CARD_W, 1 / CARD_H),
  ]),
) as Record<Corner, string>;

/** There is only ever one About section, so the clip paths' ids can be fixed. */
const clipId = (notch: Corner) => `about-notch-${notch}`;

/** …and so can the edge lights' — see ./edgeLight. */
const edgeId = (corner: Corner) => `about-edge-${corner}`;

/** The edge light's radius, in the card's own units (it is 248 wide). */
const EDGE_LIGHT_R = 170;

/**
 * The same light on the services' rules, as CSS: a 1px line laid over a row's
 * border, painted with a gradient centred on the pointer (`--lx`/`--ly`, set by
 * ./edgeLight) and shown while the list is lit. The radius is the cards' light
 * in proportion to the list's 600 design px; the stops are the cards' own (see
 * the `<radialGradient>` in StatCard) — change one, change both.
 */
const RULE_LIGHT =
  "pointer-events-none absolute inset-x-0 h-px transition-opacity duration-500 " +
  "opacity-[var(--edge-lit,0)] " +
  "bg-[radial-gradient(circle_calc(240*var(--u))_at_var(--lx,-9999px)_var(--ly,-9999px),#fff,rgba(255,255,255,0.75)_45%,transparent)]";

/** Where a card sits in the cluster, and which corner its copy hangs in. */
const CARD_PLACE: Record<Corner, string> = {
  tl: "left-0 top-0 justify-start items-start",
  bl: "left-0 bottom-0 justify-end items-start",
  br: "right-0 bottom-0 justify-end items-end text-right",
  tr: "right-0 top-0 justify-start items-end text-right",
};

/**
 * A stat as authored — "8+", "50+" — split around its number, so the digits
 * can count up while whatever is either side of them stays put. A value with
 * no digits in it is shown as it is, and doesn't count.
 */
function splitStat(value: string) {
  const m = /^(\D*)(\d+)([\s\S]*)$/.exec(value);
  return m ? { before: m[1], digits: m[2], after: m[3] } : null;
}

/* --------------------------------------------------------------------------
   The clock
   -------------------------------------------------------------------------- */

/** London, since the line above it says that's where the clock is. */
const TIME_ZONE = "Europe/London";

/** Built once: the clock restarts every time the section comes back on screen. */
const TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * The time in London, ticking — but only while the section is on screen.
 *
 * Null until the first client tick: the server has no business guessing a
 * clock, and rendering one would be a hydration mismatch on every load.
 */
function useLocalTime() {
  const [time, setTime] = useState<string | null>(null);

  const onScreen = useSyncExternalStore(
    onAboutVisibility,
    aboutOnScreen,
    aboutOnScreenOnServer,
  );

  useEffect(() => {
    if (!onScreen) return;

    const tick = () => setTime(TIME_FORMAT.format(new Date()));

    tick();
    const id = setInterval(tick, 1000);

    return () => clearInterval(id);
  }, [onScreen]);

  return time;
}

/**
 * The clock, on its own so that its tick re-renders a text node rather than
 * the section and every solid in it.
 */
function LocalTime() {
  const time = useLocalTime();

  return (
    // the width is reserved so the row can't jog as the digits change
    <span className="inline-block min-w-[7ch] tabular-nums">
      {time ?? "--:--:--"}
    </span>
  );
}

/* --------------------------------------------------------------------------
   The arrival
   -------------------------------------------------------------------------- */

/**
 * The section's entrance, in phases: the headline's words rise out of their
 * masks; the services stack up a row at a time, each rising into place as it
 * fades in, the open one first with its copy settling before the
 * next row arrives under it; the cards
 * and the solid rise in together as one block while the numbers count up;
 * and the meta list closes it.
 *
 * From `lg` up it is one entrance for the whole screen, played once most of the
 * section is in view, each phase starting as the one before it is finishing —
 * see {@link PHASES}. Below `lg` the blocks are screens apart, so each plays
 * its own part as it comes up the page.
 *
 * Once, and never in reverse: this is a section arriving, not a scroll effect.
 * Nothing at all for reduced motion — the copy is simply there.
 *
 * Every tween hands its transform back when it finishes. A leftover
 * `translate(0px, 0px)` takes a subtree off the pixel grid, and the hairlines
 * here are exactly what can't survive that.
 */
/**
 * Where each phase starts in the `lg` entrance, as GSAP positions. The services
 * come in while the headline's last words are still rising; every phase after
 * that overlaps the end of the one before by a little, so the screen builds in
 * order without ever stopping.
 */
const PHASES = {
  headline: 0,
  services: 0.6,
  cards: ">-0.45",
  meta: ">-0.6",
} as const;

/** The gap between two service rows unrolling, and the open row's extra hold. */
const ROW_GAP = 0.3;
const OPEN_ROW_HOLD = 0.3;

function useArrival(root: RefObject<HTMLDivElement | null>) {
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;

      const mm = gsap.matchMedia();

      mm.add(
        { lg: LG_QUERY, reduce: "(prefers-reduced-motion: reduce)" },
        (ctx) => {
          const { lg, reduce } = ctx.conditions as {
            lg: boolean;
            reduce: boolean;
          };
          if (reduce) return;

          const q = gsap.utils.selector(el);
          // below `lg` every block is its own timeline, held until it's seen
          const paused = !lg;

          const parts: {
            phase: keyof typeof PHASES;
            block: Element;
            tl: gsap.core.Timeline;
          }[] = [];

          // — the headline: word by word, each rising out of its own mask
          const headline = el.querySelector("[data-arrive='headline']");
          if (headline) {
            const split = SplitText.create(headline, {
              type: "words",
              mask: "words",
            });
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              split.words,
              { yPercent: 100 },
              {
                yPercent: 0,
                duration: 1.1,
                ease: EASE,
                stagger: 0.035,
                clearProps: "transform",
              },
            );
            parts.push({ phase: "headline", block: headline, tl });
          }

          // — the services, stacking up: each row fades in as it rises a little
          // into its place, one after another. The open row goes first and gets
          // a beat of its own — its description and tags settle in it — before the
          // next row flies in under it. The list's closing line comes in last.
          const services = el.querySelector<HTMLElement>(
            "[data-arrive='services']",
          );
          if (services) {
            const tl = gsap.timeline({ paused });
            let at = 0;

            q("[data-arrive='services'] > li").forEach((row) => {
              tl.fromTo(
                row,
                { autoAlpha: 0, y: 24 },
                {
                  autoAlpha: 1,
                  y: 0,
                  duration: 0.8,
                  ease: EASE,
                  clearProps: "transform",
                },
                at,
              );
              at += ROW_GAP;

              const open = row.querySelector("[aria-expanded='true']");
              const panel =
                open && row.querySelector("[role='region'] > div > div");
              if (panel) {
                tl.fromTo(
                  panel.children,
                  { autoAlpha: 0, y: 10 },
                  {
                    autoAlpha: 1,
                    y: 0,
                    duration: 0.7,
                    ease: EASE,
                    stagger: 0.12,
                    clearProps: "transform",
                  },
                  at,
                );
                at += OPEN_ROW_HOLD;
              }
            });

            tl.fromTo(
              services,
              { borderBottomColor: "rgba(255,255,255,0)" },
              {
                borderBottomColor: "rgba(255,255,255,0.5)",
                duration: 0.5,
                ease: "power1.out",
                clearProps: "borderBottomColor",
              },
              at,
            );

            parts.push({ phase: "services", block: services, tl });
          }

          // — the cards and the solid, as one block: the cluster rises while
          // everything in it fades in together, and the numbers count up.
          //
          // The rise is on the cluster and the fade on what is inside it,
          // never on the cluster itself: an ancestor below full opacity is a
          // backdrop root, so the cards' blur would switch off for the length
          // of the fade and pop back in at the end. See {@link PLATE}.
          const cluster = el.querySelector("[data-arrive='cards']");
          if (cluster) {
            const tl = gsap.timeline({ paused });
            const cards = q("[data-stat-card]");

            tl.fromTo(
              cluster,
              { y: 24 },
              { y: 0, duration: 1, ease: EASE, clearProps: "transform" },
              0,
            );
            tl.fromTo(
              [
                ...cards.flatMap((card) => [...card.children]),
                ...q("[data-stat-solid]"),
              ],
              { autoAlpha: 0 },
              { autoAlpha: 1, duration: 0.8, ease: "power1.out" },
              0,
            );

            cards.forEach((card) => {
              // The text node React rendered, written in place rather than
              // replaced, so React still owns the node it thinks it does.
              const digits = card.querySelector<HTMLElement>("[data-count]");
              const text = digits?.firstChild;
              if (digits && text) {
                const end = Number(digits.dataset.count);
                const count = { v: 0 };
                tl.fromTo(
                  count,
                  { v: 0 },
                  {
                    v: end,
                    duration: 1.3,
                    ease: EASE,
                    onUpdate: () => {
                      text.nodeValue = String(Math.round(count.v));
                    },
                    onStart: () => {
                      text.nodeValue = "0";
                    },
                  },
                  0.2,
                );
                // reverted mid-count (a resize across `lg`): put the real
                // figure back rather than leave the one it stopped on
                ctx.add(() => () => {
                  text.nodeValue = String(end);
                });
              }
            });

            parts.push({ phase: "cards", block: cluster, tl });
          }

          // — the meta list, a line at a time
          const meta = el.querySelector("[data-arrive='meta']");
          if (meta) {
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              q("[data-arrive='meta'] > li"),
              { autoAlpha: 0, y: 10 },
              {
                autoAlpha: 1,
                y: 0,
                duration: 0.8,
                ease: EASE,
                stagger: 0.12,
                clearProps: "transform",
              },
            );
            parts.push({ phase: "meta", block: meta, tl });
          }

          let io: IntersectionObserver;

          if (lg) {
            // one entrance for the whole screen, phase by phase
            const all = gsap.timeline({ paused: true });
            parts.forEach(({ phase, tl }) => all.add(tl, PHASES[phase]));

            io = new IntersectionObserver(
              ([entry]) => {
                if (!entry.isIntersecting) return;
                io.disconnect();
                all.play();
              },
              { threshold: 0.7 },
            );
            io.observe(el);
          } else {
            const byBlock = new Map(parts.map((p) => [p.block, p.tl]));

            io = new IntersectionObserver(
              (entries) =>
                entries.forEach((entry) => {
                  if (!entry.isIntersecting) return;
                  io.unobserve(entry.target);
                  byBlock.get(entry.target)?.play();
                }),
              { rootMargin: "0px 0px -12% 0px" },
            );
            parts.forEach(({ block }) => io.observe(block));
          }

          return () => io.disconnect();
        },
      );

      return () => mm.revert();
    },
    { scope: root },
  );
}

/* --------------------------------------------------------------------------
   The pieces
   -------------------------------------------------------------------------- */

/**
 * The globe, traced from the design's vector (node 1390-552).
 *
 * Figma draws it as sixteen separate wedges rather than a disc with strokes cut
 * out of it, so the graticule is the gaps between them and the icon carries no
 * assumption about what colour sits behind it.
 */
function GlobeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill="currentColor"
        d="M12.45 0.02L12.45 7.167C14.257 7.126 15.986 6.837 17.538 6.319C16.546 2.791 14.652 0.32 12.45 0.02ZM12.45 23.98C14.652 23.68 16.546 21.209 17.538 17.681C15.986 17.163 14.257 16.874 12.45 16.833L12.45 23.98ZM21.818 5.092C20.892 5.813 19.809 6.414 18.611 6.883C18.949 8.316 19.142 9.888 19.175 11.551L24 11.551C23.909 9.155 23.115 6.932 21.818 5.092ZM21.269 19.633C20.433 18.982 19.466 18.427 18.387 17.994C17.695 20.411 16.596 22.362 15.238 23.564C17.634 22.893 19.729 21.502 21.269 19.633ZM12.45 15.927C14.327 15.969 16.13 16.269 17.761 16.804C18.069 15.462 18.25 13.992 18.283 12.449L12.45 12.449L12.45 15.927ZM21.269 4.368C19.729 2.499 17.634 1.107 15.238 0.432C16.596 1.638 17.695 3.59 18.387 6.006C19.466 5.574 20.433 5.018 21.269 4.368ZM12.45 11.551L18.283 11.551C18.25 10.008 18.069 8.538 17.761 7.196C16.13 7.731 14.327 8.032 12.45 8.073L12.45 11.551ZM24 12.449L19.175 12.449C19.142 14.112 18.949 15.684 18.611 17.117C19.809 17.586 20.892 18.187 21.818 18.908C23.115 17.068 23.909 14.845 24 12.449ZM8.757 23.564C7.403 22.358 6.304 20.411 5.612 17.994C4.533 18.427 3.562 18.982 2.726 19.633C4.27 21.502 6.365 22.893 8.757 23.564ZM2.182 18.908C3.108 18.187 4.191 17.586 5.385 17.117C5.051 15.684 4.854 14.112 4.825 12.449L0 12.449C0.086 14.845 0.881 17.064 2.182 18.908ZM11.546 12.449L5.717 12.449C5.746 13.992 5.931 15.462 6.236 16.804C7.866 16.269 9.669 15.969 11.546 15.927L11.546 12.449ZM0 11.551L4.825 11.551C4.854 9.888 5.051 8.316 5.385 6.883C4.191 6.414 3.108 5.813 2.182 5.092C0.881 6.936 0.086 9.155 0 11.551ZM6.464 6.319C8.02 6.837 9.749 7.126 11.552 7.167L11.552 0.02C9.354 0.32 7.46 2.791 6.464 6.319ZM11.552 23.98L11.552 16.833C9.749 16.874 8.02 17.163 6.464 17.681C7.46 21.209 9.354 23.68 11.552 23.98ZM11.546 8.073C9.669 8.032 7.866 7.731 6.236 7.196C5.931 8.538 5.746 10.008 5.717 11.551L11.546 11.551L11.546 8.073ZM8.757 0.432C6.365 1.107 4.27 2.499 2.726 4.368C3.562 5.018 4.533 5.574 5.612 6.006C6.304 3.59 7.403 1.638 8.757 0.432Z"
      />
    </svg>
  );
}

/** The three-faced pyramid, as the design's vector draws it (node 1390-574). */
function PrismIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill="currentColor"
        d="M6.574 16.513L10.777 9.235L10.777 1.479L0 20.144L6.574 16.513ZM13.22 9.236L17.423 16.514L24 20.144L13.22 1.476L13.22 9.236ZM16.392 18.734L7.605 18.734L0.744 22.524L23.253 22.524L16.392 18.734Z"
      />
    </svg>
  );
}

/** The four-point sparkle, as the design's vector draws it (node 1390-573). */
function StarIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        fill="currentColor"
        d="M23.569 11.447L17.163 9.763C16.458 9.574 15.815 9.203 15.299 8.687C14.784 8.17 14.414 7.526 14.227 6.821L12.543 0.421C12.511 0.3 12.44 0.193 12.341 0.117C12.241 0.041 12.12 0 11.995 0C11.87 0 11.748 0.041 11.649 0.117C11.55 0.193 11.479 0.3 11.447 0.421L9.763 6.821C9.576 7.527 9.205 8.172 8.689 8.689C8.172 9.205 7.527 9.576 6.821 9.763L0.421 11.447C0.3 11.479 0.193 11.55 0.117 11.649C0.041 11.748 0 11.87 0 11.995C0 12.12 0.041 12.241 0.117 12.341C0.193 12.44 0.3 12.511 0.421 12.543L6.821 14.227C7.526 14.414 8.17 14.784 8.687 15.299C9.203 15.815 9.574 16.458 9.763 17.163L11.447 23.569C11.479 23.69 11.55 23.797 11.649 23.873C11.748 23.949 11.87 23.99 11.995 23.99C12.12 23.99 12.241 23.949 12.341 23.873C12.44 23.797 12.511 23.69 12.543 23.569L14.227 17.163C14.415 16.458 14.785 15.816 15.301 15.301C15.816 14.785 16.458 14.415 17.163 14.227L23.569 12.543C23.69 12.511 23.797 12.44 23.873 12.341C23.949 12.241 23.99 12.12 23.99 11.995C23.99 11.87 23.949 11.748 23.873 11.649C23.797 11.55 23.69 11.479 23.569 11.447Z"
      />
    </svg>
  );
}

/**
 * One stat card: a number and its label, on a plate notched towards the middle
 * of the cluster.
 *
 * The card is three layers in one box. The plate is the frosted fill, cut to
 * the notched shape by a clip path; the outline is the same shape stroked, a
 * sibling rather than a child of the plate so the clip doesn't take half the
 * line with it; the copy sits on top, in the corner opposite the notch.
 * "50+" and "30+" share a baseline because both hang from the foot.
 */
function StatCard({
  corner,
  number,
  label,
}: {
  corner: Corner;
  number: KeyTextField;
  label: KeyTextField;
}) {
  const notch = NOTCH_OF[corner];
  const stat = splitStat(number ?? "");

  return (
    <li
      data-stat-card=""
      className={
        "absolute flex h-[calc(177*var(--k))] w-[calc(248*var(--k))] flex-col gap-[calc(10*var(--k))] p-[calc(24*var(--k))] " +
        CARD_PLACE[corner]
      }
    >
      <div
        aria-hidden
        className={"absolute inset-0 " + PLATE}
        style={{ clipPath: `url(#${clipId(notch)})` }}
      />
      <svg
        aria-hidden
        viewBox={`0 0 ${CARD_W} ${CARD_H}`}
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible text-white/35"
      >
        {/* the light the pointer casts on the edge, centred by ./edgeLight;
            parked far off until the pointer first comes near */}
        <defs>
          <radialGradient
            id={edgeId(corner)}
            data-edge-light=""
            gradientUnits="userSpaceOnUse"
            cx={-1e4}
            cy={-1e4}
            r={EDGE_LIGHT_R}
          >
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path
          d={OUTLINE[notch]}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={OUTLINE[notch]}
          fill="none"
          stroke={`url(#${edgeId(corner)})`}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          className="transition-opacity duration-500"
          style={{ opacity: "var(--edge-lit, 0)" }}
        />
      </svg>

      <p className="relative font-display text-[calc(52*var(--k))] leading-[0.9] font-extrabold tracking-[-0.01em] text-white tabular-nums">
        {stat ? (
          <>
            {stat.before}
            <span data-count={stat.digits}>{stat.digits}</span>
            {stat.after}
          </>
        ) : (
          number
        )}
      </p>
      <p className="relative max-w-[calc(170*var(--k))] text-[max(11px,calc(14*var(--k)))] leading-[1.35] tracking-[0.14em] text-white uppercase">
        {label}
      </p>
    </li>
  );
}

/**
 * The services: an accordion with one row always open.
 *
 * A row is its solid, turning small where a number would sit, the name and a
 * plus that turns to a cross; the open one also shows its description and its
 * tags. Every row's solid turns — they're all on screen.
 *
 * The whole row is the button's hit area (its `::after` covers the row), and
 * clicking the open one does nothing: there is always one open. The panels
 * open by animating `grid-template-rows` from `0fr` to `1fr`, so the height is
 * the content's own and nothing is measured.
 */
function Services({
  skills,
}: {
  skills: Content.AboutSliceDefaultPrimary["skills"];
}) {
  const [open, setOpen] = useState(0);
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);

  useEdgeLight(listRef);

  return (
    <ul
      ref={listRef}
      aria-label="Services"
      data-arrive="services"
      className="pointer-events-auto border-b border-white/35 lg:absolute lg:top-[10.82%] lg:right-[4.565%] lg:w-[calc(600*var(--u))]"
    >
      {skills.map(({ skill, description, tags }, i) => {
        const isOpen = i === open;
        const headId = `${id}-head-${i}`;
        const panelId = `${id}-panel-${i}`;
        const tagList = (tags ?? "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);

        return (
          <li
            // a group item carries no id of its own; position is the row
            key={i}
            className={
              "relative grid grid-cols-[36px_1fr_24px] content-start border-t border-white/35 py-[18px] lg:grid-cols-[calc(68*var(--u))_calc(340*var(--u))_1fr] lg:px-[calc(24*var(--u))] lg:py-[calc(21*var(--u))] lg:transition-[min-height] lg:duration-600 bg-[rgba(8,8,8,0.55)] backdrop-blur-lg " +
              EASE_CSS +
              (isOpen
                ? " lg:min-h-[calc(196*var(--u))]"
                : " lg:min-h-[calc(66*var(--u))]")
            }
          >
            {/* the edge light on this row's top rule — and on the last row,
                on the list's bottom rule too, which sits right under it */}
            <span
              aria-hidden
              data-edge-light=""
              className={"-top-px " + RULE_LIGHT}
            />
            {i === skills.length - 1 && (
              <span
                aria-hidden
                data-edge-light=""
                className={"top-full " + RULE_LIGHT}
              />
            )}

            <button
              type="button"
              id={headId}
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpen(i)}
              className={
                "group/head col-[1/3] row-start-1 grid grid-cols-[36px_1fr] items-start text-left after:absolute after:inset-0 focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-white lg:grid-cols-[calc(68*var(--u))_1fr] " +
                (isOpen ? "cursor-default" : "cursor-pointer")
              }
            >
              {/* The row's solid, where a number would go. It takes the
                  name's font size so `em` is the name's: 1.5em square, pulled
                  back by 0.15em top and bottom, centres it on the name's first
                  1.2em line without making that line any taller. From `lg`
                  it's 1.9em, pulled back 0.35em, with a lighter line so the
                  stroke stays near a pixel at the larger size. */}
              <SolidIcon
                kind={solidForRow(i)}
                seed={i}
                strokeWidth={0.9}
                className={
                  "-my-[0.15em] size-[1.5em] text-[max(14px,calc(20*var(--u)))] transition-colors duration-500 lg:-my-[0.35em] lg:size-[1.9em] lg:stroke-[1.2] " +
                  EASE_CSS +
                  (isOpen
                    ? " text-white"
                    : " text-white/50 group-hover/head:text-white")
                }
              />
              <span
                className={
                  "font-display text-[max(14px,calc(20*var(--u)))] leading-[1.2] font-extrabold tracking-[0.06em] uppercase transition-[color,translate] duration-500 " +
                  EASE_CSS +
                  (isOpen
                    ? " text-white"
                    : " text-white/70 group-hover/head:translate-x-1.5 group-hover/head:text-white")
                }
              >
                {skill}
              </span>
            </button>

            {/* the plus, which turns to a cross while its row is open */}
            <span
              aria-hidden
              className={
                "relative col-start-3 row-start-1 mt-[calc(4*var(--u))] size-[14px] justify-self-end transition-transform duration-500 before:absolute before:inset-x-0 before:top-1/2 before:-mt-[0.75px] before:h-[1.5px] before:bg-white after:absolute after:inset-x-0 after:top-1/2 after:-mt-[0.75px] after:h-[1.5px] after:rotate-90 after:bg-white lg:size-[calc(16*var(--u))] " +
                EASE_CSS +
                (isOpen ? " rotate-45" : "")
              }
            />

            <div
              id={panelId}
              role="region"
              aria-labelledby={headId}
              inert={!isOpen}
              className={
                "col-[2/4] row-start-2 grid transition-[grid-template-rows] duration-600 " +
                EASE_CSS +
                (isOpen ? " grid-rows-[1fr]" : " grid-rows-[0fr]")
              }
            >
              <div className="min-h-0 overflow-hidden">
                {/* the description and the tags are this div's children, so
                    the entrance staggers them one after the other */}
                <div
                  className={
                    "pt-3 transition-opacity duration-350 lg:pt-[calc(16*var(--u))] " +
                    (isOpen ? "opacity-100 delay-150" : "opacity-0")
                  }
                >
                  {description && (
                    <p className="max-w-[46ch] text-[max(12px,calc(15*var(--u)))] leading-[1.4] text-white/65 lg:max-w-[calc(440*var(--u))]">
                      {description}
                    </p>
                  )}
                  {tagList.length > 0 && (
                    <ul className="mt-[calc(14*var(--u))] flex max-w-[46ch] flex-wrap gap-[calc(8*var(--u))] lg:max-w-[calc(440*var(--u))]">
                      {tagList.map((tag) => (
                        <li
                          key={tag}
                          className="rounded-full border border-white/50 px-[1.1em] py-[0.55em] text-[max(9.5px,calc(11*var(--u)))] tracking-[0.07em] whitespace-nowrap text-white/80 uppercase"
                        >
                          {tag}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* --------------------------------------------------------------------------
   The composition
   -------------------------------------------------------------------------- */

export default function AboutContent({
  sectionRef,
  title,
  numbers,
  skills,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const clusterRef = useRef<HTMLDivElement>(null);

  useArrival(rootRef);
  useEdgeLight(clusterRef);

  /**
   * Re-measure the two page positions <Scene /> is placed from whenever the
   * page could have reflowed: the face's box in the middle of the mobile
   * column, and the section's own foot. Both are ordinary page content, so
   * they only move on a resize, a rewrap, the display face swapping in or an
   * edit in Prismic — never on scroll.
   *
   * Two subjects: the section catches anything that changes its own height,
   * the document a rewrap *above* About, which moves the foot without resizing
   * anything here. Coalesced to one measurement a frame, since iOS fires a
   * `resize` for every step of the address bar's animation.
   */
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    let pending = 0;
    const measure = () => {
      pending = 0;
      measureFaceSlot();
      measureAboutExit();
    };

    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(measure);
    };

    publishAboutExit(el);
    measure();

    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    observer.observe(document.documentElement);
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      cancelAnimationFrame(pending);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      publishAboutExit(null);
    };
  }, [sectionRef]);

  // The cluster is drawn for at most four cards, one per corner; say so in
  // development rather than silently dropping the rest.
  useEffect(() => {
    if (process.env.NODE_ENV === "production") return;
    if (numbers.length > STAT_CORNERS.length) {
      console.warn(
        `<AboutContent />: ${numbers.length} stats, but the card cluster has ` +
          `${STAT_CORNERS.length} corners — only the first ` +
          `${STAT_CORNERS.length} are shown.`,
      );
    }
  }, [numbers.length]);

  const stats = numbers.slice(0, STAT_CORNERS.length);
  const metaIcon = "size-[1.6em] shrink-0 -order-1 text-white lg:order-2";

  return (
    <div
      ref={rootRef}
      style={
        {
          "--nav-clear-sm": NAV_CLEAR_SM,
          "--foot-pull-sm": FOOT_PULL_SM,
        } as CSSProperties
      }
      // Below `lg` a flex column — which the foot pull on the last block
      // depends on. From `lg` up one screen, and the size container `--u` is
      // measured against. Transparent to the pointer either way, so the drags
      // that reach the head underneath aren't swallowed; the services opt back
      // in.
      className="pointer-events-none relative flex flex-col gap-11 px-(--block-inset) pt-10 [--u:0.75px] lg:block lg:h-screen lg:p-0 lg:[container-type:size] lg:[--u:min(calc(100cqw/1906),calc(100cqh/947))]"
    >
      {/* "ABOUT" itself is <Title /> in the scene, where no reader can get at
          it, so the section's heading lives here */}
      <h2 className="sr-only">About</h2>

      {/* — the headline, top left ---------------------------------------- */}
      {/* A Text field is one line in the editor, so the line breaks are the
          width's to make. `pre-line` is there for an author who does put a
          newline in. */}
      {title && (
        <p
          data-arrive="headline"
          className="font-display text-[clamp(1.5rem,4.6vw,2.125rem)] leading-[1.12] font-extrabold tracking-[0.01em] whitespace-pre-line text-white uppercase lg:absolute lg:top-[10.35%] lg:left-[4.565%] lg:w-[calc(600*var(--u))] lg:text-[calc(30*var(--u))]"
        >
          {title}
        </p>
      )}

      {/* The hole the head sits in below `lg`: <Scene /> puts the face on
          this box's vertical middle every frame — see ./faceSlot. In ordinary
          flow, never sticky or transformed, or its measured page position
          stops being true. `lg:hidden` is how the scene hears "no slot". */}
      <div
        ref={publishFaceSlot}
        id="head-target"
        aria-hidden
        className="h-[68vh] w-full shrink-0 lg:hidden"
      />

      {/* — the stat cards, bottom left ----------------------------------- */}
      {/* Hung from the same line as the meta list opposite (the design's 808
          of 947), so their feet agree on any window shape. */}
      {stats.length > 0 && (
        <div
          ref={clusterRef}
          data-arrive="cards"
          className="@container relative aspect-[514/372] w-full max-w-[514px] shrink-0 [--k:calc(100cqw/514)] lg:absolute lg:bottom-[14.68%] lg:left-[4.565%] lg:w-[calc(514*var(--u))] lg:max-w-none"
        >
          {/* the notched shapes, in the unit square — see {@link CLIP} */}
          <svg aria-hidden className="absolute size-0">
            <defs>
              {STAT_CORNERS.map((c) => (
                <clipPath
                  key={c}
                  id={clipId(c)}
                  clipPathUnits="objectBoundingBox"
                >
                  <path d={CLIP[c]} />
                </clipPath>
              ))}
            </defs>
          </svg>

          <ul aria-label="Highlights" className="absolute inset-0">
            {stats.map(({ number, label }, i) => (
              <StatCard
                key={i}
                corner={STAT_CORNERS[i]}
                number={number}
                label={label}
              />
            ))}
          </ul>

          {/* the fifth solid, turning in the gap the notches leave, and
              drawn after the pointer like the hero's ring — see ./Magnet */}
          <Magnet
            data-stat-solid=""
            strength={8}
            className="group absolute top-1/2 left-1/2 -mt-[calc(52*var(--k))] -ml-[calc(52*var(--k))] size-[calc(104*var(--k))] flex items-center justify-center"
          >
            <SolidIcon
              kind="dodecahedron"
              seed={4}
              strokeWidth={0.55}
              className="size-20 text-white opacity-50 transition-opacity duration-300 group-data-active:opacity-100"
            />
          </Magnet>
        </div>
      )}

      {/* — the services, top right --------------------------------------- */}
      {skills.length > 0 && <Services skills={skills} />}

      {/* — where, when and since, bottom right --------------------------- */}
      {/* The last block below `lg`, so it carries the nav's clearance and the
          foot pull — see {@link NAV_CLEAR_SM} and {@link FOOT_PULL_SM}. From
          `lg` up it is placed, and neither applies. */}
      <ul
        data-arrive="meta"
        className="grid shrink-0 justify-items-start gap-3 pb-(--nav-clear-sm) -mb-(--foot-pull-sm) text-xs tracking-[0.14em] text-white/88 uppercase lg:absolute lg:right-[4.565%] lg:bottom-[14.68%] lg:mb-0 lg:justify-items-end lg:gap-[calc(14*var(--u))] lg:pb-0 lg:text-[max(11px,calc(14*var(--u)))]"
      >
        <li className="flex items-center gap-[1em] whitespace-nowrap">
          <span>born in brazil / based in london</span>
          <GlobeIcon className={metaIcon} />
        </li>
        <li className="flex items-center gap-[1em] whitespace-nowrap">
          <span>
            local time <LocalTime />
          </span>
          <PrismIcon className={metaIcon} />
        </li>
        <li className="flex items-center gap-[1em] whitespace-nowrap">
          <span>since 1993</span>
          <StarIcon className={metaIcon} />
        </li>
      </ul>
    </div>
  );
}
