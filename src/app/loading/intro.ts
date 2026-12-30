"use client";

/**
 * The page's intro: the hero's door is the loader.
 *
 * 1. **First paint.** Server HTML only (<IntroShell />): the door's outline
 *    where the real door will stand, LOADING and a count. Everything else on
 *    the page is hidden, and the scroll is held. The inline head script
 *    (./headScript) picks the mode before anything is painted.
 * 2. **Handover.** The canvas draws its own door outline under the HTML one,
 *    which then fades (<IntroController />, `markDoorDrawn`).
 * 3. **Loading.** The fluid rises in the door with real progress
 *    (./loadProgress).
 * 4. **Reveal.** At 100% the rest of the hero comes in, and the page is let go.
 *
 * A page that opens partway down the Works tunnel (a work's own address, or a
 * reload down there) has no door to show. It gets LOADING and the count alone,
 * on black, until the tunnel is ready behind it, and fades into that.
 *
 * A module store, like ./loadProgress: the frame loops read it directly, and
 * the few React consumers (the gates below) re-render only when the phase
 * changes, never per frame.
 */

/**
 * - `hero`: the page opens at its top, on the door;
 * - `tunnel`: it opens down the Works tunnel, on the count alone;
 * - `skip`: no intro at all. The page opened somewhere there is something to
 *   read at once (a hash, a scroll restored to the About section), the head
 *   script gave up on it, or never ran (no JS, or the server render).
 */
export type IntroMode = "hero" | "tunnel" | "skip";

/** `load` until 100%, `reveal` while the rest comes in, then `done` */
export type IntroPhase = "load" | "reveal" | "done";

/** What the inline head script leaves on `window` for the app to take over. */
export type HeadIntro = {
  /** set by the app once it runs, so the head script's failsafe stands down */
  claimed: boolean;
  /** the count it has shown so far, 0..1 */
  shown: number;
  /** the scroll the browser is putting the page back to, or 0 */
  y: number;
  /** what was on the screen there: the contact has more to wait for */
  at: "" | "tunnel" | "contact";
  /** its own frame loop, which the app stops once it takes over */
  stop?: () => void;
};

declare global {
  interface Window {
    __intro?: HeadIntro;
  }
}

function readMode(): IntroMode {
  if (typeof document === "undefined") return "skip";
  const mode = document.documentElement.dataset.intro;
  return mode === "hero" || mode === "tunnel" ? mode : "skip";
}

const mode = readMode();
/** the hero is on the screen while it loads, and there is a door to fill */
const door = mode === "hero";
const head = typeof window === "undefined" ? undefined : window.__intro;

export const intro = {
  mode,
  phase: (mode === "skip" ? "done" : "load") as IntroPhase,

  /** where a page that opens down the tunnel does: see {@link HeadIntro} */
  y: head?.y ?? 0,
  at: head?.at ?? "",

  /** false once the browser has turned out not to have WebGL */
  canvas: true,

  /** the canvas has drawn the door's outline: see <Door /> */
  doorDrawn: !door,

  /**
   * How much of the pointer sway <ParallaxRig /> may use. Held at 0 while
   * loading: the count sits either side of the door's foot, and the HTML
   * outline over the canvas one, and neither moves with the camera.
   */
  sway: door ? 0 : 1,

  /**
   * Whether the door, its outline and its fluid, is drawn over the steps.
   * Below md the top step covers the door's last ~1vh, so the canvas outline
   * would stop short of the HTML one over it (which is the whole door), and
   * the fluid would rise from the step's edge with a strip of step under it.
   * Over the steps while loading, back behind them as the reveal draws them in.
   */
  doorOver: door,

  /**
   * How far the top step has come up over the door's foot on the way there,
   * 0..1: that ~1vh of bright fluid would otherwise go dark in one frame.
   * <Door /> cuts itself off along it.
   */
  stepUp: 0,

  /**
   * How much of the door's light reaches the steps and the ground, 0..1: how
   * full the door is, once there is a ground to light. <Door /> multiplies its
   * reflection's strength by it.
   */
  light: door ? 0 : 1,

  /**
   * The ripple that crosses the door at 100%: how far out it is, in door
   * heights, and how hard. <Door /> hands it to the shader, unless its form is
   * sending one of its own.
   */
  ripple: { at: 0, gain: 0 },

  /** The ring's scale as it springs up, on top of <Scene />'s own. */
  ringScale: 1,
};

/* ---- what the scene reads ------------------------------------------------ */

/**
 * Uniform objects the hero's materials share. In all of them 0 is no effect:
 * a material that runs the same shader without being given them (<ThirdEye />
 * and the Works pool run the door's) reads GL's own default, which is 0.
 */
export const introUniforms = {
  /** how empty the door is; see `displayShader` */
  uDrain: { value: door ? 1 : 0 },
  /** how much the fluid's surface moves while it fills. 0 for reduced motion */
  uSlosh: { value: 0 },
  /** how dark the ground's, the steps' and the mountains' grids are */
  uUnlit: { value: door ? 1 : 0 },
  /** the wave that lights them, while `uUnlit` is up: see `introWaveChunk` */
  uWaveR: { value: 0 },
  uWaveHot: { value: 0 },
};

/**
 * A 0..1 the reveal drives and one part of the scene follows: 0 is not there
 * yet, 1 is at rest. Whoever owns the part says what that means for it, in a
 * function that runs when the value changes and at no other time, so a part at
 * rest costs nothing per frame.
 */
function createPart(value: number) {
  const followers = new Set<(k: number) => void>();
  return {
    get value() {
      return value;
    },
    set(k: number) {
      if (k === value) return;
      value = k;
      followers.forEach((fn) => fn(k));
    },
    /** Applies the value now and on every change. Returns the way out. */
    follow(fn: (k: number) => void) {
      fn(value);
      followers.add(fn);
      return () => {
        followers.delete(fn);
      };
    },
  };
}

export const introParts = {
  /** the stars and the solids */
  sky: createPart(door ? 0 : 1),
  /** the steps' outlines */
  steps: createPart(door ? 0 : 1),
  /** the white rim round the figure, a silhouette without it */
  rim: createPart(door ? 0 : 1),
  /** the "available for new projects" ring */
  ring: createPart(door ? 0 : 1),
};

/** Everything above as it is at rest, exactly. */
export function restIntro() {
  introUniforms.uDrain.value = 0;
  introUniforms.uSlosh.value = 0;
  introUniforms.uUnlit.value = 0;
  introUniforms.uWaveR.value = 0;
  introUniforms.uWaveHot.value = 0;
  for (const part of Object.values(introParts)) part.set(1);
  intro.light = 1;
  intro.ripple.at = intro.ripple.gain = 0;
  intro.ringScale = 1;
  putDoorBehind();
  markCue();
}

/**
 * What the reveal reaches into, each registered by its owner once it exists.
 * Written in effects, never per frame.
 */
export const introScene: {
  /** puts <Door /> over the steps, or back behind them */
  placeDoor: ((over: boolean) => void) | null;
} = {
  placeDoor: null,
};

/** The door goes back behind the steps: see `intro.doorOver`. */
export function putDoorBehind() {
  if (!intro.doorOver) return;
  intro.doorOver = false;
  introScene.placeDoor?.(false);
}

/* ---- the phase, for the few that need to know when it changes ----------- */

const listeners = new Set<() => void>();

export function subscribeIntro(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setIntroPhase(phase: IntroPhase) {
  if (phase === intro.phase) return;
  intro.phase = phase;
  if (phase !== "load") loaded();
  listeners.forEach((fn) => fn());
}

/* ---- the handover ------------------------------------------------------- */

const drawnListeners = new Set<() => void>();

/** The canvas has drawn the door's outline. <Door /> calls it, once. */
export function markDoorDrawn() {
  if (intro.doorDrawn) return;
  intro.doorDrawn = true;
  drawnListeners.forEach((fn) => fn());
  drawnListeners.clear();
}

export function onDoorDrawn(fn: () => void) {
  if (intro.doorDrawn) {
    fn();
    return () => {};
  }
  drawnListeners.add(fn);
  return () => {
    drawnListeners.delete(fn);
  };
}

/* ---- the scroll cue ------------------------------------------------------ */

let cued = mode === "skip";
const cueListeners = new Set<() => void>();

/** The reveal has got to the scroll cue. */
export function markCue() {
  if (cued) return;
  cued = true;
  cueListeners.forEach((fn) => fn());
  cueListeners.clear();
}

export function onCue(fn: () => void) {
  if (cued) {
    fn();
    return () => {};
  }
  cueListeners.add(fn);
  return () => {
    cueListeners.delete(fn);
  };
}

/* ---- after the load ------------------------------------------------------ */

/**
 * What the page doesn't open on (the work posters, About's head, the contact's
 * figure; the hero's own, for a page that opens down the tunnel) waits its
 * turn, so nothing competes for the connection with what the visitor is
 * looking at. In two steps:
 *
 * - its files are asked for as the reveal starts ({@link afterLoad});
 * - it is mounted once the reveal is over (<AfterIntro />), since building it
 *   would hold up the reveal's frames.
 *
 * With no intro the visitor may be headed straight for one of them, so none of
 * it waits.
 */
let loaded = () => {};
const loadOver = new Promise<void>((resolve) => {
  loaded = resolve;
});
if (intro.phase !== "load") loaded();

/** Resolves once what the page opens on is in, as its reveal starts. */
export function afterLoad(): Promise<void> {
  return loadOver;
}

/* ---- no canvas ----------------------------------------------------------- */

const noCanvasListeners = new Set<() => void>();

/**
 * The browser has no WebGL to give. The hero's copy is laid out by CSS from
 * here on (see `data-canvas` in globals.css), as nothing else will place it.
 */
export function canvasFailed() {
  if (!intro.canvas) return;
  intro.canvas = false;
  document.documentElement.removeAttribute("data-canvas");
  noCanvasListeners.forEach((fn) => fn());
  noCanvasListeners.clear();
}

/** There is a canvas after all, for a page the head script had given up on. */
export function canvasMade() {
  document.documentElement.setAttribute("data-canvas", "");
}

/** Runs `fn` once if there turns out to be no canvas. Returns the way out. */
export function onNoCanvas(fn: () => void) {
  if (!intro.canvas) {
    fn();
    return () => {};
  }
  noCanvasListeners.add(fn);
  return () => {
    noCanvasListeners.delete(fn);
  };
}
