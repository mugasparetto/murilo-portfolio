"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import { usePathname } from "next/navigation";
import { useLenis } from "lenis/react";
import { PrismicRichText } from "@prismicio/react";

import { blockInset } from "@/slices/Hero/scene/Name";

import { posterSpans } from "../scene-core/presets";
import { flight } from "./flight";
import { hudLayout } from "./hud";
import { posterTitle, posterView } from "./posterDom";
import {
  closeWork,
  normalPath,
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
  workLive,
  workTitle,
  workUrl,
  workYear,
  type WorkItem,
} from "./works";
import { flyToWorks } from "./worksScroll";

/**
 * A work, open in the tunnel.
 *
 * A work has an address of its own (`/:uid`), and this is what that address
 * shows: the tunnel stays where it is, the work's poster comes off the wall
 * like a sheet of paper and settles on the left (./Paper), and its name moves
 * over to the right, where the rest of the work comes in under it — what kind
 * of work, the year, who for, a paragraph, its facts, the live site, and the
 * next piece.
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
  "text-[0.625rem] leading-none tracking-[0.2em] uppercase md:text-xs";

/** keys that would scroll the page, held still while a work is open */
const SCROLL_KEYS = new Set([
  " ",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
]);

/** the next `n` animation frames, as a promise */
const frames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
  });

/**
 * The name's place in the panel, set to the size the panel sets it at — see
 * the class on the slot. `--ratio` is the caps' width over their height.
 */
function Panel({
  index,
  item,
  open,
  next,
  slotRef,
  headingRef,
}: {
  index: number;
  item: WorkItem;
  open: boolean;
  next: { url: string; title: string } | null;
  slotRef: (el: HTMLElement | null) => void;
  headingRef: (el: HTMLElement | null) => void;
}) {
  const { caps, layout } = useTitleLayout(item);
  const title = workTitle(item);
  const client = workClient(item);
  const description = workDescription(item);
  const facts = workFacts(item);
  const live = workLive(item);
  const eyebrow = [workCategory(item), workYear(item)]
    .filter(Boolean)
    .join(" · ");

  const id = `work-detail-${index}`;
  const step = (i: number) => ({ "--i": i }) as CSSProperties;

  return (
    <section
      data-open={open || undefined}
      inert={!open}
      aria-labelledby={id}
      // its own scroll on a phone, where it can run longer than its box
      data-lenis-prevent
      // Under the poster on a phone; from md beside it, as tall as it is at
      // least, its last row (the live site and the next piece) on the
      // poster's bottom edge. See `.detail-frame` in globals.css.
      className="detail-panel absolute right-(--px) bottom-[calc(var(--block-inset)+3.5rem)] left-(--px) top-[calc(var(--py)+var(--ph)+var(--gap))] overflow-y-auto overscroll-contain data-open:pointer-events-auto md:top-(--py) md:bottom-auto md:left-auto md:flex md:min-h-(--ph) md:w-(--panel) md:flex-col md:overflow-visible"
    >
      <div
        className="detail-item flex items-center justify-between gap-4"
        style={step(0)}
      >
        <p className={`${TYPE} flex items-center gap-2.5 text-white/70`}>
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-white" />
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
          className="invisible block"
          style={
            layout
              ? {
                  width: `min(100%, calc(var(--detail-cap) * ${layout.inkW / layout.cap}))`,
                }
              : undefined
          }
        >
          {layout && (
            <TitleSvg caps={caps} layout={layout} className="block h-auto w-full" />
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
              <dt className={`${TYPE} shrink-0 text-white/50`}>{label}</dt>
              <dd className="text-right text-xs md:text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div
        className="detail-item mt-7 flex items-end justify-between gap-6 md:mt-auto md:pt-8"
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
            <Fly dir={[1, -1]} icon={ArrowUpRight} size="size-[0.9em]" />
          </a>
        ) : (
          <span />
        )}

        {next && (
          <a
            href={next.url}
            onClick={(e) => openInTunnel(e, next.url)}
            className="group/next -m-2 p-2 text-right focus-visible:outline-1 focus-visible:outline-white/60"
          >
            <span className={`${TYPE} block text-white/50`}>Next piece</span>
            <span className="mt-1.5 block text-sm underline-offset-4 group-hover/next:underline">
              {next.title}
            </span>
          </a>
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
        const t = hudLayout(count).ticks[i];
        if (t == null) resolve();
        else flyToWorks(lenis, t, resolve, { force: true, immediate });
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

        paper.work = -1;
        release();
        return;
      }

      hold();
      if (first || !isUp(want)) waits.push(fly(want, first));

      await Promise.all(waits);
      if (stale()) return;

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
      const typing = t?.closest("input, textarea, select, [contenteditable]");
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

        const scale = r.width / w;
        const dx = r.left + r.width / 2 - el.offsetLeft;
        const dy = r.top + r.height / 2 - el.offsetTop;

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
      {/* Under the names, over the canvas: enough black behind the panel to
          read it by, and none over the poster. */}
      <div
        aria-hidden
        data-on={shown >= 0 || undefined}
        className="detail-frame detail-scrim pointer-events-none fixed inset-0 z-9 h-screen w-full"
      />

      <div
        ref={layerRef}
        style={blockInset}
        className="detail-frame detail-layer pointer-events-none fixed inset-0 z-11 h-screen w-full overflow-hidden"
      >
        {/* where the poster settles, 4:3 — see ./Paper */}
        <div
          ref={slotRef}
          aria-hidden
          className="absolute top-(--py) left-(--px) h-(--ph) w-(--pw)"
        />

        {works.map((item, i) => {
          const n = (i + 1) % count;
          const nextUrl = urls[n];
          const next =
            count > 1 && nextUrl
              ? { url: nextUrl, title: workTitle(works[n]) }
              : null;

          return (
            <Panel
              key={i}
              index={i}
              item={item}
              open={shown === i}
              next={next}
              slotRef={(el) => {
                nameSlots.current[i] = el;
              }}
              headingRef={(el) => {
                headings.current[i] = el;
              }}
            />
          );
        })}
      </div>
    </>
  );
}
