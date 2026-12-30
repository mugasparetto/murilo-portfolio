"use client";

import gsap from "gsap";

import { useDoorForm } from "@/slices/Hero/scene/doorStretch";
import { WAVE } from "@/slices/Hero/scene-core/introWave";

import {
  intro,
  introParts,
  introUniforms,
  markCue,
  putDoorBehind,
} from "./intro";

/**
 * How the hero comes in at 100%, in one timeline. Everything it moves is either
 * a value the scene already reads (./intro) or a DOM element of the hero's, and
 * all of it ends exactly where the page has it at rest.
 *
 * The page is let go as it starts, so none of this is waited for: a visitor
 * who scrolls away mid-way just leaves it playing.
 */

/**
 * How fast the whole of it plays, 1 being the seconds written below. Under 1 is
 * slower, every part of it alike.
 */
const PACE = 0.75;

/** when each part starts, in seconds from 100% (at a {@link PACE} of 1) */
const CUES = {
  ripple: 0,
  /** leaves the foot as the ripple reaches it */
  wave: 0.12,
  sky: 0.5,
  name: 0.55,
  echoes: 0.8,
  headline: 0.95,
  /** the nav and the scroll rail, which fade by CSS (`data-intro-ui`) */
  ui: 1.05,
  ring: 1.1,
  /** the scroll cue, which fades itself */
  cue: 1.2,
};

const RIPPLE_S = 0.7;
/** how far the ripple goes, in door heights: past the door's corners */
const RIPPLE_REACH = 0.85;
const RIPPLE_GAIN = 0.28;

/**
 * The wave's run, and its pace: distance is time to the power of `ease`. A
 * little over 1, since the ground comes towards the camera: at an even pace
 * the front would seem to start in a hurry far off and then hang about.
 */
const WAVE_S = 1.5;
const WAVE_EASE = 1.35;

const EASE = "power3.out";

/** the reveal with nothing moving in it, in seconds */
const STILL = 0.4;

const ramp = (x: number, a: number, b: number) =>
  gsap.parseEase("sine.inOut")(gsap.utils.clamp(0, 1, (x - a) / (b - a)));

/** The hero's own DOM, by the `data-reveal` its overlays carry. */
function overlays() {
  const pick = (name: string) =>
    document.querySelector<HTMLElement>(`[data-reveal='${name}']`);
  const name = pick("name");
  const headline = pick("headline");
  return {
    name,
    glass: pick("glass"),
    lines: Array.from(
      name?.querySelectorAll<SVGElement>("[data-title-line]") ?? [],
    ),
    echoes: Array.from(name?.querySelectorAll<SVGElement>("[data-echo]") ?? []),
    copy: Array.from(headline?.children ?? []) as HTMLElement[],
  };
}

/** Lets the nav and the rail in: see `data-intro-ui` in globals.css. */
function showUi() {
  document.documentElement.setAttribute("data-intro-ui", "");
}

/**
 * The headline's patch of glass fades on the element itself, or its blur would
 * lose sight of the canvas; and it has a transition of its own for the door's
 * form, which would trail every value written here.
 */
function fadeGlass(
  tl: gsap.core.Timeline,
  glass: HTMLElement | null,
  at: number,
  duration: number,
) {
  if (!glass) return;
  tl.fromTo(
    glass,
    // not quite 0, so the blur has been drawn once before it is seen
    { opacity: 0.004, transition: "none" },
    {
      opacity: 1,
      duration,
      ease: "power1.out",
      clearProps: "opacity,transition",
    },
    at,
  );
}

/**
 * Where 100% would have left the door, for a page that is let go without having
 * got there: full, and lighting the ground.
 */
function fillDoor(tl: gsap.core.Timeline, duration: number) {
  if (introUniforms.uDrain.value > 0) {
    tl.to(
      introUniforms.uDrain,
      { value: 0, duration, ease: "power1.inOut" },
      0,
    );
  }
  if (intro.light < 1) {
    tl.to(intro, { light: 1, duration, ease: "power1.inOut" }, 0);
  }
}

/** The door ripples, the wave draws the ground, the name rises. */
function moving() {
  const tl = gsap.timeline({ paused: true });
  const dom = overlays();

  fillDoor(tl, 0.35);

  const ripple = { k: 0 };
  tl.to(
    ripple,
    {
      k: 1,
      duration: RIPPLE_S,
      ease: "power1.out",
      onUpdate: () => {
        intro.ripple.at = RIPPLE_REACH * ripple.k;
        intro.ripple.gain = RIPPLE_GAIN * (1 - ripple.k);
      },
    },
    CUES.ripple,
  );

  const wave = { k: 0 };
  tl.to(
    wave,
    {
      k: 1,
      duration: WAVE_S,
      ease: "none",
      onUpdate: () => {
        const { k } = wave;
        const r = WAVE.reach * k ** WAVE_EASE;
        introUniforms.uWaveR.value = r;
        introUniforms.uWaveHot.value =
          WAVE.gain * ramp(k, 0, 0.06) * (1 - ramp(k, 0.6, 1));
        // by the end, whatever the front never got to
        introUniforms.uUnlit.value = 1 - ramp(k, 0.85, 1);

        introParts.steps.set(ramp(r, ...WAVE.steps));
        introParts.rim.set(ramp(r, ...WAVE.figure));
        intro.stepUp = ramp(r, ...WAVE.foot);
        if (intro.stepUp >= 1) putDoorBehind();
      },
    },
    CUES.wave,
  );

  const sky = { k: 0 };
  tl.to(
    sky,
    {
      k: 1,
      duration: 0.9,
      ease: "sine.inOut",
      onUpdate: () => introParts.sky.set(sky.k),
    },
    CUES.sky,
  );

  // the contact title's entrance: see `title` in Contact/scene/arrival
  if (dom.lines.length) {
    tl.fromTo(
      dom.lines,
      { y: (_: number, el: SVGElement) => Number(el.dataset.rise) },
      {
        y: 0,
        duration: 0.85,
        ease: EASE,
        stagger: 0.08,
        clearProps: "transform",
      },
      CUES.name,
    );
  }
  if (dom.echoes.length) {
    tl.fromTo(
      dom.echoes,
      {
        y: (_: number, el: SVGElement) => -Number(el.dataset.drop),
        opacity: 0,
      },
      {
        y: 0,
        opacity: 1,
        duration: 0.9,
        ease: EASE,
        stagger: 0.09,
        clearProps: "transform,opacity",
      },
      CUES.echoes,
    );
  }

  fadeGlass(tl, dom.glass, CUES.headline, 0.6);
  // Kept painted rather than hidden until its turn: hidden, it would be drawn
  // from nothing again, which the loading has just got out of the way. `inert`
  // is what keeps the buttons out of reach while they can't be seen.
  dom.copy.forEach((el, i) => {
    el.inert = true;
    tl.fromTo(
      el,
      { opacity: 0, y: 16 },
      {
        opacity: 1,
        y: 0,
        duration: 0.7,
        ease: EASE,
        clearProps: "transform,opacity",
        onStart: () => {
          el.inert = false;
        },
      },
      CUES.headline + i * 0.07,
    );
  });

  tl.call(showUi, undefined, CUES.ui);

  intro.ringScale = 0;
  tl.call(() => introParts.ring.set(1), undefined, CUES.ring);
  tl.to(
    intro,
    { ringScale: 1, duration: 0.8, ease: "back.out(1.5)" },
    CUES.ring,
  );

  tl.call(markCue, undefined, CUES.cue);

  return tl;
}

/**
 * Everything fades in around the door, and nothing moves: what a visitor who
 * asked for reduced motion gets.
 */
function still() {
  const tl = gsap.timeline({ paused: true });
  const dom = overlays();

  putDoorBehind();
  fillDoor(tl, STILL);

  const at = { k: 0 };
  tl.to(
    at,
    {
      k: 1,
      duration: STILL,
      ease: "power1.inOut",
      onUpdate: () => {
        introUniforms.uUnlit.value = 1 - at.k;
        for (const part of Object.values(introParts)) part.set(at.k);
      },
    },
    0,
  );

  fadeGlass(tl, dom.glass, 0, STILL);
  const copy = [dom.name, ...dom.copy].filter((el) => el !== null);
  if (copy.length) {
    tl.fromTo(
      copy,
      { opacity: 0 },
      {
        opacity: 1,
        duration: STILL,
        ease: "power1.inOut",
        clearProps: "opacity",
      },
      0,
    );
  }

  tl.call(showUi, undefined, 0);
  tl.call(markCue, undefined, 0);

  return tl;
}

/**
 * The tunnel's: the black over it, and the count, fade off by CSS (see
 * `.intro-shell` in globals.css) from the moment the page is let go. The nav
 * comes in with it, and this only waits for them.
 */
const UNCOVER = 0.5;

function uncovering() {
  const tl = gsap.timeline({ paused: true });
  tl.call(showUi, undefined, 0);
  tl.to({}, { duration: UNCOVER });
  return tl;
}

export type Reveal = {
  /** runs it; before this the hero is set to where it comes in from */
  play(): void;
  /** straight to its end, `onDone` included */
  finish(): void;
};

/**
 * Builds the reveal, with the hero put where it starts from: to be done while
 * the page is still held, so nothing shows at rest for a frame first.
 */
export function createReveal(onDone: () => void): Reveal {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let tl: gsap.core.Timeline;

  if (intro.mode === "tunnel") tl = uncovering();
  // with no canvas there is only the copy, and nothing for it to come in with
  else if (reduced || !intro.canvas) tl = still();
  else tl = moving().timeScale(PACE);

  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    offForm();
    tl.progress(1);
    tl.kill();
    for (const el of overlays().copy) el.inert = false;
    onDone();
  };
  tl.eventCallback("onComplete", finish);

  // the door is about to stretch over all of this
  const offForm = useDoorForm.subscribe((s) => {
    if (s.open) finish();
  });

  return { play: () => tl.play(0), finish };
}
