"use client";

import * as THREE from "three";
import { create } from "zustand";

import type { DoorProjection } from "../scene-core/doorProjection";

/**
 * The door, held open for the contact form: what "Get in touch" does.
 *
 * The door stretches sideways until it is as wide as the form, and the form
 * comes up out of its fluid. Three places share this:
 *
 * - ./DoorForm, the form's panel: DOM, laid out at its final size from the
 *   start, so nothing reflows while it moves. It also holds the page still.
 * - ./Door, which runs {@link stepDoorForm} and {@link placeDoorForm} in its
 *   own frame, so the quad and the panel over it move in the same one.
 * - whatever makes room for them: the headline, the ring, the scroll cue.
 *
 * Module-scoped, with a small store beside it for what React renders by, for
 * the reasons in ../../Works/scene/workDetail: there is one door.
 *
 * ── The order of things ────────────────────────────────────────────────────
 *
 * Opening, the door draws in a little ({@link GATHER}), then springs out. Its
 * picture is dragged wide with it and only then flows back into shape
 * ({@link PICTURE}). Once it is most of the way there ({@link RISE.at}) the form
 * rises. Closing, the form sinks first and the door lets go of it on the way,
 * and just shrinks: no bounce at the end of it.
 * Everything runs from where it is, so either can interrupt the other.
 *
 * Only the width is stretched. The height is the door's own for as long as the
 * form fits in it, which the panel is sized to do from md up. On a phone the
 * door is a third of the screen tall and the fields stack, so there it grows up
 * from its foot by whatever the form is short of.
 */

/**
 * The springs the width runs on: the stiffer, the faster. Opening, it is short
 * of critically damped and runs a little past. Closing, it is critically damped
 * whatever its stiffness (the damping is worked out from it), so the door only
 * shrinks, and stops at its own size.
 */
const OPENING = { stiffness: 46, damping: 9.6 };
const CLOSING = { stiffness: 180 };

/** It draws in before it springs: how far, as a share of the stretch, and for how long. */
const GATHER = { to: -0.035, for: 0.15 };

/** What the door loses in height for its speed as it widens, and the most it can. */
const SQUASH = { per: 0.016, max: 0.06 };

/** The share of the extra width the picture opens up into, and how fast it gets there. */
const PICTURE = { share: 0.26, rate: 3.2 };

/**
 * The form: how far the stretch has to have got for it to rise, how long that
 * takes and how long it takes to sink, in seconds, and how far sunk it is when
 * the door lets go.
 */
const RISE = { at: 0.6, up: 1.1, down: 0.28, letGo: 0.45 };

/** How far under the surface it starts: its size there, its warp and its blur in px. */
const DEPTH = { scale: 0.84, warp: 120, blur: 9 };

/** How much of the pointer's sway the camera gives up while the form is open. */
const STEADY = 0.75;

/**
 * The calm in the fluid behind the form: the Works wash's (its CALM), but
 * further in, since the door's picture is busier for its size. Its way to grey,
 * its way to the light, the light's level, linear, and how far in from the
 * door's edges it is whole, in door heights. The edges keep their colour.
 */
export const DOOR_CALM = new THREE.Vector4(0.3, 0.5, 0.86, 0.17);

type Size = { w: number; h: number };

export const useDoorForm = create<{
  open: boolean;
  /** the door at rest on this screen, in CSS px, measured by ./Door */
  rest: Size;
}>(() => ({ open: false, rest: { w: 0, h: 0 } }));

/** what it was opened from, for the keyboard to go back to */
let opener: HTMLElement | null = null;

export function openDoorForm(from: HTMLElement | null) {
  opener = from;
  useDoorForm.setState({ open: true });
}

export const doorOpener = () => opener;

export function closeDoorForm() {
  if (useDoorForm.getState().open) useDoorForm.setState({ open: false });
}

/** Where everything is, this frame. */
const at = {
  /** 0 at rest, 1 as wide as the form; it runs past both */
  stretch: 0,
  speed: 0,
  /** seconds since it was asked to open */
  since: 0,
  /** how tall the door is for the form, over its height at rest */
  tall: 1,
  /** how many door widths of picture it shows */
  picture: 1,
  /** the form, 0 under the surface, 1 up */
  rise: 0,
};

/** The panel ./DoorForm hands over, and the size it was laid out at. */
const dom: {
  panel: HTMLElement | null;
  sheet: HTMLElement | null;
  /** the two ends of its filter, or null where it has none */
  warp: SVGFEDisplacementMapElement | null;
  blur: SVGFEGaussianBlurElement | null;
  size: Size;
} = { panel: null, sheet: null, warp: null, blur: null, size: { w: 0, h: 0 } };

export function publishDoorPanel(next: Partial<typeof dom>) {
  Object.assign(dom, next);
}

const clamp01 = THREE.MathUtils.clamp;
const ease = THREE.MathUtils.smoothstep;

/** How far open the door is, 0..1: what makes room for it goes by this. */
export const doorStretch = () => clamp01(at.stretch, 0, 1);

/** The share of its sway the pointer keeps: see <ParallaxRig />. */
export const doorSteady = () => 1 - STEADY * doorStretch();

/** What ./Door draws this frame, written into one object and never allocated. */
const frame = {
  /** the quad's width and height, over the door's own */
  wide: 1,
  tall: 1,
  /** how many door widths of picture it shows */
  picture: 1,
  /** the quad's width over its height, in px */
  aspect: 0.5,
  calm: 0,
  rippleAt: 0,
  ripple: 0,
  /** whether any of it is off its rest */
  busy: false,
};

/**
 * Move everything on by `delta` seconds. `still` is reduced motion: the door
 * is simply wide, and the form fades.
 */
export function stepDoorForm(delta: number, still: boolean) {
  const { open, rest } = useDoorForm.getState();
  const { size } = dom;
  const f = frame;
  // nothing to open into until both have been measured
  const ready = rest.w > 0 && rest.h > 0 && size.w > 0;

  f.busy = (open && ready) || at.stretch !== 0 || at.speed !== 0 || at.rise > 0;

  if (!f.busy) {
    at.since = 0;
    at.tall = at.picture = f.wide = f.tall = f.picture = 1;
    f.aspect = ready ? rest.w / rest.h : 0.5;
    f.calm = f.ripple = 0;
    return f;
  }

  const dt = Math.min(delta, 0.05);
  const fits = ready ? Math.max(1, size.h / rest.h) : 1;

  // its height for the form, straight there at the start and eased after: the
  // message grows with what is written in it
  if (at.since === 0 || still) at.tall = fits;
  else at.tall += (fits - at.tall) * (1 - Math.exp(-14 * dt));

  at.since = open ? at.since + dt : at.since;

  // ── the form ──────────────────────────────────────────────────────────
  const up = open && at.stretch > RISE.at;
  const pace = still ? 0.25 : up ? RISE.up : RISE.down;
  at.rise = clamp01(at.rise + (up ? dt : -dt) / pace, 0, 1);

  // ── the door ──────────────────────────────────────────────────────────
  const target = open
    ? !still && at.since < GATHER.for
      ? GATHER.to
      : 1
    : at.rise > RISE.letGo
      ? 1
      : 0;

  if (still) {
    at.stretch = target;
    at.speed = 0;
  } else {
    // small steps, so a slow frame can't throw the spring
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    const { stiffness } = open ? OPENING : CLOSING;
    const damping = open ? OPENING.damping : 2 * Math.sqrt(stiffness);
    const wasWide = at.stretch > 0;
    for (let i = 0; i < steps; i++) {
      at.speed += (stiffness * (target - at.stretch) - damping * at.speed) * h;
      at.stretch += at.speed * h;
    }
    // closed while it was already on its way in, it has speed enough to run past
    const past = !open && wasWide && at.stretch < 0;
    if (
      past ||
      (Math.abs(target - at.stretch) < 4e-4 && Math.abs(at.speed) < 4e-3)
    ) {
      at.stretch = target;
      at.speed = 0;
    }
  }

  if (!open && at.stretch === 0) at.since = 0;

  const full = ready ? size.w / rest.w : 1;
  f.wide = Math.max(0.3, 1 + (full - 1) * at.stretch);
  f.tall =
    (1 + (at.tall - 1) * doorStretch()) *
    (1 - clamp01(at.speed * SQUASH.per, 0, SQUASH.max));

  // the picture: pulled with the door, then opening up into it
  const show = 1 + (f.wide - 1) * PICTURE.share;
  at.picture +=
    (show - at.picture) * (still ? 1 : 1 - Math.exp(-PICTURE.rate * dt));
  f.picture = at.picture;

  f.aspect = ready ? (rest.w * f.wide) / (rest.h * f.tall) : 0.5;
  f.calm = ease(at.stretch, 0.35, 1);

  // the surface breaking as the form comes through it: a ring out from the
  // middle, gone by the time it is up
  const through = still ? 0 : at.rise;
  f.rippleAt = (1 - (1 - through) ** 2) * (f.aspect * 0.5 + 0.5);
  f.ripple = open ? 0.5 * Math.sin(Math.PI * Math.min(1, through * 1.15)) : 0;
  if (f.ripple < 0.001) f.ripple = 0;

  return f;
}

/** What was last written to the panel, so an idle frame writes nothing. */
const wrote = { shown: false, up: false, move: "", clip: "", warp: NaN };

const scratch = new THREE.Vector3();

/** A point up the door's middle, from its foot (-1) to its top (1), in CSS px. */
function project(
  door: DoorProjection,
  camera: THREE.Camera,
  up: number,
  width: number,
  height: number,
) {
  scratch
    .copy(door.position)
    .addScaledVector(door.up, up * door.halfSize.y)
    .project(camera);

  return {
    x: (scratch.x * 0.5 + 0.5) * width,
    y: (1 - (scratch.y * 0.5 + 0.5)) * height,
  };
}

/**
 * Put the panel over the door as it stands this frame: on its foot, centred,
 * and cut to its edges while it is still narrower than the form.
 */
export function placeDoorForm(
  door: DoorProjection,
  camera: THREE.Camera,
  width: number,
  height: number,
  still: boolean,
) {
  const { panel, sheet, warp, blur, size } = dom;
  if (!panel || !sheet) return;

  const w = wrote;
  const shown = at.rise > 0;
  if (shown !== w.shown) {
    panel.style.visibility = shown ? "visible" : "hidden";
    w.shown = shown;
  }

  // its lines come in one after another on this, and go out together
  const up = shown && useDoorForm.getState().open;
  if (up !== w.up) {
    panel.toggleAttribute("data-up", up);
    w.up = up;
  }

  if (!shown) return;

  const foot = project(door, camera, -1, width, height);
  const top = project(door, camera, 1, width, height);
  const { rest } = useDoorForm.getState();

  // whole pixels, or the type is resampled as the camera sways
  const x = Math.round(foot.x - size.w / 2);
  const y = Math.round(foot.y - size.h);
  const move = `translate3d(${x}px,${y}px,0)`;
  if (move !== w.move) {
    panel.style.transform = move;
    w.move = move;
  }

  const side = Math.max(0, Math.ceil((size.w - rest.w * frame.wide) / 2));
  const over = Math.max(0, Math.ceil(top.y - y));
  const clip = side || over > 1 ? `inset(${over}px ${side}px 0px)` : "none";
  if (clip !== w.clip) {
    panel.style.clipPath = clip;
    w.clip = clip;
  }

  // Up out of the fluid: from further in, and warped and blurred by it until
  // it is through. `NaN` (the first write) never equals itself, so that one lands.
  const under = still ? 0 : (1 - at.rise) ** 3;
  if (under !== w.warp) {
    sheet.style.scale = under ? `${1 - (1 - DEPTH.scale) * under}` : "";
    if (warp && blur) {
      warp.scale.baseVal = DEPTH.warp * under;
      blur.setStdDeviation(DEPTH.blur * under, DEPTH.blur * under);
      sheet.style.filter =
        under > 0.001 ? `url(#${warp.parentElement?.id})` : "";
    }
    w.warp = under;
  }
}

/** The panel has gone: the next one is written to from scratch. */
export function forgetDoorPanel() {
  publishDoorPanel({
    panel: null,
    sheet: null,
    warp: null,
    blur: null,
    size: { w: 0, h: 0 },
  });
  Object.assign(wrote, {
    shown: false,
    up: false,
    move: "",
    clip: "",
    warp: NaN,
  });
  Object.assign(at, { stretch: 0, speed: 0, since: 0, rise: 0 });
}
