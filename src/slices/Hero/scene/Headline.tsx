"use client";

import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { KeyTextField } from "@prismicio/client";
import { useLenis } from "lenis/react";

import { clipToBackdrop, createBackdropClip } from "@/app/helpers/backdrop";
import { goToSection } from "@/app/components/sections";
import { intro } from "@/app/loading/intro";
import { useSectionOnScreenRef } from "@/app/helpers/sectionVisibility";
import { blockInset, nameBand, type BandRect } from "./Name";
import { openDoorForm, useDoorForm } from "./doorStretch";
import GlowButton from "@/app/components/GlowButton";
import { Fly, Roll } from "@/slices/Works/scene/WorksPosters";

/**
 * The headline is the paragraph under the name — read the two as one block:
 * an <h1> with its reflections, and this hanging off the bottom of it.
 *
 * It's DOM for the same reasons the name is: above the canvas, so Vignette and
 * Noise never touch it, and out of reach of the pointer parallax. It splits the
 * same way too — <HeadlineOverlay /> in the Hero section owns the markup,
 * <HeadlineDriver /> in the scene places it once a frame — and meets at the
 * module-scoped `overlay` handle below.
 *
 * Where it differs from the name is what it hides behind. The name is cut by
 * the door; this deliberately isn't, so it stays legible while the door opens
 * over it. The one thing that does swallow it is the About backdrop, which
 * wipes up over the whole hero — that plane publishes its outline and the
 * driver clips against it, since a DOM overlay can't be depth-tested.
 *
 * Placement is entirely inherited: the driver only sets the band's y to the
 * bottom edge of the name block, which <NameOverlay /> and this compute from
 * the identical call. Everything else is static CSS — the left inset matches
 * the name's, and the gap is padding on the band, which is what keeps the
 * band's box origin exactly at the name's bottom edge and so keeps the clip
 * coordinates honest.
 */

/**
 * Square-ended and mitred like the Works buttons' icons, its view box cropped
 * close to the ink for the same reason theirs are.
 */
function SendIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-1 0 25 25"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="square"
      className={className}
    >
      <path d="M22 2L11 13" />
      <path d="M22 2L15 22L11 13L2 9L22 2Z" />
    </svg>
  );
}

/** the contact section's <ArrowUp />, the other way up */
function ArrowDown({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 3 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.25}
      strokeLinecap="square"
      className={className}
    >
      <path d="M12 5V18" />
      <path d="M7 13L12 18L17 13" />
    </svg>
  );
}

/**
 * The Works buttons' caps and rolls (WorksPosters' BUTTON), with more room
 * round them, in <GlowButton />'s own shape and lit edge. Below md they are
 * slimmer and the label stands alone, its icon hidden.
 */
const CTA =
  "fly-button group/button pointer-events-auto px-5 py-3 text-xs tracking-[0.15em] whitespace-nowrap uppercase md:gap-6 md:px-6 md:py-4 md:text-sm md:tracking-[0.2em]";

type Props = {
  tagline: KeyTextField;
  description: KeyTextField;
};

/**
 * What the glass is made of, shared with the patch behind <ScrollCue />.
 *
 * No blur below md, just a heavier tint: a blur over the canvas is redone every
 * frame, and on a phone the scroll waits on the frame.
 */
export const GLASS = "bg-black/40 md:bg-black/25 backdrop-blur-[3px]";

/**
 * Where the glass shows: whole behind the text and gone by its box's edges, so
 * it never reads as a panel. The top fade fits in the gap under the name. The
 * sides follow the text, whose left and right the observer below publishes as
 * `--text-left` and `--text-right`; `--reach` is how far the glass runs on past
 * it. The middle stops round the ramps off — a plain two-stop fade shows its
 * corner.
 */
const glassShape: CSSProperties = {
  width: "calc(var(--text-right, 0px) + var(--reach))",
  maskImage: [
    "linear-gradient(to right, transparent calc(var(--text-left, 0px) - 80px), rgb(0 0 0 / 0.2) calc(var(--text-left, 0px) - 60px), rgb(0 0 0 / 0.8) calc(var(--text-left, 0px) - 20px), #000 var(--text-left, 0px), #000 calc(var(--text-right, 0px) - 60px), rgb(0 0 0 / 0.8) calc(100% - (var(--reach) + 60px) * 0.75), rgb(0 0 0 / 0.2) calc(100% - (var(--reach) + 60px) * 0.25), transparent)",
    "linear-gradient(to bottom, transparent, rgb(0 0 0 / 0.2) 8px, rgb(0 0 0 / 0.8) 24px, #000 32px, #000 55%, rgb(0 0 0 / 0.8) 66%, rgb(0 0 0 / 0.2) 89%, transparent)",
  ].join(", "),
  maskComposite: "intersect",
};

const overlay: {
  band: HTMLDivElement | null;
  /** the blurred patch behind the text, see {@link HeadlineOverlay} */
  glass: HTMLDivElement | null;
  /** border-box height, kept current by a resize observer */
  height: number;
} = { band: null, glass: null, height: 0 };

/**
 * Lives in the Hero section, above the canvas. Nothing here changes after
 * mount — <HeadlineDriver /> only ever touches the band's transform and clip,
 * and the same two on the glass.
 *
 * The glass is the soft blur that keeps the stars and the mountains' lines out
 * of the copy. It's the band's sibling and not its child because of the clip:
 * an element with a `clip-path` is as far as a `backdrop-filter` inside it can
 * see, so a nested glass would lose the canvas, and its blur with it, the
 * moment the About backdrop reached the band. On one element the two combine
 * fine. Its box has the band's origin and height, so both take the same clip.
 */
export default function HeadlineOverlay({
  tagline = "",
  description = "",
}: Props) {
  const head = (tagline ?? "").trim();
  const body = (description ?? "").trim();
  const band = useRef<HTMLDivElement | null>(null);
  const glass = useRef<HTMLDivElement | null>(null);
  const text = useRef<HTMLDivElement | null>(null);
  const lenis = useLenis();

  // The door stretches right across this when it opens for its form, and it is
  // drawn over the door: so it goes first, and is back once the door has let
  // the space go. On the band and the glass themselves, which are siblings so
  // that the glass keeps its blur.
  const away = useDoorForm((s) => s.open);
  const fade = `transition-opacity ease-out motion-reduce:transition-none ${away ? "opacity-0 duration-200" : "delay-450 duration-400"}`;

  // the block's height is whatever the type wraps to, so let the browser report
  // it: the observer covers the breakpoint steps and the font swap alike, and
  // the driver never has to touch the layout.
  //
  // Border box, explicitly: the gap under the name is padding, and a padding
  // step at a breakpoint leaves the *content* box untouched, so the default
  // observer would never fire for it and the clip would run a gap behind.
  useEffect(() => {
    const el = band.current;
    const glassEl = glass.current;
    const textEl = text.current;
    if (!el || !glassEl || !textEl) return;

    overlay.band = el;
    overlay.glass = glassEl;

    // The text is watched as well: the font swap can widen it, and the glass
    // with it, without changing the band's own box. Layout is clean inside an
    // observer, so these reads don't force one.
    const ro = new ResizeObserver(() => {
      overlay.height = el.offsetHeight;
      glassEl.style.height = `${overlay.height - 30}px`;
      glassEl.style.setProperty("--text-left", `${textEl.offsetLeft}px`);
      glassEl.style.setProperty(
        "--text-right",
        `${textEl.offsetLeft + textEl.offsetWidth}px`,
      );
    });
    ro.observe(el, { box: "border-box" });
    ro.observe(textEl);

    return () => {
      ro.disconnect();
      overlay.band = null;
      overlay.glass = null;
      overlay.height = 0;
    };
  }, [head, body]);

  if (!head && !body) return null;

  return (
    <>
      <div
        ref={glass}
        aria-hidden
        data-overlay-band=""
        data-reveal="glass"
        // The reach is short on a portrait screen, where the door stands right
        // beside the text and a longer one would wash out its corner.
        className={`pointer-events-none fixed top-0 left-0 z-1 max-w-full [--reach:80px] portrait:[--reach:16px] ${GLASS} ${fade}`}
        style={{
          ...glassShape,
          willChange: "transform",
          // revealed by the driver together with the band
          visibility: "hidden",
        }}
      />

      <div
        ref={band}
        // <Diagnostics />'s key 3 hides every band by this attribute — see the
        // toggle table there. Nothing but the harness reads it.
        data-overlay-band=""
        // the page's intro brings its children in: see app/loading/reveal
        data-reveal="headline"
        inert={away}
        // the sizes step at the breakpoints and nothing here reads the viewport,
        // so they're media queries rather than a measured table: no re-render on
        // resize, and the server renders what the client hydrates. The gap under
        // the name is padding, not a margin, so the band's box still starts
        // exactly at the name's bottom edge — which is what the clip counts on.
        //
        // The side inset matches the centred name svg's left edge, which pulls in
        // below md; both values come from `blockFill` via `blockInset`, so the two
        // still move together. Past the name's 1920px cap (TITLE_MAX) the inset
        // follows the capped svg instead; the percentage is of the viewport,
        // which is this fixed band's containing block.
        className={`pointer-events-none fixed top-0 left-0 z-1 w-full px-(--block-inset) pt-4 md:px-[max(var(--block-inset-md),calc((100%-1920px)/2))] md:pt-7 lg:pt-9 xl:pt-10 2xl:pt-11 ${fade}`}
        style={{
          ...blockInset,
          contain: "layout style",
          // moved every frame and never re-laid-out, so keep it on its own
          // compositor layer
          willChange: "transform",
          // the driver reveals it once it has placed it, so it can't flash at the
          // top of the viewport first
          visibility: "hidden",
        }}
      >
        <hr className="border-white/60 pb-3 md:hidden" />

        {/* as wide as its longest line, which is what the glass is sized to */}
        <div ref={text} className="w-fit">
          {head && (
            <h2 className="flex items-center font-display m-0 text-lg leading-tight font-extrabold text-white uppercase lg:text-xl xl:text-2xl 2xl:text-3xl">
              <span>{head.split(" ")[0]}</span>
              <span className="h-0.5 w-1 lg:w-12 xl:w-18 mx-1 md:mx-1 lg:mx-4 xl:mx-6 bg-white opacity-0 lg:opacity-100" />
              <span>{head.split(" ")[1]}</span>
            </h2>
          )}

          {body && (
            <p className="m-0 mt-1 max-w-full text-sm leading-relaxed text-white/70 md:max-w-76 lg:mt-1 lg:max-w-md lg:text-sm xl:max-w-lg 2xl:max-w-140 2xl:text-base">
              {body}
            </p>
          )}
        </div>

        {/* one width for both: stacked below md, side by side from there */}
        <div className="mt-5 grid w-fit auto-cols-fr auto-rows-fr grid-flow-col md:grid-flow-row gap-3 md:mt-10 lg:grid-flow-col lg:gap-6">
          <GlowButton
            onClick={() => goToSection(lenis, "#works")}
            className={CTA}
            tint="#000"
            textColor="#fff"
            cut={12}
            ring={1.5}
          >
            <Roll>View works</Roll>
            {/* top to bottom, the way the arrow points */}
            <span className="hidden md:contents">
              <Fly dir={[0, 1]} icon={ArrowDown} size="size-[1.1em]" />
            </span>
          </GlowButton>
          {/* the door stretches, and the form comes up in it: ./doorStretch.
              With no canvas there is no door, and the page would be held under
              one that never opens: so to the form at the page's foot */}
          <GlowButton
            onClick={(e) =>
              intro.canvas
                ? openDoorForm(e.currentTarget)
                : goToSection(lenis, "#contact")
            }
            className={CTA}
            tint="#fff"
            textColor="#000"
            cut={12}
          >
            <Roll>Get in touch</Roll>
            {/* up and to the right, the way the plane points */}
            <span className="hidden md:contents">
              <Fly dir={[1, -1]} icon={SendIcon} size="size-[1.25em]" />
            </span>
          </GlowButton>
        </div>
      </div>
    </>
  );
}

/**
 * Lives in the scene. Renders nothing — it pins <HeadlineOverlay /> to the
 * bottom of the name and clips it to whatever the About backdrop leaves
 * uncovered, skipping writes that wouldn't change anything so an idle desktop
 * settles to zero DOM work.
 */
export function HeadlineDriver() {
  const { camera, size } = useThree();

  const rect = useMemo<BandRect>(() => ({ y: 0, height: 0 }), []);
  const clip = useMemo(() => createBackdropClip(), []);
  const glassClip = useMemo(() => createBackdropClip(), []);
  const lastY = useRef(NaN);
  const lastHidden = useRef<boolean | null>(null);
  const heroOnScreen = useSectionOnScreenRef("scene-hero");

  useFrame(() => {
    const { band, glass } = overlay;
    if (!band || !glass || !nameBand(rect, camera, size.width, size.height))
      return;

    // the name's bottom edge — the last echo's baseline, or the type's own
    // below md, where there are no echoes — is the band's top
    const y = rect.y + rect.height;
    const bandH = overlay.height;

    // Off the top isn't enough on its own. The camera stops carrying the band
    // once the hero is over, so on a short viewport — where the band is taller
    // than the screen — it parks part-way up and never clears it, and the About
    // backdrop it clips against doesn't reach the screen's sides on a wide one.
    // It showed through About and on down the Works tunnel. So it goes when the
    // hero's own group does: the section is off screen, nothing of the hero is
    // drawn, and nothing it owns should be either.
    const hidden = !heroOnScreen.current || y + bandH < 0;
    if (hidden !== lastHidden.current) {
      band.style.visibility = hidden ? "hidden" : "visible";
      glass.style.visibility = band.style.visibility;
      lastHidden.current = hidden;
    }
    if (hidden) return;

    // compositor-only — the raster is reused, never redrawn. Compared as a
    // number so an unchanged frame doesn't even build the string.
    if (y !== lastY.current) {
      band.style.transform = `translate3d(0,${y}px,0)`;
      glass.style.transform = band.style.transform;
      lastY.current = y;
    }

    // the band's box starts at the name's bottom edge, so the outline has to be
    // projected relative to `y`
    clipToBackdrop(clip, band, camera, size.width, size.height, y, bandH);
    clipToBackdrop(glassClip, glass, camera, size.width, size.height, y, bandH);
  });

  return null;
}
