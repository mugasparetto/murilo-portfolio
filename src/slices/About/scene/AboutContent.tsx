"use client";

import {
  ComponentProps,
  CSSProperties,
  KeyboardEvent,
  RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Content, KeyTextField } from "@prismicio/client";

import gsap from "gsap";
import SplitText from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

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
 */
type Props = {
  /**
   * The section, for the two page positions <Scene /> is placed from — see
   * ./faceSlot and ./aboutExit. Only read from a passive effect: it is a ref to
   * this component's *parent*, so it is still null during layout.
   */
  sectionRef: RefObject<HTMLElement | null>;
  title: KeyTextField;
  description: KeyTextField;
  numbers: Content.AboutSliceDefaultPrimary["numbers"];
  skills: Content.AboutSliceDefaultPrimary["skills"];
};

/**
 * The About section's copy: one still screen around the face, nothing pinned
 * and nothing scrolled through.
 *
 * The section's other halves are scene geometry and stay there: the giant
 * "ABOUT" with its stroked echoes is <Title />, the grid is <Lines />, the
 * sliced face is <Head /> (centred), and the bar along the bottom is
 * <SiteNav />.
 *
 * ── Layout ────────────────────────────────────────────────────────────────
 *
 * From `lg` up the section is exactly one screen, laid out as the design frame
 * (node 1507-6):
 *
 * - left, the intro (the headline and the paragraph under it) hung from the
 *   top, and the meta list (where, what time it is there, since when) standing
 *   on the foot line;
 * - right, two cards. The highlights, a carousel of the stats, sit over the
 *   top of the skull. The services ("what I do") stand on the same foot line
 *   as the meta list, so the two columns end together.
 *
 * Every figure is the design frame's own (1906 × 947), with the spacing evened
 * out onto one scale: both cards are padded 32, a row is 20 above and below its
 * copy, and gaps step 8 / 12 / 16 / 32. Positions are shares of the screen,
 * anchored to the edge each block hangs off, except the highlights, which hang
 * off the middle because the thing they overlap, the face, is there. Sizes are
 * in `--u`, one design pixel: the frame fitted inside the screen,
 * `min(100cqw / 1906, 100cqh / 947)`, so the type scales with the window and a
 * short or very wide one can't push a block into the face.
 *
 * `--u` is an unregistered custom property holding container-query lengths,
 * which is the point: a `cqw` inside one resolves where it is *used*, against
 * that element's container. It is declared on the root, a size container from
 * `lg` up, and nothing between the root and a reader is a container.
 *
 * Below `lg` the blocks stack in source order: intro, the hole the face sits
 * in, highlights, services, meta. `--u` is then a flat 0.75px, with the type
 * given floors where that would be too small to read.
 */

/** The `lg` breakpoint, in a form a media query in script can use. */
const LG_QUERY = "(min-width: 64.5625rem)";

/** v5's ease, `cubic-bezier(.2, .7, .2, 1)`, for the CSS transitions. */
const EASE_CSS = "ease-[cubic-bezier(0.2,0.7,0.2,1)]";

/** …and the GSAP curve closest to it, for the arrival and the carousel. */
const EASE = "power3.out";

/**
 * The small tracked caps the section labels things with: the cards' captions,
 * the services' heading and the meta list.
 */
const CAPTION =
  "text-[max(11px,calc(14*var(--u)))] leading-[1.2] tracking-[0.1em] text-[#e8e8e8] uppercase";

/** The quiet sentence under a stat or a service. */
const NOTE = "text-[max(12px,calc(14*var(--u)))] leading-[1.4] text-white/64";

/**
 * A rule and a label: the section's markers ("who i am" over the headline,
 * "what i do" over the services), brought back from the earlier About.
 *
 * It was dimmed with `opacity` then; here the dimming is in the colours
 * instead (the rule and the type at 72% white), because the arrival fades
 * these in with `autoAlpha` and leaves an inline `opacity: 1` behind, which
 * would beat an opacity class and light the marker up to full.
 */
function Eyebrow({ children, className, ...rest }: ComponentProps<"h3">) {
  return (
    <h3
      {...rest}
      className={
        "flex items-center gap-[max(8px,calc(12*var(--u)))] " +
        CAPTION +
        " text-white/72" +
        (className ? " " + className : "")
      }
    >
      <span
        aria-hidden
        className="h-px w-[max(24px,calc(40*var(--u)))] shrink-0 bg-white/72"
      />
      <span>{children}</span>
    </h3>
  );
}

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
   The cards' frame
   -------------------------------------------------------------------------- */

/** A card's corner radius and the chamfer cut off its bottom right, in `--u`. */
const CARD_RADIUS = 16;
const CARD_CHAMFER = 32;

/**
 * The edge light's radius, in `--u`. About a third of a card's width, so it
 * reads as a light near the hand rather than the whole outline brightening.
 */
const EDGE_LIGHT_R = 180;

/**
 * The soft white halo round a card, in the hero CTA's settings (`.glow-button`
 * in globals.css): `0 0 18px -4px`. Only where the pointer is, though: it is
 * filled with the edge light's own gradient, so it glows on the stretch of
 * edge nearest the hand and fades out with the light, and it is off (as the
 * edge light is) when the pointer is away or there's no hovering pointer.
 *
 * A box-shadow can't follow the chamfer, so it's drawn in the frame's SVG
 * instead: the card's shape pulled in by the spread, blurred by half the
 * shadow's blur (a CSS blur radius is twice the Gaussian's deviation), and
 * masked to outside the card, as a box-shadow is.
 */
const HALO_BLUR = 9;
const HALO_SPREAD = 4;
/** its strength right under the pointer, 0–1 */
const HALO_PEAK = 0.6;
/** how far past the card the blur is given room, px — 3σ and then some */
const HALO_PAD = 40;

/**
 * A card's outline as a path in its own pixels: three corners rounded to `r`,
 * the bottom right cut square across by `c`, and the whole thing inset by `i`.
 *
 * The inset is for the stroke. Figma draws these outlines inside the shape, so
 * the 1px line is drawn half a pixel in from the edge, and the chamfer is
 * moved in by the same perpendicular distance as the straight sides.
 */
function cardPath(w: number, h: number, r: number, c: number, i = 0) {
  const f = (n: number) => +n.toFixed(2);
  const x0 = i;
  const y0 = i;
  const x1 = w - i;
  const y1 = h - i;
  const rr = Math.max(0, r - i);
  const cc = Math.max(0, c - i * (2 - Math.SQRT2));

  return (
    `M${f(x0)} ${f(y0 + rr)}` +
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x0 + rr)} ${f(y0)}` +
    `H${f(x1 - rr)}` +
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x1)} ${f(y0 + rr)}` +
    `V${f(y1 - cc)}` +
    `L${f(x1 - cc)} ${f(y1)}` +
    `H${f(x0 + rr)}` +
    `A${f(rr)} ${f(rr)} 0 0 1 ${f(x0)} ${f(y1 - rr)}Z`
  );
}

/**
 * A card's fill and outline, cut to the design's shape, the edge light on the
 * outline (see ./edgeLight), and the hero CTA's halo round it where the
 * pointer is (HALO_BLUR).
 *
 * The card's height is its content's, so the shape is drawn in the card's own
 * pixels, measured, rather than squeezed out of a fixed viewBox. A squeezed
 * one would stretch the corners and turn the light oval. The drawing is
 * written straight to the DOM from the ResizeObserver, before the frame paints,
 * so the outline never trails a resize by a frame.
 *
 * Three siblings rather than a wrapper, because the arrival fades a card's
 * children one by one. An ancestor of the plate below full opacity would be a
 * backdrop root and switch the highlights' blur off for the length of the fade.
 * The plate is cut with a CSS `path()`; the outline is the same shape stroked
 * in an SVG on top, which keeps the clip from taking half the line with it.
 *
 * Until the first measurement the plate is clipped away entirely, so a server
 * render shows the copy without a rectangle where the card will be.
 */
function CardFrame({ light, plate }: { light: string; plate: string }) {
  const plateRef = useRef<HTMLDivElement>(null);
  const unitRef = useRef<HTMLSpanElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const fill = plateRef.current;
    const unit = unitRef.current;
    const svg = svgRef.current;
    if (!fill || !unit || !svg) return;

    const strokes = svg.querySelectorAll("path:not([data-halo])");
    const gradient = svg.querySelector("radialGradient");
    const halo = svg.querySelector('path[data-halo="glow"]');
    const haloCut = svg.querySelector('path[data-halo="cut"]');
    const haloRegions = svg.querySelectorAll("filter, mask, mask > rect");

    const draw = (w: number, h: number) => {
      if (!w || !h) return;
      // one `--u`, in px, off a probe sized in it
      const u = unit.getBoundingClientRect().width / 100;
      const r = CARD_RADIUS * u;
      const c = CARD_CHAMFER * u;

      fill.style.clipPath = `path("${cardPath(w, h, r, c)}")`;
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      const d = cardPath(w, h, r, c, 0.5);
      strokes.forEach((p) => p.setAttribute("d", d));
      gradient?.setAttribute("r", (EDGE_LIGHT_R * u).toFixed(1));

      halo?.setAttribute("d", cardPath(w, h, r, c, HALO_SPREAD));
      haloCut?.setAttribute("d", cardPath(w, h, r, c));
      haloRegions.forEach((el) => {
        el.setAttribute("x", `${-HALO_PAD}`);
        el.setAttribute("y", `${-HALO_PAD}`);
        el.setAttribute("width", `${w + HALO_PAD * 2}`);
        el.setAttribute("height", `${h + HALO_PAD * 2}`);
      });
    };

    const observer = new ResizeObserver(([entry]) =>
      draw(entry.contentRect.width, entry.contentRect.height),
    );
    observer.observe(fill);

    return () => observer.disconnect();
  }, []);

  return (
    <>
      <span
        ref={unitRef}
        aria-hidden
        className="pointer-events-none absolute h-0 w-[calc(100*var(--u))]"
      />
      <div
        ref={plateRef}
        aria-hidden
        className={"absolute inset-0 [clip-path:inset(50%)] " + plate}
      />
      <svg
        ref={svgRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full overflow-visible text-white/40"
      >
        <defs>
          {/* the halo's blur and its cut — regions laid by `draw` */}
          <filter id={`${light}-halo-blur`} filterUnits="userSpaceOnUse">
            <feGaussianBlur stdDeviation={HALO_BLUR} />
          </filter>
          <mask id={`${light}-halo-cut`} maskUnits="userSpaceOnUse">
            <rect fill="#fff" />
            <path data-halo="cut" fill="#000" />
          </mask>
          {/* the light the pointer casts on the edge, centred by ./edgeLight;
              parked far off until the pointer first comes near */}
          <radialGradient
            id={light}
            data-edge-light=""
            gradientUnits="userSpaceOnUse"
            cx={-1e4}
            cy={-1e4}
            r={0}
          >
            <stop offset="0" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g
          mask={`url(#${light}-halo-cut)`}
          className="transition-opacity duration-300"
          style={{ opacity: `calc(${HALO_PEAK} * var(--edge-lit, 0))` }}
        >
          {/* filled with the edge light, so it follows the pointer */}
          <path
            data-halo="glow"
            fill={`url(#${light})`}
            filter={`url(#${light}-halo-blur)`}
          />
        </g>
        <path fill="none" stroke="currentColor" strokeWidth={1.75} />
        <path
          fill="none"
          stroke={`url(#${light})`}
          strokeWidth={1}
          className="transition-opacity duration-500"
          style={{ opacity: "var(--edge-lit, 0)" }}
        />
      </svg>
    </>
  );
}

/* --------------------------------------------------------------------------
   The stats
   -------------------------------------------------------------------------- */

/**
 * A stat as authored — "8+", "50+" — split around its number, so the digits
 * can count up while whatever is either side of them stays put. A value with
 * no digits in it is shown as it is, and doesn't count.
 */
function splitStat(value: string) {
  const m = /^(\D*)(\d+)([\s\S]*)$/.exec(value);
  return m ? { before: m[1], digits: m[2], after: m[3] } : null;
}

/**
 * The digits in `digits` counting up from zero to the figure React rendered.
 *
 * The count is written into the text node React made, in place rather than
 * replaced, so React still owns the node it thinks it does. Null for a stat
 * with no digits.
 */
function countUp(digits: Element | null, duration: number) {
  const text = digits?.firstChild;
  if (!(digits instanceof HTMLElement) || !text) return null;

  const end = Number(digits.dataset.count);
  const count = { v: 0 };

  return gsap.fromTo(
    count,
    { v: 0 },
    {
      v: end,
      duration,
      ease: EASE,
      onStart: () => {
        text.nodeValue = "0";
      },
      onUpdate: () => {
        text.nodeValue = String(Math.round(count.v));
      },
      // cut short: put the real figure back rather than the one it stopped on
      onInterrupt: () => {
        text.nodeValue = String(end);
      },
    },
  );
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
 * Where each block starts in the `lg` entrance, as GSAP positions. The left
 * column reads first, the headline and then the paragraph under it; the cards
 * come in while it settles, the highlights and then the services; the meta
 * list closes it. Every block overlaps the one before, so the screen builds in
 * order without ever stopping.
 */
const PHASES = {
  headline: 0,
  // the eyebrow drops in as the paragraph rises, the two closing on the
  // headline from either side
  eyebrow: 0.55,
  description: 0.55,
  highlights: 0.8,
  services: 1.05,
  meta: 1.5,
} as const;

/**
 * The column's order below `lg`, top to bottom, with how long after the block
 * above starts each one may follow it, in seconds. A block plays once it is
 * seen and that long after the one above it has started, so two that come up
 * the page together, like the intro's three, still go in reading order rather
 * than all at once.
 */
const STACK: { phase: keyof typeof PHASES; after: number }[] = [
  { phase: "eyebrow", after: 0 },
  { phase: "headline", after: 0.15 },
  { phase: "description", after: 0.45 },
  { phase: "highlights", after: 0.3 },
  { phase: "services", after: 0.3 },
  { phase: "meta", after: 0.3 },
];

/** The gap between two services rows stacking in. */
const ROW_GAP = 0.16;

/**
 * The section's entrance: the headline's words rise out of their masks, the
 * paragraph settles under them, each card rises with its frame fading in (the
 * highlight counting up, the services stacking in a row at a time), and the
 * meta list comes in a line at a time.
 *
 * From `lg` up it is one entrance for the whole screen, played once most of the
 * section is in view, phase by phase — see {@link PHASES}. Below `lg` the
 * blocks are screens apart, so each plays its own part as it comes up the page,
 * in stack order — see {@link STACK}. One already above the screen when a block
 * below it is seen (a jump, a reload halfway down) is simply put in place, so
 * it can't hold up the ones below.
 *
 * Once, and never in reverse: this is a section arriving, not a scroll effect.
 * Nothing at all for reduced motion — the copy is simply there.
 *
 * A card is moved but never faded itself, only its children are: an ancestor
 * below full opacity is a backdrop root, and the highlights' blur would switch
 * off for the length of the fade. And every tween hands its transform back when
 * it finishes. A leftover `translate(0px, 0px)` takes a subtree off the pixel
 * grid, and the hairlines here are exactly what can't survive that.
 */
function useArrival(root: RefObject<HTMLDivElement | null>) {
  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;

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

          const block = (name: keyof typeof PHASES) =>
            el.querySelector<HTMLElement>(`[data-arrive='${name}']`);
          // below `lg` every block is its own timeline, held until it's seen
          const paused = !lg;

          const parts: {
            phase: keyof typeof PHASES;
            block: Element;
            tl: gsap.core.Timeline;
          }[] = [];

          // — the headline: word by word, each rising out of its own mask
          const headline = block("headline");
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

          // — the eyebrow, dropping into place above it
          const eyebrow = block("eyebrow");
          if (eyebrow) {
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              eyebrow,
              { autoAlpha: 0, y: -16 },
              {
                autoAlpha: 1,
                y: 0,
                duration: 1,
                ease: EASE,
                clearProps: "transform",
              },
            );
            parts.push({ phase: "eyebrow", block: eyebrow, tl });
          }

          // — the paragraph, settling in under it as one piece
          const description = block("description");
          if (description) {
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              description,
              { autoAlpha: 0, y: 16 },
              {
                autoAlpha: 1,
                y: 0,
                duration: 1,
                ease: EASE,
                clearProps: "transform",
              },
            );
            parts.push({ phase: "description", block: description, tl });
          }

          // — the highlights: the card rises, its frame and copy fade in, and
          // the stat on show counts up
          const highlights = block("highlights");
          if (highlights) {
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              highlights,
              { y: 24 },
              { y: 0, duration: 1, ease: EASE, clearProps: "transform" },
              0,
            );
            tl.fromTo(
              highlights.children,
              { autoAlpha: 0 },
              { autoAlpha: 1, duration: 0.8, ease: "power1.out" },
              0,
            );

            const digits = highlights.querySelector<HTMLElement>(
              "[data-slide] [data-count]",
            );
            const count = countUp(digits, 1.3);
            if (count && digits) {
              tl.add(count, 0.2);
              // reverted mid-count (a resize across `lg`): the real figure back
              ctx.add(() => () => {
                const text = digits.firstChild;
                if (text) text.nodeValue = digits.dataset.count ?? "";
              });
            }

            parts.push({ phase: "highlights", block: highlights, tl });
          }

          // — the services: the card rises with its frame fading in, then the
          // heading and the rows stack up inside it, one after another
          const services = block("services");
          if (services) {
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              services,
              { y: 24 },
              { y: 0, duration: 1, ease: EASE, clearProps: "transform" },
              0,
            );
            tl.fromTo(
              services.querySelectorAll(":scope > [aria-hidden]"),
              { autoAlpha: 0 },
              { autoAlpha: 1, duration: 0.8, ease: "power1.out" },
              0,
            );
            tl.fromTo(
              services.querySelectorAll("[data-stack]"),
              { autoAlpha: 0, y: 16 },
              {
                autoAlpha: 1,
                y: 0,
                duration: 0.8,
                ease: EASE,
                stagger: ROW_GAP,
                clearProps: "transform",
              },
              0.15,
            );
            parts.push({ phase: "services", block: services, tl });
          }

          // — the meta list, a line at a time
          const meta = block("meta");
          if (meta) {
            const tl = gsap.timeline({ paused });
            tl.fromTo(
              meta.children,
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

          if (lg) {
            // one entrance for the whole screen, phase by phase
            const all = gsap.timeline({ paused: true });
            parts.forEach(({ phase, tl }) => all.add(tl, PHASES[phase]));

            const io = new IntersectionObserver(
              ([entry]) => {
                if (!entry.isIntersecting) return;
                io.disconnect();
                all.play();
              },
              { threshold: 0.7 },
            );
            io.observe(el);

            return () => io.disconnect();
          }

          // — below `lg`: down the column in stack order, each block as it's
          // seen but never ahead of the one above it
          const queue = STACK.flatMap(({ phase, after }) => {
            const part = parts.find((p) => p.phase === phase);
            return part ? [{ ...part, after }] : [];
          });
          const seen = new Set<Element>();
          let next = 0;
          let lastStart = -Infinity;
          let timer = 0;

          const pump = () => {
            timer = 0;
            while (next < queue.length) {
              const { block, tl, after } = queue[next];
              if (!seen.has(block)) {
                // Already above the screen: jumped past without ever being in
                // view, which the observer never reports. Put in place, so it
                // can't hold up the blocks below.
                if (block.getBoundingClientRect().bottom > 0) return;
                io.unobserve(block);
                tl.progress(1);
              } else {
                const wait = lastStart + after * 1000 - performance.now();
                if (wait > 0) {
                  timer = window.setTimeout(pump, wait);
                  return;
                }
                tl.play();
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
          queue.forEach(({ block }) => io.observe(block));

          return () => {
            io.disconnect();
            clearTimeout(timer);
          };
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
 * The carousel's arrow, from the design's vector (node 1509-329): a triangle
 * pointing down, drawn as a ring, held back to 56% at rest. Hovered or focused,
 * it comes up to full and its fill comes up with it, so it reads as a solid one.
 *
 * The dimming is the whole icon's opacity rather than a translucent colour, so
 * the ring and the fill, which overlap, can't stack into a brighter band while
 * the fill fades in.
 */
function ArrowIcon({ up = false }: { up?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 14"
      aria-hidden
      className={
        "block h-[max(12px,calc(14*var(--u)))] w-[max(14px,calc(16*var(--u)))] text-white opacity-56 transition-opacity duration-300 group-hover/arrow:opacity-100 group-focus-visible/arrow:opacity-100 " +
        EASE_CSS +
        (up ? " rotate-180" : "")
      }
    >
      <path
        fill="currentColor"
        className={
          "opacity-0 transition-opacity duration-300 group-hover/arrow:opacity-100 group-focus-visible/arrow:opacity-100 " +
          EASE_CSS
        }
        d="M16 2.4726L9.41102 14H6.58898L0 2.4726L1.41312 0H14.5869L16 2.4726Z"
      />
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M16 2.4726L9.41102 14H6.58898L0 2.4726L1.41312 0H14.5869L16 2.4726ZM2.1429 1.27893L1.46376 2.4726L7.31874 12.7211H8.68126L14.5363 2.4726L13.8571 1.27893H2.1429Z"
      />
    </svg>
  );
}

/** Where every slide but the first starts: there, but not seen. */
const HIDDEN: CSSProperties = { visibility: "hidden", opacity: 0 };

/**
 * The highlights: the stats as a carousel, one at a time on a frosted card over
 * the skull, stepped through with the arrows down its right side.
 *
 * Every slide is rendered, stacked in one grid cell, so the card is always the
 * height of its tallest and never jumps as the stats change. React owns which
 * one is current (the dots, and what assistive tech is told) and GSAP owns how
 * they look. The visibility each slide starts with is fixed by its index, never
 * by state, so a re-render can't undo a transition: the outgoing stat's lines
 * leave the way the arrow points, the incoming one's arrive from the other
 * side, and its number counts up.
 *
 * A step made while the last is still running finishes that one first, so
 * however fast the arrows are pressed, there is only ever one stat showing.
 */
function Highlights({
  numbers,
}: {
  numbers: Content.AboutSliceDefaultPrimary["numbers"];
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const current = useRef(0);
  const step = useRef<gsap.core.Timeline | null>(null);
  const count = numbers.length;

  useEdgeLight(cardRef);

  // a step still running when the card goes is stopped where it is
  useEffect(() => () => void step.current?.kill(), []);

  const go = (dir: 1 | -1) => {
    const card = cardRef.current;
    if (!card || count < 2) return;

    step.current?.progress(1).kill();
    step.current = null;

    const from = current.current;
    const to = (from + dir + count) % count;
    current.current = to;
    setActive(to);

    const slides = card.querySelectorAll<HTMLElement>("[data-slide]");
    const out = slides[from];
    const into = slides[to];

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.set(out, { autoAlpha: 0 });
      gsap.set(into, { autoAlpha: 1 });
      return;
    }

    // Far enough to read as travel, not so far a line leaves the card. The
    // incoming stat starts as the outgoing one is nearly gone, so the two
    // never cross with both legible.
    const travel = into.offsetHeight * 0.16;
    const IN = 0.28;
    const tl = gsap.timeline();

    tl.to(out.children, {
      y: -dir * travel,
      autoAlpha: 0,
      duration: 0.3,
      ease: "power2.in",
      stagger: 0.03,
    })
      .set(out, { autoAlpha: 0 })
      .set(out.children, { clearProps: "transform,opacity,visibility" })
      .set(into, { autoAlpha: 1 }, IN)
      .fromTo(
        into.children,
        { y: dir * travel, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.7,
          ease: EASE,
          stagger: 0.06,
          clearProps: "transform",
        },
        IN,
      );

    const counting = countUp(into.querySelector("[data-count]"), 0.9);
    if (counting) tl.add(counting, IN);

    step.current = tl;
  };

  // the arrow keys step it too, while focus is inside the card
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    go(e.key === "ArrowDown" ? 1 : -1);
  };

  return (
    <div
      ref={cardRef}
      role="region"
      aria-roledescription="carousel"
      aria-label="Highlights"
      data-arrive="highlights"
      onKeyDown={onKeyDown}
      className="pointer-events-auto relative w-full max-w-[34rem] shrink-0 md:mx-auto lg:mx-initial lg:absolute lg:top-[10.67%] lg:left-[calc(50%_+_136*var(--u))] lg:w-[calc(500*var(--u))] lg:max-w-none"
    >
      <CardFrame
        light="about-edge-highlights"
        plate="bg-black/20 backdrop-blur-[7px]"
      />

      <div className="relative grid grid-cols-[1fr_auto] items-center gap-x-[calc(24*var(--u))] p-[calc(32*var(--u))]">
        <div aria-live="polite" className="grid">
          {numbers.map(({ number, label, description }, i) => {
            const stat = splitStat(number ?? "");

            return (
              <div
                key={i}
                data-slide=""
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${count}`}
                aria-hidden={i !== active}
                inert={i !== active}
                // fixed by index, never by state: see the note above
                style={i === 0 ? undefined : HIDDEN}
                className="col-start-1 row-start-1 flex flex-col items-start"
              >
                {label && <p className={CAPTION}>{label}</p>}
                <p className="mt-[calc(16*var(--u))] font-display text-[calc(56*var(--u))] leading-none font-extrabold text-white tabular-nums">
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
                {description && (
                  <p className={"mt-[calc(16*var(--u))] " + NOTE}>
                    {description}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {count > 1 && (
          <div className="flex flex-col items-center gap-[calc(12*var(--u))]">
            <button
              type="button"
              aria-label="Previous highlight"
              onClick={() => go(-1)}
              className="group/arrow -m-[calc(8*var(--u))] cursor-pointer p-[calc(8*var(--u))] focus-visible:outline-1 focus-visible:outline-white"
            >
              <ArrowIcon up />
            </button>
            <div
              aria-hidden
              className="flex flex-col items-center gap-[calc(6*var(--u))]"
            >
              {numbers.map((_, i) => (
                <span
                  key={i}
                  className={
                    "block rounded-full bg-white transition-[width,height,opacity] duration-500 " +
                    EASE_CSS +
                    (i === active
                      ? " size-[max(6px,calc(8*var(--u)))] opacity-100"
                      : " size-[max(4px,calc(6*var(--u)))] opacity-50")
                  }
                />
              ))}
            </div>
            <button
              type="button"
              aria-label="Next highlight"
              onClick={() => go(1)}
              className="group/arrow -m-[calc(8*var(--u))] cursor-pointer p-[calc(8*var(--u))] focus-visible:outline-1 focus-visible:outline-white"
            >
              <ArrowIcon />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A services row's contents easing right while the row is hovered. It moves
 * the `translate` property, which leaves the `transform` the arrival animates
 * free.
 */
const ROW_SHIFT =
  "transition-[translate] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/row:translate-x-[calc(12*var(--u))] motion-reduce:transition-none";

/**
 * The services: a card with a row per service, each led by one of the hero
 * sky's solids turning, its name, and a line on what it is.
 *
 * The line is written to be one line, and is at the design's size. On a narrow
 * window, where the type's floors make it wider than the card, it wraps to a
 * second line rather than lose words. Copy longer than that is clamped with an
 * ellipsis from `lg` up, so an overlong line can't grow the card into the
 * highlights above it.
 */
function Services({
  skills,
}: {
  skills: Content.AboutSliceDefaultPrimary["skills"];
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEdgeLight(cardRef);

  return (
    <div
      ref={cardRef}
      data-arrive="services"
      className="pointer-events-auto relative w-full max-w-[34rem] shrink-0 md:mx-auto lg:mx-initial lg:absolute lg:right-[4.25%] lg:bottom-[13.5%] lg:w-[calc(564*var(--u))] lg:max-w-none"
    >
      <CardFrame
        light="about-edge-services"
        plate="bg-black/20 backdrop-blur-[7px]"
      />

      <div className="relative px-[calc(32*var(--u))] pt-[calc(32*var(--u))] pb-[calc(12*var(--u))]">
        <Eyebrow data-stack="">What I do</Eyebrow>
        <ul className="mt-[calc(16*var(--u))]">
          {skills.map(({ skill, description }, i) => (
            <li
              // a group item carries no id of its own; position is the row
              key={i}
              data-stack=""
              // on hover the row's contents slide right, the solid first and
              // its words a beat behind; the rule above the row stays put
              className="group/row grid grid-cols-[max(28px,calc(40*var(--u)))_minmax(0,1fr)] items-center gap-x-[calc(20*var(--u))] border-t border-white/20 py-[calc(20*var(--u))]"
            >
              <SolidIcon
                kind={solidForRow(i)}
                seed={i}
                strokeWidth={0.7}
                className={
                  "size-[max(28px,calc(40*var(--u)))] text-white " + ROW_SHIFT
                }
              />
              <div className={ROW_SHIFT + " delay-[40ms]"}>
                <p className="font-display text-[max(14px,calc(20*var(--u)))] leading-[1.2] font-extrabold tracking-[0.1em] text-white uppercase">
                  {skill}
                </p>
                {description && (
                  <p
                    className={"mt-[calc(6*var(--u))] lg:line-clamp-2 " + NOTE}
                  >
                    {description}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   The composition
   -------------------------------------------------------------------------- */

export default function AboutContent({
  sectionRef,
  title,
  description,
  numbers,
  skills,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  useArrival(rootRef);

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

  const metaIcon = "size-[max(20px,calc(24*var(--u)))] shrink-0 text-white";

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
      // that reach the head underneath aren't swallowed; the cards opt back
      // in.
      className="pointer-events-none relative flex flex-col gap-11 px-(--block-inset) pt-10 [--u:0.75px] lg:block lg:h-screen lg:p-0 lg:[container-type:size] lg:[--u:min(calc(100cqw/1906),calc(100cqh/947))]"
    >
      {/* "ABOUT" itself is <Title /> in the scene, where no reader can get at
          it, so the section's heading lives here */}
      <h2 className="sr-only">About</h2>

      {/* — the intro, top left ------------------------------------------- */}
      {/* A Text field is one line in the editor, so the line breaks are the
          width's to make. `pre-line` is there for an author who does put a
          newline in. */}
      {(title || description) && (
        // the top is pulled up by the eyebrow's height and its gap (17 + 16),
        // so the headline stays on the design's 24.8%
        <div className="flex flex-col gap-5 lg:absolute lg:top-[calc(24.8%-33*var(--u))] lg:left-[4.25%] lg:w-[calc(540*var(--u))] lg:gap-[calc(32*var(--u))]">
          <div className="flex flex-col gap-[max(12px,calc(16*var(--u)))]">
            <Eyebrow data-arrive="eyebrow">Who I am</Eyebrow>
            {title && (
              <p
                data-arrive="headline"
                className="font-display text-[clamp(1.5rem,4.6vw,2.125rem)] leading-[1.3] font-extrabold whitespace-pre-line text-white uppercase lg:text-[calc(32*var(--u))] lg:leading-[1.45]"
              >
                {title}
              </p>
            )}
          </div>
          {description && (
            <p
              data-arrive="description"
              className="text-[max(15px,calc(20*var(--u)))] leading-[1.45] whitespace-pre-line text-white/64"
            >
              {description}
            </p>
          )}
        </div>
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

      {/* — the highlights, over the skull -------------------------------- */}
      {numbers.length > 0 && <Highlights numbers={numbers} />}

      {/* — the services, bottom right ------------------------------------ */}
      {skills.length > 0 && <Services skills={skills} />}

      {/* — where, when and since, bottom left ---------------------------- */}
      {/* The last block below `lg`, so it carries the nav's clearance and the
          foot pull — see {@link NAV_CLEAR_SM} and {@link FOOT_PULL_SM}. From
          `lg` up it stands on the foot line the services card does, and
          neither applies. */}
      <ul
        data-arrive="meta"
        className={
          "grid shrink-0 justify-items-start gap-[max(10px,calc(12*var(--u)))] pb-(--nav-clear-sm) -mb-(--foot-pull-sm) md:w-[34rem] md:mx-auto lg:w-initial lg:mx-initial lg:absolute lg:bottom-[13.5%] lg:left-[4.25%] lg:mb-0 lg:pb-0 " +
          CAPTION
        }
      >
        <li className="flex items-center gap-[max(12px,calc(16*var(--u)))] whitespace-nowrap">
          <GlobeIcon className={metaIcon} />
          <span>born in brazil / based in london</span>
        </li>
        <li className="flex items-center gap-[max(12px,calc(16*var(--u)))] whitespace-nowrap">
          <PrismIcon className={metaIcon} />
          <span>
            local time <LocalTime />
          </span>
        </li>
        <li className="flex items-center gap-[max(12px,calc(16*var(--u)))] whitespace-nowrap">
          <StarIcon className={metaIcon} />
          <span>since 1993</span>
        </li>
      </ul>
    </div>
  );
}
