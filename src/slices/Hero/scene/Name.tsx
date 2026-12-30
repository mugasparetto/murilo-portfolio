"use client";

import {
  CSSProperties,
  RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { KeyTextField } from "@prismicio/client";

import { BREAKPOINTS, useBreakpoints } from "@/app/hooks/breakpoints";
import { toBaseFrame } from "@/app/components/ParallaxRig";
import { useSectionOnScreenRef } from "@/app/helpers/sectionVisibility";
import {
  clipPolygonToRect,
  clipToBackdrop,
  createBackdropClip,
} from "@/app/helpers/backdrop";
import type { DoorProjection } from "../scene-core/doorProjection";
import { restCamera } from "../scene-core/doorRest";

/**
 * The name is a DOM overlay, not scene geometry, because every requirement
 * pulls that way:
 *
 * - it sits above the canvas, so Vignette/Noise/Bloom never touch it;
 * - the DOM knows nothing about the camera, so the pointer parallax can't
 *   move it;
 * - "fills the viewport width, pinned near the top" is a layout problem, and
 *   scaling measured type to the width beats a per-breakpoint size table.
 *
 * It therefore comes in two halves, since a DOM tree can't live inside the
 * R3F reconciler:
 *
 * - <NameOverlay />, mounted in the Hero section, owns the markup;
 * - <NameDriver />, mounted in the scene, reads the camera once per frame and
 *   writes to that markup — no React render involved.
 *
 * They meet at the module-scoped `overlay` handle below, the same way
 * <ParallaxRig /> publishes its cancel matrix. There is only ever one hero
 * name, so a singleton is honest here.
 *
 * Everything here is arranged so the type is rasterised **once**:
 *
 * - the SVG carries a viewBox fitted to the measured glyphs, so the browser
 *   scales it to the viewport width on its own — no per-frame size maths, and
 *   nothing inside the SVG ever changes;
 * - the scroll drift is a CSS transform on the band, which the compositor
 *   applies to the finished raster. It's rounded to whole pixels so the text
 *   is never resampled;
 * - the door cut-out is the one thing that can force a repaint, so it's
 *   skipped entirely unless the door is actually over the type, and the band
 *   is only as tall as the block so the damaged area stays small.
 *
 * The two frames the driver works in are deliberately different: the drift is
 * projected through the *base* pose so parallax can't reach the type, while
 * the door is projected through the *live* camera, because it's ordinary
 * scene geometry that parallax really does slide across the screen.
 *
 * The cut-out reproduces the old stencil mask: the name hides behind the door
 * regardless of its real depth, which matters because it actually sits ~7000
 * units *in front* of it.
 */

export type Layout = {
  /** cap height at NOMINAL */
  cap: number;
  /** widest line's ink width at NOMINAL — the viewBox width */
  inkW: number;
  /** drop from the caps to the faintest echo's baseline — the viewBox height */
  depth: number;
  /** baseline of each line, caps of the first resting on y = 0 */
  baselines: number[];
  /** text origin that centres each line's ink on x = 0 */
  origins: number[];
  /** each line's own ink width at NOMINAL: what `align="left"` shifts by */
  widths: number[];
  /** each echo resolved: its baseline, and its stroke width in cap heights */
  echoes: {
    reveal: number;
    baseline: number;
    stroke: number;
    opacity: number;
  }[];
};

/**
 * One stroked echo under a block, in cap heights so it holds at any size:
 *
 * - `gap`: its baseline's drop from the last line's baseline (not from the
 *   echo above it), so each one can be moved on its own;
 * - `reveal`: the share of its caps still shown, measured up from its own
 *   baseline;
 * - `stroke`: its outline width, {@link ECHO_STROKE} when left out;
 * - `opacity`: 1 when left out.
 */
export type Echo = {
  gap: number;
  reveal: number;
  stroke?: number;
  opacity?: number;
};

const overlay: {
  band: HTMLDivElement | null;
  /**
   * Full-width box around the svg, carrying the About backdrop's cut-out. The
   * band itself carries the door's, and nesting the two intersects them, so
   * neither has to know about the other's path.
   */
  ink: HTMLDivElement | null;
  layout: Layout | null;
  /** the fill in use this breakpoint — see `blockFill` */
  fill: number;
} = { band: null, ink: null, layout: null, fill: 0 };

/**
 * The hero name's widest line, at {@link NOMINAL}, as last measured (0 until
 * then). Published so another title can be set at the name's own size: the
 * name fills `blockFill` of the viewport with this width, so a block `inkW`
 * wide at the same size is `blockFill * inkW / heroInkW` of it. See the
 * contact's title below `md`.
 */
const heroInk = { w: 0, listeners: new Set<() => void>() };

const subscribeHeroInk = (fn: () => void) => {
  heroInk.listeners.add(fn);
  return () => {
    heroInk.listeners.delete(fn);
  };
};

/** the hero name's measured ink width, live: see `heroInk` */
export const useHeroInkWidth = () =>
  useSyncExternalStore(
    subscribeHeroInk,
    () => heroInk.w,
    () => 0,
  );

/** size the glyphs are measured at; the viewBox scales them from here */
const NOMINAL = 100;

/**
 * Gap above the caps, as a share of the viewport height.
 *
 * Exported alongside `blockFill` because they're the two halves of one margin:
 * anything that wants to sit in the same block as the name needs both. See
 * <Title /> in the About scene, which reproduces the block as geometry.
 */
export const BLOCK_TOP = 0.05;

/**
 * Share of the viewport width the widest line fills. Pulled in a little below
 * md, where the name stacks and the shorter lines would otherwise run edge to
 * edge with no air around them.
 *
 * Exported as a function of the breakpoint because <HeadlineOverlay /> lines
 * its left edge up with the block, and the band height here is derived from the
 * same number — both have to move together with the svg.
 */
export const blockFill = (upMd: boolean) => (upMd ? 0.95 : 0.9);

/**
 * Widest any section title gets, in CSS px. Past it the titles stop following
 * the viewport and sit centred at this width — the hero name here, <Title />
 * in the About scene and <WorksTitle /> on the tunnel wall all read it, so the
 * three still match on a wide screen.
 */
export const TITLE_MAX = 1920;

/** a title's width in CSS px on a viewport `viewportW` wide */
export const titleWidth = (viewportW: number, upMd: boolean) =>
  Math.min(viewportW * blockFill(upMd), TITLE_MAX);

/**
 * The same inset as custom properties, one per tier, for the overlays that line
 * up with the block but don't need to *know* the breakpoint — see
 * <HeadlineOverlay /> and <CtaOverlay />. Both values are constants, so they
 * render identically on the server and the client and the tier is picked by a
 * media query rather than by JS.
 */
export const blockInset = {
  "--block-inset": `${(1 - blockFill(false)) * 50}vw`,
  "--block-inset-md": `${(1 - blockFill(true)) * 50}vw`,
} as CSSProperties;

/** space between stacked lines, in cap heights */
const LINE_GAP = 0.2;

/**
 * Stroked echoes trailing under the name. `gap` is the baseline offset from
 * the last line and `reveal` the share of the caps still shown, measured up
 * from the echo's own baseline. Both in cap heights, so they hold at any size.
 *
 * Dropped below `md`, where the name stacks onto two lines and the echoes would
 * push the headline off the fold. They're left out of the *measurement* there,
 * not just the markup: `depth` is the viewBox height and so the band's height,
 * so measuring echoes that never render would leave two cap heights of dead
 * space under the type for the headline to hang off.
 *
 * Keep `reveal` off exact halves: at 0.5 the cut lands on the crossbars of
 * A/E/R and the echo reads as a row of hairlines.
 *
 * A block can carry fewer: {@link measure} takes the first `echoes` of these,
 * so a shorter block still fades out the same way, just a step sooner. Or its
 * own list entirely: the contact's title has one of its own.
 */
export const ECHOES: readonly Echo[] = [
  { gap: 0.92, reveal: 0.75 },
  { gap: 1.54, reveal: 0.44 },
  { gap: 1.94, reveal: 0.22 },
];

/** echo outline width, in cap heights */
export const ECHO_STROKE = 0.028;

/**
 * World point the block is pinned to, on the rest camera's view axis. Deep
 * enough that the name drifts up slowly, letting the hero scroll past behind
 * it — see {@link anchorDrift} for what depth buys.
 */
const ANCHOR = new THREE.Vector3(0, 1050, -1330);

/** how far the cut-out's outer contour reaches past the band, in px */
const BLEED = 200;

/** door quad corners as (right, up) signs — counter-clockwise on screen */
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

/**
 * The projected corners, x/y interleaved, plus the last set actually written.
 * Whole pixels: a sub-pixel mask edge isn't visible, and rounding stops a
 * slow pointer move from rewriting the path — and so repainting the type — on
 * every single frame. Reused buffers, so the frame loop never allocates.
 *
 * Cut to the band plus its bleed before it is written (clipPolygonToRect: a
 * door filling the screen would otherwise size the mask to its whole quad), so
 * up to eight corners where four went in.
 */
const quad = new Int32Array(16);
const written = new Int32Array(16);
const quadRaw = new Float64Array(16);
const quadTmp = new Float64Array(16);

// lives with the door's resting geometry now, which the page's intro reads
// too; re-exported for anything that still asks for it here
export { restCamera };

const liveScratch = new THREE.Vector3();
const restScratch = new THREE.Vector3();

/**
 * How far `anchor` has drifted from its resting place this frame, in CSS px —
 * negative once the camera has descended and the hero is leaving upwards.
 *
 * This is the whole of the hero overlays' motion: they're `fixed`, so nothing
 * else moves them. Each one offsets its own resting position by this and so
 * travels exactly as its anchor does.
 *
 * Which anchor is the pace knob, and depth is what sets it: the camera both
 * descends and pitches over the hero, so a point far down the view axis picks
 * up almost nothing but the rotation and crawls, while a near one gets the
 * translation too and leaves fast. Only the *delta* from the resting projection
 * is used, so moving an anchor changes how fast its overlay leaves, never where
 * it starts.
 *
 * Projected in the base frame, so the pointer parallax is stripped out.
 */
export function anchorDrift(
  anchor: THREE.Vector3,
  camera: THREE.Camera,
  height: number,
) {
  liveScratch.copy(anchor);
  toBaseFrame(liveScratch);
  liveScratch.project(camera);

  restScratch.copy(anchor).project(restCamera());

  return (restScratch.y - liveScratch.y) * 0.5 * height;
}

export type BandRect = { y: number; height: number };

/**
 * Where the name block sits this frame, in whole CSS px: `y` its top edge from
 * the top of the viewport, `height` the laid-out height of the block. Written
 * into `out` so the frame loop never allocates; null until the glyphs have been
 * measured, which is also when the overlay has nothing to show.
 *
 * <HeadlineOverlay /> hangs off the bottom of the block and calls this too.
 * Deriving both from the same numbers — rather than having this driver publish
 * a rect for the other to read — is what stops them drifting a frame apart when
 * the two useFrame callbacks happen to run in the other order.
 */
export function nameBand(
  out: BandRect,
  camera: THREE.Camera,
  width: number,
  height: number,
): BandRect | null {
  const layout = overlay.layout;
  if (!layout) return null;

  // whole pixels: a fractional translate would resample the type every frame,
  // which reads as shimmer on the stroked echoes
  out.y = Math.round(height * BLOCK_TOP + anchorDrift(ANCHOR, camera, height));
  // the svg's intrinsic ratio, so this matches its laid-out height exactly
  out.height = Math.round(
    (Math.min(width * overlay.fill, TITLE_MAX) * layout.depth) / layout.inkW,
  );

  return out;
}

/**
 * The block measured for `lines` in the face it is set in: what the svg's
 * viewBox is fitted to. Exported for the Works section, which names each work
 * in the middle of its tunnel in this same block — see
 * ../../Works/scene/WorksPosters.
 */
export function measure(
  lines: string[],
  echoes: number | readonly Echo[],
): Layout | null {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return null;

  ctx.font = `800 ${NOMINAL}px "Monument Extended"`;

  const measured = lines.map((line) => {
    const m = ctx.measureText(line);
    // canvas reports ink bounds around the origin: `left` grows leftwards,
    // `right` rightwards, so the ink spans [-left, +right]
    const left = m.actualBoundingBoxLeft ?? 0;
    const right = m.actualBoundingBoxRight ?? m.width;
    const ascent = m.actualBoundingBoxAscent ?? NOMINAL * 0.72;

    return { inkW: left + right, x0: -(right - left) / 2, ascent };
  });

  if (!measured.every((m) => m.inkW > 0 && m.ascent > 0)) return null;

  const cap = Math.max(...measured.map((m) => m.ascent));
  const step = cap * (1 + LINE_GAP);
  const baselines = measured.map((_, i) => cap + i * step);
  const last = baselines[baselines.length - 1];
  const list = typeof echoes === "number" ? ECHOES.slice(0, echoes) : echoes;
  const trail = list.map((e) => ({
    reveal: e.reveal,
    baseline: last + e.gap * cap,
    stroke: e.stroke ?? ECHO_STROKE,
    opacity: e.opacity ?? 1,
  }));

  return {
    cap,
    inkW: Math.max(...measured.map((m) => m.inkW)),
    // the bottommost drawn baseline: the lowest echo (wherever it sits in the
    // list), or the type itself where there are none
    depth: Math.max(last, ...trail.map((e) => e.baseline)),
    baselines,
    origins: measured.map((m) => m.x0),
    widths: measured.map((m) => m.inkW),
    echoes: trail,
  };
}

/** the face the block is set in, at the size it is measured at */
const FACE = `800 ${NOMINAL}px "Monument Extended"`;

/**
 * {@link measure}, run in the browser once the display face is in, and again
 * whenever the lines change. Null until then: measuring against the fallback
 * font would size the block wrong.
 */
export function useBlockLayout(
  lines: string[],
  echoes: number | readonly Echo[],
) {
  const [layout, setLayout] = useState<Layout | null>(null);
  const key = lines.join("\n");
  // by value, so a list written inline (or edited under hot reload) re-measures
  // when it changes and only then
  const echoKey = JSON.stringify(echoes);

  useEffect(() => {
    const set = key ? key.split("\n") : [];
    if (!set.length) return;

    let alive = true;
    const apply = () => {
      if (alive) setLayout(measure(set, JSON.parse(echoKey)));
    };
    const glyphs = set.join(" ");

    if (!document.fonts || document.fonts.check(FACE, glyphs)) {
      queueMicrotask(apply);
    } else {
      document.fonts.load(FACE, glyphs).then(apply, apply);
    }

    return () => {
      alive = false;
    };
  }, [key, echoKey]);

  return layout;
}

/**
 * A measured block as an SVG: the solid caps, a line per entry in `lines`, and
 * the stroked echoes trailing under the last. Its viewBox is the block, caps
 * to the faintest echo, so the browser scales it to whatever width it is
 * given and its height follows. The hero name is this, in white; the contact's
 * "GET IN TOUCH" is this, in black.
 */
export function TitleBlockSvg({
  layout,
  lines,
  color = "#fff",
  align = "center",
  masked = false,
  className,
  style,
}: {
  layout: Layout;
  lines: string[];
  color?: string;
  /**
   * how the lines sit against each other: centred on the widest (the hero's
   * stacked name), or flush with its left edge (the contact's stacked title)
   */
  align?: "center" | "left";
  /**
   * Ready for an entrance (the contact's, in Contact/scene/arrival, and the
   * hero's, in app/loading/reveal): each solid
   * line in a clip of its own that ends just under its baseline, tagged
   * `data-title-line` with `data-rise`, how far below it to start for none of
   * it to show; each echo tagged `data-echo` with `data-drop`, how far it
   * sits under the last line, so it can start behind it. User units. An
   * echo's clip moves with it, being its own group's.
   */
  masked?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  // React's generated ids carry delimiters that aren't valid in `url(#…)`
  const clip = `title-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  // a centred line's ink starts half its width left of 0; flush left, at half
  // the block's
  const x = (i: number) =>
    layout.origins[i] +
    (align === "left" ? (layout.widths[i] - layout.inkW) / 2 : 0);
  const last = layout.origins.length - 1;

  return (
    <svg
      aria-hidden
      viewBox={`${-layout.inkW / 2} 0 ${layout.inkW} ${layout.depth}`}
      className={className}
      style={style}
    >
      <defs>
        {/* a line's clip: everything over its baseline, and the caps' round
            overshoot under it. A stacked line's starts where the one above it
            ends: selected, its highlight would cover that line's feet. */}
        {masked &&
          layout.baselines.map((baseline, i) => (
            <clipPath
              key={`line-${i}`}
              id={`${clip}-line-${i}`}
              clipPathUnits="userSpaceOnUse"
            >
              <rect
                x={-layout.inkW}
                width={layout.inkW * 2}
                y={baseline - layout.cap * (i ? 0.92 + LINE_GAP : 1.6)}
                height={layout.cap * (i ? 1 + LINE_GAP : 1.68)}
              />
            </clipPath>
          ))}
        {layout.echoes.map((echo, i) => (
          <clipPath
            key={i}
            id={`${clip}-echo-${i}`}
            clipPathUnits="userSpaceOnUse"
          >
            {/* keeps only the bottom `reveal` slice of the echo's caps */}
            <rect
              x={-layout.inkW}
              width={layout.inkW * 2}
              y={echo.baseline - layout.cap * echo.reveal}
              height={layout.cap * (echo.reveal + echo.stroke + 0.1)}
            />
          </clipPath>
        ))}
      </defs>

      <g
        fontFamily='"Monument Extended", sans-serif'
        fontWeight={800}
        fontSize={NOMINAL}
      >
        {layout.baselines.map((baseline, i) =>
          masked ? (
            <g key={i} clipPath={`url(#${clip}-line-${i})`}>
              <text
                x={x(i)}
                y={baseline}
                fill={color}
                data-title-line=""
                data-rise={layout.cap * 1.15}
              >
                {lines[i]}
              </text>
            </g>
          ) : (
            <text key={i} x={x(i)} y={baseline} fill={color}>
              {lines[i]}
            </text>
          ),
        )}

        {/* empty where the layout carries no echoes */}
        {layout.echoes.map((echo, i) => (
          <g
            key={i}
            clipPath={`url(#${clip}-echo-${i})`}
            data-echo={masked ? "" : undefined}
            data-drop={
              masked ? echo.baseline - layout.baselines[last] : undefined
            }
          >
            <text
              x={x(last)}
              y={echo.baseline}
              fill="none"
              stroke={color}
              strokeWidth={layout.cap * echo.stroke}
              strokeOpacity={echo.opacity}
            >
              {lines[lines.length - 1]}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

/**
 * Lives in the Hero section, above the canvas. Nothing inside the SVG changes
 * after the glyphs are measured — <NameDriver /> only ever touches the band's
 * transform and clip.
 */
export default function NameOverlay({
  firstName = "",
  lastName = "",
}: {
  firstName: KeyTextField;
  lastName: KeyTextField;
}) {
  const { up } = useBreakpoints(BREAKPOINTS);

  const [layout, setLayout] = useState<Layout | null>(null);

  // one line on desktop, stacked first/last once the viewport gets too narrow
  // for the full name to stay legible at full width
  const lines = useMemo(() => {
    const both = [firstName ?? "", lastName ?? ""]
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return up.md ? [both.join(" ")].filter(Boolean) : both;
  }, [firstName, lastName, up.md]);

  // the block is measured per breakpoint, so the key has to separate the two
  // arrangements — joined with a space they'd both read "MURILO GASPARETTO" and
  // crossing md would keep the stale one-line layout
  const lineKey = lines.join("\n");
  const glyphs = lines.join(" ");
  const fill = blockFill(up.md);

  useEffect(() => {
    if (!lineKey) return;

    let alive = true;
    // published together, since the driver derives the band height from both
    const apply = () => {
      if (!alive) return;
      const next = measure(lines, up.md ? ECHOES.length : 0);
      overlay.layout = next;
      overlay.fill = fill;
      setLayout(next);
      if (next && next.inkW !== heroInk.w) {
        heroInk.w = next.inkW;
        heroInk.listeners.forEach((fn) => fn());
      }
    };
    const face = `800 ${NOMINAL}px "Monument Extended"`;

    // measuring against the fallback font would size the block wrong, so wait
    // for the real face when it isn't ready yet
    if (!document.fonts || document.fonts.check(face, glyphs)) apply();
    else document.fonts.load(face, glyphs).then(apply, apply);

    return () => {
      alive = false;
      overlay.layout = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineKey, up.md]);

  if (!lines.length) return null;

  // the glyphs in the name, and in its longest word: what CSS sizes it by where
  // there is no canvas to place it, nor script to measure it (`data-canvas` in
  // globals.css)
  const glyphCounts = {
    "--name-line": glyphs.length,
    "--name-word": Math.max(...glyphs.split(" ").map((word) => word.length)),
  } as CSSProperties;

  return (
    <div
      ref={(el) => {
        overlay.band = el;
      }}
      data-measured={layout ? "" : undefined}
      // <Diagnostics />'s key 3 hides every band by this attribute — see the
      // toggle table there. Nothing but the harness reads it.
      data-overlay-band=""
      // for the page's intro, which brings the name in: see app/loading/reveal
      data-reveal="name"
      style={{
        ...glyphCounts,
        position: "fixed",
        top: 0,
        left: 0,
        width: "100%",
        zIndex: 1,
        pointerEvents: "none",
        contain: "layout style",
        // the band is moved every frame and never re-laid-out, so keep it on
        // its own compositor layer
        willChange: "transform",
        // the driver reveals it once it has placed it, so it can't flash at
        // the top of the viewport first
        visibility: "hidden",
      }}
    >
      <h1
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          overflow: "hidden",
          clipPath: "inset(50%)",
          whiteSpace: "nowrap",
        }}
      >
        {lines.join(" ")}
      </h1>

      {/* the viewBox is the measured block, so the browser does the scaling:
          full-bleed type at any viewport, and the band's height follows the
          intrinsic ratio without a single measurement */}
      {layout && (
        <div
          ref={(el) => {
            overlay.ink = el;
          }}
        >
          {/* no echoes below md: the layout carries none there */}
          <TitleBlockSvg
            masked
            layout={layout}
            lines={lines}
            style={{
              display: "block",
              width: `${fill * 100}%`,
              maxWidth: TITLE_MAX,
              height: "auto",
              margin: "0 auto",
              overflow: "visible",
            }}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Lives in the scene. Renders nothing — it just drives <NameOverlay /> from
 * the camera, once per frame, skipping writes that wouldn't change anything so
 * an idle desktop settles to zero DOM work.
 */
export function NameDriver({
  doorProjectionRef,
}: {
  doorProjectionRef: RefObject<DoorProjection>;
}) {
  const { camera, size } = useThree();

  const rect = useMemo<BandRect>(() => ({ y: 0, height: 0 }), []);
  const scratch = useMemo(() => new THREE.Vector3(), []);
  const lastY = useRef(NaN);
  const lastBandH = useRef(NaN);
  const lastCut = useRef<boolean | null>(null);
  const lastCount = useRef(0);
  const lastHidden = useRef<boolean | null>(null);
  const heroOnScreen = useSectionOnScreenRef("scene-hero");
  const backdropClip = useMemo(() => createBackdropClip(), []);

  useFrame(() => {
    const band = overlay.band;
    if (!band || !nameBand(rect, camera, size.width, size.height)) return;

    const { y, height: bandH } = rect;

    // gone with the hero's own group — see <HeadlineDriver />, for which this
    // is the half that matters
    const hidden = !heroOnScreen.current || y + bandH < 0;
    if (hidden !== lastHidden.current) {
      band.style.visibility = hidden ? "hidden" : "visible";
      lastHidden.current = hidden;
    }
    if (hidden) return;

    // compositor-only — the raster is reused, never redrawn. Compared as a
    // number so an unchanged frame doesn't even build the string.
    if (y !== lastY.current) {
      band.style.transform = `translate3d(0,${y}px,0)`;
      lastY.current = y;
    }

    // the About backdrop, once it has risen into the block. The ink box spans
    // the band's full width from its top, which is the shape the clip expects.
    if (overlay.ink) {
      clipToBackdrop(
        backdropClip,
        overlay.ink,
        camera,
        size.width,
        size.height,
        y,
        bandH,
      );
    }

    // --- door cut-out, in the band's own box.
    //
    // The only thing here that can dirty the type, so it stays "none" unless
    // the door is genuinely over it — which at rest it isn't, the door's top
    // edge sitting well below the block.
    const door = doorProjectionRef.current;
    let cut = false;
    let count = 0;

    if (door && door.strength > 0.001) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < 4; i++) {
        const [u, v] = CORNERS[i];

        scratch
          .copy(door.position)
          .addScaledVector(door.right, u * door.halfSize.x)
          .addScaledVector(door.up, v * door.halfSize.y)
          .project(camera);

        const px = Math.round((scratch.x * 0.5 + 0.5) * size.width);
        const py = Math.round((1 - (scratch.y * 0.5 + 0.5)) * size.height) - y;

        quadRaw[i * 2] = px;
        quadRaw[i * 2 + 1] = py;

        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }

      cut = maxX > 0 && minX < size.width && maxY > 0 && minY < bandH;

      if (cut) {
        count = clipPolygonToRect(
          quadRaw,
          quadTmp,
          8,
          -BLEED,
          -BLEED,
          size.width + BLEED,
          bandH + BLEED,
        );
        for (let i = 0; i < count; i++) quad[i] = Math.round(quadRaw[i]);
        if (count < 6) cut = false;
      }
    }
    if (!cut) count = 0;

    // integer compare before anything else: writing `clip-path` repaints the
    // type, so it has to be earned
    let moved =
      cut !== lastCut.current ||
      bandH !== lastBandH.current ||
      count !== lastCount.current;

    if (cut && !moved) {
      for (let i = 0; i < count; i++) {
        if (quad[i] !== written[i]) {
          moved = true;
          break;
        }
      }
    }

    if (!moved) return;

    if (!cut) {
      band.style.clipPath = "none";
    } else {
      // outer contour clockwise, the quad counter-clockwise against it, so
      // it punches through under either fill rule — which spares `path()`
      // an `evenodd` argument, the part with the thinnest support
      let d = `M${-BLEED} ${-BLEED}H${size.width + BLEED}V${
        bandH + BLEED
      }H${-BLEED}Z`;

      for (let i = 0; i < count; i += 2) {
        d += `${i ? "L" : "M"}${quad[i]} ${quad[i + 1]}`;
      }

      band.style.clipPath = `path("${d}Z")`;
      written.set(quad);
    }

    lastCut.current = cut;
    lastBandH.current = bandH;
    lastCount.current = count;
  });

  return null;
}
