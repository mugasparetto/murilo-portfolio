"use client";

import {
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { PrismicNextLink } from "@prismicio/next";

import { measure, type Layout } from "@/slices/Hero/scene/Name";

import {
  posterFocus,
  publishPosterActions,
  publishPosterTitle,
  publishPosterView,
} from "./posterDom";
import { workLive, workTitle, type WorkItem } from "./works";

/**
 * What goes with the posters on the tunnel's wall: the two buttons each one
 * shows when it is pointed at, and the work's name in the middle of the
 * tunnel. The posters themselves are geometry — see ./Posters, which is also
 * what places the buttons and picks the name, every frame, through the
 * elements published to ./posterDom. Nothing here is positioned by React.
 *
 * Both layers are laid over the canvas, in the *canvas's* box rather than the
 * viewport's: `100vh` and `innerHeight` are an address bar apart on iOS, and
 * the buttons are placed by projecting against a camera whose aspect came from
 * the canvas.
 *
 * ── The buttons ───────────────────────────────────────────────────────────
 *
 * The nav's: the white Contact pill for "view project", an outlined one beside
 * it for "live site" — left out when the work has none. Their labels roll
 * like the nav's links, and their arrows fly through like the hero CTA's. They
 * are stacked, one over the other, which keeps them inside a wall poster seen
 * at a slant, and the group sits on the poster's middle and is only there to be clicked while the
 * poster is pointed at (`data-on`); it is in the tab order whenever the poster
 * is on screen (`data-shown`), and a focused button shows its poster as
 * pointed at.
 *
 * ── The name ──────────────────────────────────────────────────────────────
 *
 * Solid caps in Monument Extended, as the hero name and the section titles
 * are set, but without their stroked echoes — centred on the far end of the
 * tunnel, which on the gallery is the middle of the screen. One per work,
 * stacked; the one that is up has `data-on`, the one that just went has
 * `data-out`, and the change rolls like the nav's links: the next drops in
 * from the top as the last drops out of the bottom.
 */

export type WorksPostersProps = {
  works: WorkItem[];
};

/** both layers: over the canvas, and transparent to the pointer themselves */
const LAYER =
  "pointer-events-none fixed inset-0 z-10 h-screen w-full overflow-hidden";

/** the nav's caps, at its sizes */
const BUTTON =
  "fly-button group/button inline-flex items-center justify-between gap-4 rounded-xs border border-white px-4 py-2.5 text-xs leading-none tracking-[0.15em] whitespace-nowrap uppercase outline-white focus-visible:outline-2 focus-visible:outline-offset-2 md:text-sm md:tracking-[0.2em]";

/** the arrows are drawn square-ended, like the nav's hamburger bars */
function ArrowRight({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M4 12H19" />
      <path d="M13 6L19 12L13 18" />
    </svg>
  );
}

function ArrowUpRight({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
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
 * An arrow and its copy, stacked, so a hover can send one out and bring the
 * other in behind it. `dir` is the way it goes, in screen axes. See `fly-*` in
 * globals.css.
 */
function Fly({
  dir,
  icon: Icon,
}: {
  dir: [number, number];
  icon: (props: { className?: string }) => ReactNode;
}) {
  return (
    <span
      aria-hidden
      className="grid size-[1.1em] overflow-hidden *:col-start-1 *:row-start-1"
      style={{ "--fly-x": dir[0], "--fly-y": dir[1] } as CSSProperties}
    >
      <Icon className="fly-lead size-full" />
      <Icon className="fly-copy size-full" />
    </span>
  );
}

/** a label in two stacked copies, so a hover rolls it like the nav's links */
function Roll({ children }: { children: string }) {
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

function PosterActions({ index, item }: { index: number; item: WorkItem }) {
  const title = workTitle(item);
  const live = workLive(item);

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
      className="invisible absolute top-0 left-0 flex flex-col items-stretch gap-2 opacity-0 transition-opacity duration-300 ease-out will-change-transform focus-within:pointer-events-auto focus-within:opacity-100 data-on:pointer-events-auto data-on:opacity-100 data-shown:visible motion-reduce:transition-none"
    >
      <PrismicNextLink
        ref={(el: HTMLAnchorElement | null) => {
          publishPosterView(index, el);
          return () => publishPosterView(index, null);
        }}
        field={item.works}
        aria-label={`View project: ${title}`}
        className={`${BUTTON} bg-white text-black`}
      >
        <Roll>View project</Roll>
        <Fly dir={[1, 0]} icon={ArrowRight} />
      </PrismicNextLink>

      {live && (
        <a
          href={live}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Visit the live site: ${title} (opens in a new tab)`}
          className={`${BUTTON} bg-black text-white`}
        >
          <Roll>Live site</Roll>
          <Fly dir={[1, -1]} icon={ArrowUpRight} />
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

function PosterTitle({ index, text }: { index: number; text: string }) {
  const caps = text.trim().toUpperCase();
  const [layout, setLayout] = useState<Layout | null>(null);

  // measured in the real face, so wait for it if it is not in yet
  useEffect(() => {
    if (!caps) return;

    let alive = true;
    const apply = () => {
      if (alive) setLayout(measure([caps], false));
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

  return (
    <div
      ref={(el) => {
        publishPosterTitle(index, el);
        return () => publishPosterTitle(index, null);
      }}
      className="poster-title absolute top-1/2 left-1/2 -translate-1/2"
      style={
        layout
          ? ({ "--ratio": layout.inkW / layout.cap } as CSSProperties)
          : undefined
      }
    >
      {layout && (
        // As wide as a cap height of a tenth of the screen's height makes it,
        // but never more than the middle of the screen between the posters:
        // a long name comes down in size rather than running onto them.
        <svg
          viewBox={`${-layout.inkW / 2} ${-layout.cap * PAD} ${layout.inkW} ${layout.cap * (1 + 2 * PAD)}`}
          className="block h-auto w-[min(84vw,calc(9vw*var(--ratio)))] overflow-visible md:w-[min(44vw,calc(10vh*var(--ratio)))]"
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
      )}
    </div>
  );
}

export default function WorksPosters({ works }: WorksPostersProps) {
  return (
    <>
      {/* The names: the posters' buttons go over them. Hidden from assistive
          tech, which has each name on the buttons already. */}
      <div aria-hidden className={LAYER}>
        {works.map((item, i) => (
          <PosterTitle key={i} index={i} text={workTitle(item)} />
        ))}
      </div>

      <div className={LAYER}>
        {works.map((item, i) => (
          <PosterActions key={i} index={i} item={item} />
        ))}
      </div>
    </>
  );
}
