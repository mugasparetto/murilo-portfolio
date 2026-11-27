import * as THREE from "three";

import type { CardPatch } from "./geometry";
import { frameAt, makeFrame, smoothstep, type CompiledPath } from "./path";

/**
 * The stack: the cards standing in a row across the tube, and the one
 * movement the camera makes past them.
 *
 * ── Tuning it ─────────────────────────────────────────────────────────────
 *
 * Two sets of knobs, and they do not overlap:
 *
 *  - {@link STACK_START_CELL} is *where*: the cell down the wall at which the
 *    first card starts to rise. Lower is sooner, at the same speed.
 *  - {@link STACK_VH} is *how fast*: how much scroll each part of the
 *    movement takes. Smaller is quicker, and brings what follows sooner.
 *  - {@link STACK} is *how it looks*. Angles, and where along the tunnel
 *    things happen against the cards.
 *
 * Behind that split: the path ./presets builds is made to fit all three. The
 * row is placed from the start cell, each part covers its stretch of tunnel
 * (from {@link STACK}) at its pace (from {@link STACK_VH}), and the camera's
 * speed eases from one part to the next so nothing jolts at a joint.
 *
 * ── How it runs ───────────────────────────────────────────────────────────
 *
 * A preset asks for it with standing cards (`stand` on a card, see STACK in
 * ./presets). Everything here is keyed on where the camera is along the spine
 * against the row — how many tube radii short of the first card, or past the
 * last — so it runs at whatever pace the preset flies it at, and backwards.
 *
 *  1. The first card stands up out of its slot while the camera is still far
 *     enough back for the slot to be on screen (closer than about 2.75 radii
 *     the floor under the card is below the frame). The rest come up with it,
 *     each one kept exactly behind it — see ../scene/TunnelCards — so from
 *     the axis there is only ever the one.
 *  2. Without stopping, the camera swings out to one side and turns in
 *     towards the row, and the row comes out from behind the first card. The
 *     wall on that side goes see-through as it does (see the cutaway in
 *     ./tunnelShader): the camera ends up outside the tube.
 *  3. It carries on down the tunnel like that, alongside the row, each card
 *     passing through the middle of the frame in turn and off its left edge.
 *  4. Once it is past the last card it swings back onto the axis and turns
 *     back down the tunnel, on into the pool. Never back to the first card,
 *     and never through one.
 */
/**
 * WHERE IT STARTS — the cell the camera has reached when the first card
 * starts to rise, counted down the wall from cell 0, where the About
 * section's grid hands over to it. Lower comes sooner, at the same speed: the
 * whole row is simply built that much nearer.
 *
 * The flat wall is cells 0–2 and the curl into the tube cells 2–26; past 26
 * the tube runs straight. A number inside the curl is fine — the card is
 * further on down the tunnel and comes up while the wall finishes curling —
 * but below about 12 the swing out would start before the tube is straight,
 * and the development build says so.
 *
 * On the page (the Diagnostics panel's `scroll …vh`): the Works section starts
 * at 478.7vh, cell 2 is about 31.7vh in, and each cell of the curl is about
 * 4.2vh of scroll at a 100vh `throat` — so 22.8 puts it at 598vh.
 */
export const STACK_START_CELL = 15;

/**
 * HOW FAST — each part's pace, as the scroll it takes, in vh (100 is one
 * screen of scrolling). These set speed, not position: making one smaller
 * makes that part quicker and brings everything after it sooner.
 *
 * A part that falls partly inside the curl keeps the curl's speed for that
 * stretch, so it takes a little more or less than written here.
 */
export const STACK_VH = {
  /** the wall curling into the tube, with the WORKS title on it (other presets: about 175) */
  throat: 150,
  /** the first card rising out of the floor, the camera slowing as it does */
  rise: 40,
  /** the swing out to the side and in towards the row */
  swingIn: 50,
  /**
   * alongside the row: the scroll it takes to go from one card to the next.
   * A speed, so moving the swing back (`outFrom`/`outTo`) moves it in time.
   */
  perCard: 33.4,
  /** the swing back onto the axis, once past the last card */
  swingOut: 50,
} as const;

/**
 * HOW IT LOOKS — where things happen against the cards, and the camera's
 * angles. Distances are in tube radii; the tube is two of them across.
 * Changing these changes the picture, not the speeds in {@link STACK_VH}.
 */
export const STACK = {
  /** the first slot lighting up, from and to — radii short of the first card */
  slotFrom: 7,
  slotTo: 6,

  /**
   * The first card's rise out of the floor — radii short of it. Start it
   * further back than about 2.75 and the slot is still on screen while the
   * card comes through it.
   */
  riseFrom: 6,
  riseTo: 3.6,

  /**
   * Where the swing out and in towards the row ends — radii short of the
   * first card. It starts where the rise ends.
   */
  inTo: 1.6,

  /**
   * And back onto the axis — radii past the *last* card, negative before it.
   * Move both by the same amount to have the swing back sooner or later at the
   * same speed; move them apart to slow it down.
   *
   * The camera turns back and comes in towards the middle together. If that
   * brings it up to a card, the card fades out rather than being flown through
   * — see `fadeFrom`.
   */
  outFrom: -2.4,
  outTo: 1,

  /**
   * A card the camera comes close to fades out: all there while the camera is
   * further than `fadeFrom` tube radii from the nearest point of it, gone by
   * `fadeTo`. Alongside the row the camera passes about 0.8 clear of the
   * cards, so only one it swings in towards, or flies at, ever fades.
   */
  fadeFrom: 1,
  fadeTo: 0.4,

  /**
   * The pool fading in — radii past the last card. It also fades in with
   * distance, as it always has; this only holds it back until the last card
   * has gone off the left of the frame, so the two are never on screen
   * together.
   */
  poolFrom: -1.2,
  poolTo: -0.1,

  /**
   * How far the camera turns towards the row, in degrees. Also sets how far
   * out it goes: as far as puts a card `land` away on that line — see
   * {@link stackOffset}.
   */
  swing: 40,
  /**
   * and how much of that it gives back, in degrees, turning a little right
   * again: the card on that line goes a little left of centre and the rest of
   * the row, which runs off to the right, gets the room
   */
  pan: -3,

  /**
   * How far from the camera, in tube radii, a card is seen at its layout
   * size: the distance to the card in the middle of the frame alongside the
   * row.
   */
  land: 3,

  /** where the cards come to rest, as a share of the tube radius above the axis */
  rest: 0,

  /**
   * The card in focus — the one nearest the middle of the screen — stands at
   * `rest` at full opacity. Every other card sits `dip` tube radii lower and
   * dimmed, its slot and beams with it: to `dimAhead` of the opacity for the
   * cards still to come, and `dimPast` for the ones already gone by. A card
   * changes from one to the other as the focus passes it, while it is fully
   * up, so the change never shows as a step.
   *
   * A card keeps the focus while the middle of the screen is within `hold` of
   * a gap of it. Past that it sinks and dims, down by the halfway point to
   * the next card, and the next one rises from there. One after the other,
   * so there is never more than the one up, and the two swap which is drawn
   * on top (see ../scene/TunnelCards) while both are down. 0 leaves no time
   * in focus; 0.5 swaps in one step at the halfway point.
   */
  dip: 0.2,
  dimAhead: 0.2,
  dimPast: 0.05,
  hold: 0.25,

  /**
   * How far the card in focus turns to face the camera, about its upright: 0
   * keeps it square to the tunnel like the rest, 1 turns it square to the
   * screen. It turns with the focus, so a card going out of focus turns
   * back as it sinks.
   */
  face: 1,
} as const;

export type StackPlan = {
  /** each card's plane, as distance along the spine */
  cardS: number[];
  /**
   * The axis at the first card. The stack stands on a straight, so this one
   * frame is the frame at every card in it, and the rest are along `T`.
   */
  origin: THREE.Vector3;
  side: THREE.Vector3;
  up: THREE.Vector3;
  T: THREE.Vector3;
  tube: number;
  /** {@link STACK}'s `land`, in world units: the depth a card is sized for */
  land: number;
};

const plans = new WeakMap<CompiledPath, StackPlan | null>();

/**
 * The stack on this path, or null for a path that has none — a preset whose
 * cards come off the wall, or one with no cards. Read off the patches rather
 * than the authored cards, because a patch is where its card is actually
 * drawn: snapped to the nearest ring.
 */
export function stackPlan(
  path: CompiledPath,
  patches: CardPatch[],
): StackPlan | null {
  const hit = plans.get(path);
  if (hit !== undefined) return hit;

  let plan: StackPlan | null = null;

  if (path.cards[0]?.stand && patches.length > 0) {
    const cardS = patches.map((patch) => patch.s);
    const fr = frameAt(path, cardS[0], makeFrame());

    plan = {
      cardS,
      origin: fr.pos.clone(),
      side: fr.side.clone(),
      up: fr.up.clone(),
      T: fr.T.clone(),
      tube: fr.tube,
      land: STACK.land * fr.tube,
    };
  }

  plans.set(path, plan);
  return plan;
}

export type StackPhase = {
  /** the first card's rise, 0 under the floor to 1 at rest, eased */
  rise: number;
  /** its slot's light, 0..1 */
  slot: number;
  /** how far out and turned towards the row the camera is, 0..1 — back to 0 past it */
  swing: number;
  /** how far the row has been shown, 0..1 — and it stays shown */
  shown: number;
  /** how much of the pool is let through, 0..1 — see `poolFrom` */
  pool: number;
};

/** Where the movement is, for a camera `s` along the spine. */
export function stackPhase(plan: StackPlan, s: number): StackPhase {
  const { cardS, tube } = plan;

  /** radii short of the first card, and past the last */
  const short = (cardS[0] - s) / tube;
  const past = (s - cardS[cardS.length - 1]) / tube;

  const shown = smoothstep(
    (STACK.riseTo - short) / (STACK.riseTo - STACK.inTo),
  );

  const length = STACK.outTo - STACK.outFrom;
  const back = (from: number) => 1 - smoothstep((past - from) / length);

  return {
    rise: smoothstep(
      (STACK.riseFrom - short) / (STACK.riseFrom - STACK.riseTo),
    ),
    slot: smoothstep(
      (STACK.slotFrom - short) / (STACK.slotFrom - STACK.slotTo),
    ),
    swing: shown * back(STACK.outFrom),
    shown,
    pool: smoothstep((past - STACK.poolFrom) / (STACK.poolTo - STACK.poolFrom)),
  };
}

/**
 * How far out to the side the camera goes at the full swing, in world units:
 * enough that the line it turns to by {@link STACK}'s `swing` meets the axis
 * `land` away. So the card in the middle of the frame alongside the row is
 * seen at its layout size, and the camera clears the cards by a wide margin.
 */
export function stackOffset(plan: StackPlan) {
  return plan.land * Math.sin((STACK.swing * Math.PI) / 180);
}

/**
 * Where along the row the middle of the screen is: 0 on the first card, 1 on
 * the second, in between between them, and held at the two ends.
 *
 * Worked out from the swing, not read off the screen, so camera sway can't
 * make it jitter. The camera is `swing` of the way out and turned (see
 * <Scene />), so the middle of its view crosses the axis offset ÷ tan(turn)
 * ahead of it. That stays finite as the swing goes to nothing, because the
 * two shrink together. And on the axis, before the swing and after it, the
 * first card and then the last are in the middle anyway.
 */
export function stackFocus(plan: StackPlan, s: number, swing: number) {
  const { cardS } = plan;
  const turn = ((STACK.swing - STACK.pan) * Math.PI) / 180;
  const off = stackOffset(plan);
  const a = swing * turn;

  const ahead =
    turn <= 0 ? 0 : a < 1e-4 ? off / turn : (swing * off) / Math.tan(a);
  const at = s + ahead;

  if (at <= cardS[0]) return 0;

  for (let i = 1; i < cardS.length; i++) {
    if (at < cardS[i]) {
      return i - 1 + (at - cardS[i - 1]) / (cardS[i] - cardS[i - 1]);
    }
  }

  return cardS.length - 1;
}

/** how far card `i` is in focus, 0..1, with the middle of the screen `at` — see {@link stackFocus} */
export function focusOf(i: number, at: number) {
  const h = STACK.hold;
  return 1 - smoothstep((Math.abs(i - at) - h) / Math.max(1e-6, 0.5 - h));
}

/** a point on the axis, `s` along the spine — the stack is on a straight */
export function stackAxis(plan: StackPlan, s: number, out: THREE.Vector3) {
  return out.copy(plan.origin).addScaledVector(plan.T, s - plan.cardS[0]);
}
