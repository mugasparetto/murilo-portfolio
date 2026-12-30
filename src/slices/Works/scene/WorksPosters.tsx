"use client";

import {
  useEffect,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { PrismicNextLink } from "@prismicio/next";

import { useNoCanvas } from "@/app/hooks/noCanvas";
import { measure, type Layout } from "@/slices/Hero/scene/Name";

import {
  posterFocus,
  publishPosterActions,
  publishPosterTitle,
  publishPosterView,
} from "./posterDom";
import { showWork } from "./workDetail";
import {
  workImages,
  workLive,
  workTitle,
  workUrl,
  workYear,
  type WorkItem,
} from "./works";

/**
 * What goes with the posters on the tunnel's wall: the work's name in the
 * middle of the tunnel, its year over it and its two buttons under it. The
 * posters themselves are geometry — see ./Posters, which is also what picks
 * the work that is up, every frame, through the elements published to
 * ./posterDom. Nothing here is switched by React.
 *
 * The layer is laid over the canvas, in the *canvas's* box rather than the
 * viewport's: `100vh` and `innerHeight` are an address bar apart on iOS.
 *
 * ── The name ──────────────────────────────────────────────────────────────
 *
 * Solid caps in Monument Extended, as the hero name and the section titles
 * are set, but without their stroked echoes — centred on the far end of the
 * tunnel, which on the gallery is the middle of the screen; below `lg` the
 * block sits a little higher, clear of the floor's posters. The year sits
 * over it in the HUD's small caps, out of the way of that centring. One block
 * per work, stacked; the one that is up has `data-on`, the one that just went
 * has `data-out`, and the change rolls like the nav's links: the next drops
 * in from the top as the last drops out of the bottom, the year and the name
 * each in a clip of their own.
 *
 * ── The buttons ───────────────────────────────────────────────────────────
 *
 * The nav's: the white Contact pill for "view project", an outlined one beside
 * it for "live website" — left out when the work has none. Their labels roll
 * like the nav's links, and their icons (an eye, an arrow) roll with them. The
 * hero's CTA and the contact form's button share both (`Roll`, `Fly`).
 * They sit side by side under the name — stacked, below `lg` — and fade with it: only there to be
 * clicked, or tabbed to, while their work is up (`data-on`, `data-shown`).
 * The pointer or the keyboard's focus on them lights their poster's border.
 *
 * "View project" is a real link to the work's address, so it can be opened in
 * a new tab, but a plain click doesn't leave the page: it opens the work in
 * the tunnel (see ./WorksDetail), and the name moves over to the right with
 * the rest of it.
 *
 * ── With no canvas ────────────────────────────────────────────────────────
 *
 * There is no tunnel to fly down, and nothing to say which work is up: they are
 * a list then, in the page's flow, each with its picture and its name as text.
 * Laid out in globals.css, under "No canvas".
 */

export type WorksPostersProps = {
  works: WorkItem[];
};

/** over the canvas, and transparent to the pointer itself */
const LAYER =
  "pointer-events-none fixed inset-0 z-10 h-screen w-full overflow-hidden";

/** the nav's caps, at its sizes */
export const BUTTON =
  "fly-button group/button inline-flex items-center justify-between gap-4 rounded-xs border border-white px-4 py-2.5 text-xs leading-none tracking-[0.15em] whitespace-nowrap uppercase outline-white focus-visible:outline-2 focus-visible:outline-offset-2 md:text-sm md:tracking-[0.2em]";

/**
 * The icons are drawn square-ended, like the nav's hamburger bars, and their
 * view boxes are cropped close to the ink so a roll of one box (see `Fly`)
 * leaves a gap like the labels'. The eye's stroke is thinner in its units
 * because it is drawn bigger; on screen it lands near the arrow's weight.
 */
export function Eye({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 2 24 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="square"
      className={className}
    >
      <path d="M3 12C5.5 7.5 8.5 5.5 12 5.5S18.5 7.5 21 12C18.5 16.5 15.5 18.5 12 18.5S5.5 16.5 3 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </svg>
  );
}

export function ArrowUpRight({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 3 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M6 18L17 7" />
      <path d="M8.5 6H18V15.5" />
    </svg>
  );
}

/**
 * An icon and its copy, stacked, so a hover can roll one out and the other in
 * behind it, like `Roll` does the label. `dir` is the way it goes, in screen
 * axes. See `fly-*` in globals.css. `size` is the box it rolls in, and so the
 * distance between the two copies.
 */
export function Fly({
  dir,
  icon: Icon,
  size,
}: {
  dir: [number, number];
  icon: (props: { className?: string }) => ReactNode;
  size: string;
}) {
  return (
    <span
      aria-hidden
      className={`grid ${size} overflow-hidden *:col-start-1 *:row-start-1`}
      style={{ "--fly-x": dir[0], "--fly-y": dir[1] } as CSSProperties}
    >
      <Icon className="fly-lead size-full" />
      <Icon className="fly-copy size-full" />
    </span>
  );
}

/** a label in two stacked copies, so a hover rolls it like the nav's links */
export function Roll({ children }: { children: string }) {
  return (
    <span className="relative inline-block overflow-hidden align-middle">
      <span className="block transition-transform duration-300 ease-out group-hover/button:translate-y-full group-focus-visible/button:translate-y-full motion-reduce:transition-none">
        {children}
      </span>
      <span
        aria-hidden
        className="absolute inset-0 block -translate-y-full transition-transform duration-300 ease-out group-hover/button:translate-y-0 group-focus-visible/button:translate-y-0 motion-reduce:transition-none"
      >
        {children}
      </span>
    </span>
  );
}

/**
 * A plain click on a link to a work opens it in the tunnel instead of
 * following it; a click meant for a new tab or window is left alone.
 */
export function openInTunnel(
  e: MouseEvent<HTMLAnchorElement>,
  url: string | null,
) {
  if (
    !url ||
    e.defaultPrevented ||
    e.button !== 0 ||
    e.metaKey ||
    e.ctrlKey ||
    e.shiftKey ||
    e.altKey
  ) {
    return;
  }

  e.preventDefault();
  showWork(url);
}

function PosterActions({ index, item }: { index: number; item: WorkItem }) {
  const title = workTitle(item);
  const live = workLive(item);
  const url = workUrl(item);

  return (
    <div
      ref={(el) => {
        publishPosterActions(index, el);
        return () => publishPosterActions(index, null);
      }}
      data-poster-actions={index}
      onFocus={() => {
        posterFocus.index = index;
      }}
      onBlur={(e) => {
        const next = e.relatedTarget;
        if (next instanceof Node && e.currentTarget.contains(next)) return;
        if (posterFocus.index === index) posterFocus.index = -1;
      }}
      className="invisible absolute top-full left-1/2 mt-6 grid grid-flow-row auto-cols-fr w-max -translate-x-1/2 items-center gap-3 opacity-0 transition-opacity duration-300 ease-out focus-within:pointer-events-auto focus-within:opacity-100 data-on:pointer-events-auto data-on:opacity-100 data-on:delay-150 data-shown:visible motion-reduce:transition-none md:mt-8 lg:grid-flow-col"
    >
      <PrismicNextLink
        ref={(el: HTMLAnchorElement | null) => {
          publishPosterView(index, el);
          return () => publishPosterView(index, null);
        }}
        field={item.works}
        onClick={(e) => openInTunnel(e, url)}
        aria-label={`View project: ${title}`}
        className={`${BUTTON} bg-white text-black`}
      >
        <Roll>View project</Roll>
        {/* top to bottom, like its label's roll */}
        <Fly dir={[0, 1]} icon={Eye} size="h-[1.08em] w-[1.3em]" />
      </PrismicNextLink>

      {live && (
        <a
          href={live}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Visit the live website: ${title} (opens in a new tab)`}
          className={`${BUTTON} bg-black text-white`}
        >
          <Roll>Live website</Roll>
          <Fly dir={[1, -1]} icon={ArrowUpRight} size="size-[0.9em]" />
        </a>
      )}
    </div>
  );
}

/** the face the block is set in, at the size it is measured at */
const FACE = '800 100px "Monument Extended"';

/**
 * Room above and below the caps, as a share of their height, so the clip the
 * roll runs in (see `.poster-title` in globals.css) leaves the round letters'
 * overshoot alone.
 */
const PAD = 0.08;

/** a work's name as it is set in the tunnel: the caps, laid out in the real face */
export function useTitleLayout(item: WorkItem) {
  const caps = workTitle(item).trim().toUpperCase();
  const [layout, setLayout] = useState<Layout | null>(null);

  // measured in the real face, so wait for it if it is not in yet
  useEffect(() => {
    if (!caps) return;

    let alive = true;
    const apply = () => {
      if (alive) setLayout(measure([caps], 0));
    };

    if (!document.fonts || document.fonts.check(FACE, caps)) {
      queueMicrotask(apply);
    } else {
      document.fonts.load(FACE, caps).then(apply, apply);
    }

    return () => {
      alive = false;
    };
  }, [caps]);

  return { caps, layout };
}

/**
 * The name, as an SVG drawn round its own ink — so its box is the caps', and
 * two of them of different sizes are the same shape. `--ratio` on an ancestor
 * is the caps' width over their height, for sizing it.
 */
export function TitleSvg({
  caps,
  layout,
  className,
}: {
  caps: string;
  layout: Layout;
  className: string;
}) {
  return (
    <svg
      viewBox={`${-layout.inkW / 2} ${-layout.cap * PAD} ${layout.inkW} ${layout.cap * (1 + 2 * PAD)}`}
      className={className}
    >
      <text
        x={layout.origins[0]}
        y={layout.baselines[0]}
        fill="#fff"
        fontFamily='"Monument Extended", sans-serif'
        fontWeight={800}
        fontSize={100}
      >
        {caps}
      </text>
    </svg>
  );
}

function PosterTitle({ index, item }: { index: number; item: WorkItem }) {
  const year = workYear(item);
  const { caps, layout } = useTitleLayout(item);
  const picture = useNoCanvas() ? workImages(item)[0] : null;

  return (
    <div
      ref={(el) => {
        publishPosterTitle(index, el);
        return () => publishPosterTitle(index, null);
      }}
      className="poster-title absolute top-[38%] left-1/2 -translate-1/2 lg:top-1/2"
      style={
        layout
          ? ({ "--ratio": layout.inkW / layout.cap } as CSSProperties)
          : undefined
      }
    >
      {picture && (
        // eslint-disable-next-line @next/next/no-img-element -- Prismic's CDN sizes it
        <img
          src={picture}
          alt=""
          loading="lazy"
          className="aspect-4/3 w-full object-cover"
        />
      )}

      {year && (
        <div
          aria-hidden
          className="poster-roll poster-year absolute bottom-full left-1/2 mb-3 w-max -translate-x-1/2 md:mb-4"
        >
          <span className="block text-xs leading-none tracking-[0.2em] text-white/70 tabular-nums md:text-sm">
            {year}
          </span>
        </div>
      )}

      {layout && (
        // As wide as a cap height of a tenth of the screen's height makes it,
        // but never more than the middle of the screen between the posters:
        // a long name comes down in size rather than running onto them.
        <div aria-hidden className="poster-roll">
          <TitleSvg
            caps={caps}
            layout={layout}
            className="block h-auto w-[min(84vw,calc(9vw*var(--ratio)))] overflow-visible md:w-[min(44vw,calc(10vh*var(--ratio)))]"
          />
        </div>
      )}

      {/* the name again, for the list there is with no canvas */}
      <h3 className="poster-name hidden">{workTitle(item)}</h3>

      <PosterActions index={index} item={item} />
    </div>
  );
}

export default function WorksPosters({ works }: WorksPostersProps) {
  const noCanvas = useNoCanvas();

  return (
    // another element for the list, not this one moved: a layer the size of the
    // screen going down the page counts as the whole screen shifting
    <div key={noCanvas ? "list" : "layer"} data-works className={LAYER}>
      {works.map((item, i) => (
        <PosterTitle key={i} index={i} item={item} />
      ))}
    </div>
  );
}
