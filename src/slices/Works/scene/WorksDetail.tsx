"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { usePathname } from "next/navigation";
import Lenis from "lenis";
import { useLenis } from "lenis/react";
import { PrismicRichText } from "@prismicio/react";

import { SCROLL_KEYS, TYPING } from "@/app/helpers/scrollKeys";
import { useNoCanvas } from "@/app/hooks/noCanvas";
import { intro, onNoCanvas } from "@/app/loading/intro";
import { blockInset } from "@/slices/Hero/scene/Name";

import {
  detailScroll,
  measureMedias,
  panelScroll,
  panelMedia,
  releaseName,
  resetPanelScroll,
} from "./detailScroll";

import { posterSpans } from "../scene-core/presets";
import DetailRail from "./DetailRail";
import { flight } from "./flight";
import { hudLayout } from "./hud";
import { posterTitle, posterView } from "./posterDom";
import {
  closeWork,
  normalPath,
  opening,
  paper,
  paperSettled,
  useDetail,
} from "./workDetail";
import {
  ArrowUpRight,
  BUTTON,
  Fly,
  openInTunnel,
  Roll,
  TitleSvg,
  useTitleLayout,
} from "./WorksPosters";
import {
  workCategory,
  workClient,
  workDescription,
  workFacts,
  workImages,
  workLive,
  workMedias,
  workTitle,
  workUrl,
  workYear,
  type WorkItem,
  type WorkMedia,
} from "./works";
import { flyToWorks } from "./worksScroll";
import { releaseEdge, setEdgeCanvas } from "./mediaEdge";

/**
 * A work, open in the tunnel.
 *
 * A work has an address of its own (`/:uid`), and this is what that address
 * shows: the tunnel stays where it is, the work's poster comes off the wall
 * like a sheet of paper and settles on the left (./Paper), and its name moves
 * over to the right, where the rest of the work comes in under it — what kind
 * of work, the year, who for, a paragraph, its facts, the live site, and the
 * next piece. Under all that, its pictures and films, the width of the two
 * columns, the first just showing at the foot of the screen: the panel
 * scrolls, and the poster and the name go up with it (./detailScroll).
 *
 * ── The address is the state ──────────────────────────────────────────────
 *
 * Opening a work only pushes its address (`showWork` in ./workDetail); this
 * reads the address and opens whatever work it names. So the back button
 * closes it, a fresh load of the address opens it (src/app/[uid] serves the
 * homepage there), and "next piece" is a link like any other.
 *
 * Asked for a work, it holds the scroll, puts back any poster that is off
 * the wall, flies the page to the work unless it is the one up already — the
 * HUD's flight, unstoppable while held — and then takes the poster off its
 * wall and moves the name. Asked for none, it puts the poster back and lets
 * the scroll go. A request that arrives mid-way takes over from wherever the
 * last one had got to: the poster runs either way from where it is.
 *
 * ── The name ──────────────────────────────────────────────────────────────
 *
 * The name in the middle of the tunnel (./WorksPosters) is the one that moves:
 * the panel holds an invisible copy of it at the size it is set there, and the
 * name is translated and scaled onto it — its year and buttons fading as it
 * goes — and back again on close.
 *
 * ── The poster's slot ─────────────────────────────────────────────────────
 *
 * Where the poster settles is a box in this markup, measured into
 * `paper.slot`: the layout is CSS's, and ./Paper fits the sheet into it.
 */

/** the HUD's type: small tracked caps */
const TYPE =
  "text-[0.625rem] lg:text-[0.85rem] leading-none tracking-[0.2em] uppercase md:text-xs";

/**
 * What counts as the work itself, for a click outside it to close it: the
 * poster's place, the words' block and the pictures' stack — marked
 * `data-detail-inside` — and any link or button. Everything else on the panel
 * is outside: the margins, the gap beside or under the poster, the space under
 * the last picture.
 */
const isOutside = (t: EventTarget | null) =>
  t instanceof Element && !t.closest("[data-detail-inside], a, button");

/** how far a press may move and still be a click, in CSS pixels */
const CLICK_SLOP = 8;

/** the panel's speed, in CSS pixels a frame, above which a tap only stops it */
const GLIDE_SPEED = 1;

/** the next `n` animation frames, as a promise */
const frames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });

/** the pictures' canvas, handed over once — not on every render, which would
 * make its renderer again */
const edgeCanvasRef = (el: HTMLCanvasElement | null) => {
  setEdgeCanvas(el);
  return () => setEdgeCanvas(null);
};

/** Prismic's image and file CDNs, which both answer with CORS */
const PRISMIC_HOST = /(^|\.)prismic\.io$|^prismic-io\.s3\.amazonaws\.com$/;

/**
 * One of a work's pictures or films, centred under the panel's two columns at
 * nine tenths of their width from lg (below it they keep all of it).
 *
 * A film plays, muted and looped, only while its work is open and it is on
 * the screen, and loads nothing until then.
 *
 * Near the screen's edges it is pulled out towards them, from the frame loop
 * through `mediaRef` — see ./detailScroll and ./mediaEdge. That draws it in
 * WebGL, so a file from Prismic is asked for with CORS (its CDNs allow it);
 * one from elsewhere is left as it is.
 */
function Media({
  media,
  open,
  label,
  mediaRef,
}: {
  media: WorkMedia;
  open: boolean;
  label: string;
  mediaRef: (el: HTMLElement | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!open) {
      video.pause();
      return;
    }

    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void video.play().catch(() => {});
      else video.pause();
    });
    io.observe(video);
    return () => {
      io.disconnect();
      video.pause();
    };
  }, [open]);

  const cors = PRISMIC_HOST.test(new URL(media.url).hostname)
    ? ({ crossOrigin: "anonymous" } as const)
    : {};

  const sized =
    media.width && media.height
      ? { width: media.width, height: media.height }
      : {};

  return media.kind === "video" ? (
    <video
      ref={(el) => {
        videoRef.current = el;
        mediaRef(el);
      }}
      {...cors}
      src={media.url}
      aria-label={label}
      muted
      loop
      playsInline
      preload="none"
      {...sized}
      className="block h-auto w-full bg-white/5"
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- Prismic's CDN sizes it
    <img
      {...cors}
      src={media.url}
      srcSet={media.srcSet ?? undefined}
      sizes="(min-width: 64.5625rem) 75vw, 88vw"
      alt={label}
      ref={mediaRef}
      loading="lazy"
      decoding="async"
      {...sized}
      className="block h-auto w-full bg-white/5"
    />
  );
}

/**
 * A work's panel, and its own scroll: the whole layer, so its pictures can run
 * on under both columns — see ./detailScroll for how the poster and the name
 * keep up with it.
 *
 * Its pictures are only put in while it is the work up, or the last one, so
 * the works that aren't open load none of theirs.
 */
function Panel({
  index,
  item,
  open,
  withMedia,
  next,
  prev,
  slotRef,
  headingRef,
}: {
  index: number;
  item: WorkItem;
  open: boolean;
  withMedia: boolean;
  next: { url: string; title: string } | null;
  prev: { url: string; title: string } | null;
  slotRef: (el: HTMLElement | null) => void;
  headingRef: (el: HTMLElement | null) => void;
}) {
  const scrollerRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // its own Lenis, moved from the frame loop — see ./detailScroll
  useEffect(() => {
    const el = scrollerRef.current;
    const content = bodyRef.current;
    if (!el || !content) return;

    const lenis = new Lenis({
      wrapper: el,
      content,
      autoRaf: false,
      lerp: 0.07,
      smoothWheel: true,
      syncTouch: true,
    });
    lenis.stop();
    detailScroll.panels[index] = { lenis, el, medias: [] };

    // with no frame loop to move it, the panel scrolls as the browser has it
    const drop = () => {
      lenis.destroy();
      if (detailScroll.panels[index]?.lenis === lenis) {
        detailScroll.panels[index] = null;
      }
    };
    const offNoCanvas = onNoCanvas(drop);

    // Lenis keeps the scroll's height, and measures it again only when its
    // content's box changes size — not on a change of padding, which is
    // outside that box. So its border box is watched too.
    const ro = new ResizeObserver(() => lenis.resize());
    ro.observe(content, { box: "border-box" });

    return () => {
      offNoCanvas();
      ro.disconnect();
      drop();
    };
  }, [index]);

  // scrolls only while open; on the way out it stays where it was left
  useEffect(() => {
    const lenis = detailScroll.panels[index]?.lenis;
    if (open) lenis?.start();
    else lenis?.stop();
  }, [open, index]);

  const { caps, layout } = useTitleLayout(item);
  const title = workTitle(item);
  const client = workClient(item);
  const description = workDescription(item);
  const facts = workFacts(item);
  const live = workLive(item);
  const eyebrow = [workCategory(item), workYear(item)]
    .filter(Boolean)
    .join(" · ");

  const medias = withMedia ? workMedias(item) : [];
  // drawn by the canvas when there is one
  const poster = useNoCanvas() && withMedia ? workImages(item)[0] : null;
  const mediaEls = useRef<(HTMLElement | null)[]>([]);

  // its pictures handed to the frame loop to be drawn, measured again on any
  // change of size — see ./detailScroll
  useEffect(() => {
    const p = detailScroll.panels[index];
    const el = scrollerRef.current;
    const body = bodyRef.current;
    if (!p || !el || !body) return;

    p.medias = mediaEls.current
      .slice(0, medias.length)
      .filter((m): m is HTMLElement => m != null)
      .map(panelMedia);
    if (!p.medias.length) return;

    const ro = new ResizeObserver(() => measureMedias(p));
    ro.observe(el);
    ro.observe(body);
    return () => {
      ro.disconnect();
      for (const r of p.medias) {
        r.el.style.opacity = "";
        releaseEdge(r.el);
      }
      p.medias = [];
    };
  }, [index, medias.length]);

  const id = `work-detail-${index}`;
  const step = (i: number) => ({ "--i": i }) as CSSProperties;

  // A click outside the work closes it (see `isOutside`) — but only one that
  // started outside too, so a drag selecting its words doesn't, that did not
  // move, and that wasn't a finger stopping a fling: a tap to stop the panel
  // is not a request to leave.
  //
  // "Gliding" is the panel's speed, not Lenis's `isScrolling`: that stays on
  // to the last half pixel of the ease, a second and more after the panel
  // looks still (lerp 0.07), and on for 400ms after a native scroll — the
  // first click after a scroll was eaten. And a mouse click doesn't stop a
  // glide anyway, so only a touch is held to it.
  const press = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent) => {
    const lenis = detailScroll.panels[index]?.lenis;
    const gliding =
      e.pointerType === "touch" && Math.abs(lenis?.velocity ?? 0) > GLIDE_SPEED;
    press.current =
      e.isPrimary && !gliding && isOutside(e.target)
        ? { x: e.clientX, y: e.clientY }
        : null;
  };
  const onClick = (e: ReactMouseEvent) => {
    const p = press.current;
    press.current = null;
    if (!p || !isOutside(e.target)) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_SLOP) return;
    closeWork();
  };

  return (
    <section
      ref={scrollerRef}
      data-open={open || undefined}
      // the panel whose scroll the work's rail shows — see ./DetailRail
      data-rail={withMedia || undefined}
      inert={!open}
      aria-labelledby={id}
      onPointerDown={onPointerDown}
      onClick={onClick}
      // its own scroll, not the page's — see ./detailScroll
      data-lenis-prevent
      className="detail-panel absolute inset-0 overflow-y-auto overscroll-contain data-open:pointer-events-auto"
    >
      <div ref={bodyRef} className="px-(--px) pt-(--py) pb-70">
        {/* The poster, then the panel: under it below lg, beside it from lg
            and as tall as it at least, its rows centred on it. See
            `.detail-frame` in globals.css. */}
        <div className="lg:flex lg:gap-(--gap)">
          {/* The poster's place. It is drawn there by ./Paper, into the
              layer's own slot (below), and moved up with this scroll. */}
          <div
            aria-hidden
            data-detail-inside
            className="h-(--ph) w-(--pw) shrink-0"
          >
            {poster && (
              // eslint-disable-next-line @next/next/no-img-element -- Prismic's CDN sizes it
              <img src={poster} alt="" className="size-full object-cover" />
            )}
          </div>

          <div className="mt-(--gap) lg:mt-0 lg:flex lg:min-h-(--ph) lg:w-(--panel) lg:shrink-0 lg:flex-col lg:justify-center">
            {/* the words' block, as tall as its words: beside a taller
                poster, the space above and below it is outside */}
            <div data-detail-inside>
              <div
                className="detail-item flex items-center justify-between gap-4"
                style={step(0)}
              >
                <p
                  className={`${TYPE} flex items-center gap-2.5 text-white/70`}
                >
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full bg-white"
                  />
                  {eyebrow || "Selected work"}
                </p>

                <button
                  type="button"
                  onClick={closeWork}
                  className={`${TYPE} -m-2 flex cursor-pointer items-center gap-2 p-2 text-white/70 transition-colors hover:text-white focus-visible:outline-1 focus-visible:outline-white/60`}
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
              </div>

              <h2
                ref={headingRef}
                id={id}
                tabIndex={-1}
                className="mt-4 outline-none md:mt-5"
              >
                <span className="sr-only">{title}</span>
                {/* Where the name in the middle of the tunnel lands. Invisible: it is
            the real one that is seen, moved onto this. */}
                <span
                  ref={slotRef}
                  aria-hidden
                  className="detail-slot invisible block"
                  style={
                    layout
                      ? {
                          width: `min(100%, calc(var(--detail-cap) * ${layout.inkW / layout.cap}))`,
                        }
                      : undefined
                  }
                >
                  {layout && (
                    <TitleSvg
                      caps={caps}
                      layout={layout}
                      className="block h-auto w-full"
                    />
                  )}
                </span>
              </h2>

              {client && (
                <p
                  className="detail-item mt-2.5 text-sm text-white md:mt-3 md:text-base"
                  style={step(1)}
                >
                  {client}
                </p>
              )}

              {description && (
                <div
                  className="detail-item mt-5 text-[0.8125rem] leading-relaxed text-white/70 md:mt-6 md:text-sm"
                  style={step(2)}
                >
                  <PrismicRichText
                    field={description}
                    components={{
                      paragraph: ({ children }) => (
                        <p className="mt-3 first:mt-0">{children}</p>
                      ),
                    }}
                  />
                </div>
              )}

              {facts.length > 0 && (
                <dl
                  className="detail-item mt-6 border-b border-white/15 md:mt-7"
                  style={step(3)}
                >
                  {facts.map(({ label, value }, i) => (
                    <div
                      key={i}
                      className="flex items-baseline justify-between gap-6 border-t border-white/15 py-2.5 md:py-3"
                    >
                      <dt className={`${TYPE} shrink-0 text-white/50`}>
                        {label}
                      </dt>
                      <dd className="text-right text-xs md:text-sm">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              <div
                className="detail-item mt-7 flex items-end justify-between gap-6 "
                style={step(4)}
              >
                {live ? (
                  <a
                    href={live}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Visit the live website: ${title} (opens in a new tab)`}
                    className={`${BUTTON} bg-white text-black`}
                  >
                    <Roll>Live website</Roll>
                    <Fly
                      dir={[1, -1]}
                      icon={ArrowUpRight}
                      size="size-[0.9em]"
                    />
                  </a>
                ) : (
                  <span />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Its pictures and films, under both columns, one under another —
            the first just in at the foot of the screen (`.detail-media`). */}
        {medias.length > 0 && (
          // one block, gaps and all: a tap between two pictures is a near
          // miss, not a way out
          <div
            data-detail-inside
            className="detail-item detail-media mx-auto flex flex-col gap-4 lg:w-9/10 lg:gap-8"
            style={step(5)}
          >
            {medias.map((media, i) => (
              <Media
                key={i}
                media={media}
                open={open}
                label={`${title}, ${i + 1} of ${medias.length}`}
                mediaRef={(el) => {
                  mediaEls.current[i] = el;
                }}
              />
            ))}
          </div>
        )}

        {/* The titles roll like the nav's links. The roll clips to its line, so
            from lg the line is tall enough for the accents on a capital. */}
        {(next || prev) && (
          <div
            className="detail-item mt-6 flex justify-between lg:mx-auto lg:mt-12 lg:w-[90%]"
            style={step(6)}
          >
            {prev && (
              <a
                href={prev.url}
                onClick={(e) => openInTunnel(e, prev.url)}
                className="group/button -m-2 p-2 text-left focus-visible:outline-1 focus-visible:outline-white/60 flex-1 lg:flex-initial"
              >
                <span className={`${TYPE} block text-white/50`}>
                  Previous piece
                </span>
                <span className="mt-1.5 block text-lg lg:text-4xl lg:leading-[1.4] font-display uppercase">
                  <Roll>{prev.title}</Roll>
                </span>
              </a>
            )}
            {next && (
              <a
                href={next.url}
                onClick={(e) => openInTunnel(e, next.url)}
                className="group/button -m-2 p-2 text-right focus-visible:outline-1 focus-visible:outline-white/60 flex-1 lg:flex-initial"
              >
                <span className={`${TYPE} block text-white/50`}>
                  Next piece
                </span>
                <span className="mt-1.5 block text-lg lg:text-4xl lg:leading-[1.4] font-display uppercase">
                  <Roll>{next.title}</Roll>
                </span>
              </a>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default function WorksDetail({ works }: { works: WorkItem[] }) {
  const count = works.length;
  const pathname = usePathname();
  const lenis = useLenis();
  const shown = useDetail((s) => s.shown);

  // the work up, or the last one, still fading: the one whose pictures are in
  const [last, setLast] = useState(-1);
  if (shown >= 0 && shown !== last) setLast(shown);

  const urls = useMemo(
    () =>
      works.map((item) => {
        const url = workUrl(item);
        return url ? normalPath(url) : null;
      }),
    [works],
  );
  const want = urls.indexOf(normalPath(pathname ?? "/"));

  const layerRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const nameSlots = useRef<(HTMLElement | null)[]>([]);
  const headings = useRef<(HTMLElement | null)[]>([]);

  /** the request being worked on, and whether any has been yet */
  const run = useRef({ gen: 0, first: true });

  // for letting the page go on the way out
  const lenisRef = useRef(lenis);
  useEffect(() => {
    lenisRef.current = lenis;
  }, [lenis]);

  // before the scene mounts, which is what reads it: see `opening`
  useEffect(() => {
    opening.work = want;
  }, [want]);

  // ── The address, followed ─────────────────────────────────────────────
  useEffect(() => {
    if (!lenis) return;

    const r = run.current;
    const gen = ++r.gen;
    const first = r.first;
    r.first = false;

    const stale = () => run.current.gen !== gen;

    const hold = () => {
      lenis.stop();
      useDetail.setState({ held: true });
    };
    const release = () => {
      lenis.start();
      useDetail.setState({ held: false });
    };

    /** whether work `i` is the one the flight has up, name and all */
    const isUp = (i: number) => {
      const spans = posterSpans(count);
      return flight.active && flight.s >= spans[i] && flight.s < spans[i + 1];
    };

    /** the HUD's flight to work `i`, as a promise of arriving */
    const fly = (i: number, immediate: boolean) =>
      new Promise<void>((resolve) => {
        // with no canvas it opens over the list, wherever that is, and a flight
        // that had already left has nowhere to arrive
        const off = onNoCanvas(resolve);
        const arrive = () => {
          off();
          resolve();
        };
        const t = hudLayout(count).ticks[i];
        if (t == null) arrive();
        else if (intro.canvas) {
          flyToWorks(lenis, t, arrive, { force: true, immediate });
        }
      });

    void (async () => {
      if (first) {
        // a plain load of the homepage: nothing to open
        if (want < 0) return;

        // Loaded at a work's address. The section measures itself in its
        // own effect, which runs after this one, so give it a frame before
        // jumping there.
        hold();
        await frames(2);
        if (stale()) return;

        // No canvas after all: the page has just got shorter, and closing the
        // work should leave the visitor at the list it is from.
        onNoCanvas(() => {
          requestAnimationFrame(() => {
            const list = document.getElementById("works");
            if (!list) return;
            // by the page's own scroll: Lenis still has the one from before
            const y = list.getBoundingClientRect().top + window.scrollY;
            lenis.scrollTo(y, { immediate: true, force: true });
          });
        });
      }

      const out = paper.work;

      // the one already off the wall, perhaps on its way back: back out
      if (want >= 0 && out === want) {
        hold();
        paper.to = 1;
        useDetail.setState({ shown: want });
        return;
      }

      const waits: Promise<void>[] = [];

      if (out >= 0) {
        const focused = layerRef.current?.contains(document.activeElement);
        useDetail.setState({ shown: -1 });
        paper.to = 0;
        waits.push(paperSettled());

        // the keyboard goes back to the work's own link, once it is there
        if (focused && want < 0) {
          waits.push(
            paperSettled().then(() => {
              posterView(out)?.focus({ preventScroll: true });
            }),
          );
        }
      }

      if (want < 0) {
        await Promise.all(waits);
        if (stale()) return;

        // its panel back to the top, for the next time it opens
        resetPanelScroll(out);
        paper.work = -1;
        release();
        return;
      }

      hold();
      if (first || !isUp(want)) waits.push(fly(want, first));

      await Promise.all(waits);
      if (stale()) return;

      if (out >= 0) resetPanelScroll(out);
      paper.work = want;
      paper.to = 1;
      useDetail.setState({ shown: want });
    })();
  }, [want, lenis, count]);

  // Gone with the section: let the page scroll, and put everything back —
  // ready to start over as if loaded, which is what a remount is.
  useEffect(() => {
    const r = run.current;
    const held = lenisRef;

    return () => {
      r.gen++;
      r.first = true;
      paper.to = 0;
      paper.t = 0;
      paper.work = -1;
      if (useDetail.getState().held) held.current?.start();
      useDetail.setState({ shown: -1, held: false });
    };
  }, []);

  // ── The keyboard, while a work is held ────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!useDetail.getState().held) return;

      if (e.key === "Escape") {
        closeWork();
        return;
      }

      // Lenis has stopped the wheel and the finger, but not the keys
      const t = e.target instanceof Element ? e.target : null;
      const typing = t?.closest(TYPING);
      const inPanel = t?.closest(".detail-panel");
      if (SCROLL_KEYS.has(e.key) && !typing && !inPanel) e.preventDefault();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── The poster's slot ─────────────────────────────────────────────────
  useEffect(() => {
    const el = slotRef.current;
    const layer = layerRef.current;
    if (!el || !layer) return;

    const measure = () => {
      const r = el.getBoundingClientRect();
      const box = layer.getBoundingClientRect();
      paper.slot = {
        x: r.left - box.left,
        y: r.top - box.top,
        w: r.width,
        h: r.height,
      };
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(layer);
    return () => ro.disconnect();
  }, []);

  // ── The name, moved onto its place in the panel ───────────────────────
  useLayoutEffect(() => {
    let raf = 0;
    let tries = 0;

    /** every name where it belongs: the shown one on its slot, the rest home */
    const place = (instant: boolean) => {
      let missing = false;

      for (let i = 0; i < count; i++) {
        const el = posterTitle(i);
        if (!el) continue;

        if (i !== shown) {
          if (el.hasAttribute("data-detail")) {
            // Scrolled with its panel: home from where it is seen, the
            // scroll folded into the move it flies back along.
            const y = releaseName(el);
            if (y && el.style.transform) {
              el.style.transition = "none";
              el.style.transform = `translateY(${-y}px) ${el.style.transform}`;
              void el.offsetWidth;
              el.style.transition = "";
            }

            el.removeAttribute("data-detail");
            el.style.transform = "";
            el.inert = false;
          }
          continue;
        }

        const slot = nameSlots.current[i];
        const r = slot?.getBoundingClientRect();
        // laid out without the move: offsets ignore transforms, and the block
        // is centred on its own top-left by a translate of half itself
        const w = el.offsetWidth;

        if (!r || !r.width || !w) {
          missing = true;
          continue;
        }

        // Where it is in its panel at the top: the scroll is added on its
        // own, every frame (./detailScroll).
        const scale = r.width / w;
        const dx = r.left + r.width / 2 - el.offsetLeft;
        const dy = r.top + panelScroll(i) + r.height / 2 - el.offsetTop;

        if (instant) el.style.transition = "none";
        el.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
        el.setAttribute("data-detail", "");
        el.inert = true;
        if (instant) {
          void el.offsetWidth;
          el.style.transition = "";
        }
      }

      // the name or its slot not laid out yet — the face may still be coming
      if (missing && tries++ < 120) {
        raf = requestAnimationFrame(() => place(instant));
      }
    };

    place(false);

    const onResize = () => place(true);
    window.addEventListener("resize", onResize);

    // the keyboard to the work, once its panel is in
    const focus =
      shown >= 0
        ? window.setTimeout(() => {
            headings.current[shown]?.focus({ preventScroll: true });
          }, 900)
        : 0;

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(focus);
      window.removeEventListener("resize", onResize);
    };
  }, [shown, count]);

  return (
    <>
      {/* The black behind it all is in the tunnel's scene, under the poster
          — see ./Scrim. */}
      <div
        ref={layerRef}
        style={blockInset}
        className="detail-frame detail-layer pointer-events-none fixed inset-0 z-11 h-screen w-full overflow-hidden"
      >
        {/* where the open work's pictures are drawn, over the tunnel and under
            the panel's words — see ./mediaEdge */}
        <canvas
          ref={edgeCanvasRef}
          aria-hidden
          className="invisible absolute inset-0 size-full"
        />

        {/* where the poster settles, 4:3 — see ./Paper */}
        <div
          ref={slotRef}
          aria-hidden
          className="absolute top-(--py) left-(--px) h-(--ph) w-(--pw)"
        />

        {works.map((item, i) => {
          const n = (i + 1) % count;
          const p = (i + count - 1) % count;
          const nextUrl = urls[n];
          const prevUrl = urls[p];
          const next =
            count > 1 && nextUrl
              ? { url: nextUrl, title: workTitle(works[n]) }
              : null;
          const prev =
            count > 1 && prevUrl
              ? { url: prevUrl, title: workTitle(works[p]) }
              : null;

          return (
            <Panel
              key={i}
              index={i}
              item={item}
              open={shown === i}
              withMedia={last === i}
              next={next}
              prev={prev}
              slotRef={(el) => {
                nameSlots.current[i] = el;
              }}
              headingRef={(el) => {
                headings.current[i] = el;
              }}
            />
          );
        })}

        {/* the open work's scrollbar, over its panel — see ./DetailRail */}
        <DetailRail index={last} open={shown >= 0} />
      </div>
    </>
  );
}
