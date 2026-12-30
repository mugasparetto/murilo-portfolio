import * as THREE from "three";

import { ABOUT_EXIT_LIFT, ABOUT_POSE, FOV } from "@/app/components/poses";
import { TERRAIN_GRID } from "@/slices/Hero/scene-core/gridShader";
import { defaultParams } from "@/slices/Hero/scene-core/params";
import {
  compile,
  distanceAtProgress,
  distanceOf,
  proximityWarnings,
  submersion,
  type CompiledPath,
  type TunnelCard,
  type TunnelSegment,
} from "./path";
import { posterLayout, POSTER_SLOTS, POSTERS } from "./posters";
import { crownTable } from "./titleSheet";

/**
 * The tunnel's dials, its presets, and which one the section flies.
 *
 * Everything here is authored in *path units* — the units the prototype was
 * written in, where a tube is about 10 and a straight run about 80 — and
 * {@link TUNNEL.scale} is the single place they become the world units the rest
 * of the site is built in. Keeping the two apart is what lets a preset be
 * copied in or out unchanged: the numbers stay readable, and the camera's 50
 * unit near plane stays a long way inside the tube.
 */

/* ==========================================================================
   Where the wall stands — which is not this section's decision
   ========================================================================== */

/**
 * The depth of the flat wall the flight opens on.
 *
 * It is the plane the About section's grid is drawn on, and that is the whole
 * reason it is written down: the two are one surface. Same plane, same lattice
 * — see {@link wallColumns} and {@link wallRows}, which ../../About/scene/Scene
 * rules its grid by rather than by a table of its own — so the grid the About
 * column has been read against *is* the wall the page then falls down, rather
 * than a second one that replaces it at the handover.
 */
export const WALL_Z = 2200;

/**
 * How far in front of {@link ABOUT_POSE} that leaves it — which is also the
 * tube's radius in world units. At wrap 0 the surface sits exactly `tube` from
 * the spine, and on the lead-in the spine is where the camera is.
 */
export const WALL_DEPTH = ABOUT_POSE.position[2] - WALL_Z;

/**
 * The pitch of the hero's ground grid, in world units.
 *
 * <Terrain /> rules {@link TERRAIN_GRID} cells across a tile `w` wide, and it
 * clips the ground at {@link WALL_Z} — this wall's own plane, which is not a
 * coincidence. So the verticals the ground carries down into that clip are the
 * verticals the wall has to carry on below it, and this is the spacing they
 * arrive at.
 *
 * The *authored* `w`, not the live one. The GUI can drag it in development and
 * this will not follow, which is the right answer rather than a gap: the tunnel
 * is compiled once per work count and kept, so nothing downstream of here could
 * follow it either. Settle on a width in the GUI, put it in `defaultParams`,
 * and the wall picks it up on reload.
 */
const TERRAIN_CELL = defaultParams.w / TERRAIN_GRID;

/**
 * And how many cells of that fit around the strip: the count the wall is ruled
 * into.
 *
 * Derived rather than typed, and the derivation is the whole point — around
 * here the count *is* the pitch. The strip is `2 * PI * WALL_DEPTH` across
 * whatever the wrap is doing, so picking a number of columns is picking how
 * wide a cell is, and the only width that lets the hero's ground run into this
 * wall without a kink is the ground's own. See {@link wallColumnCount}, which
 * is where that stopped being true once.
 *
 * Rounded to an *odd* count, which the crown wants anyway: an even one puts a
 * column straight down the middle of the frame — and straight down the middle
 * of the About head — where an odd one straddles it with a pair. The ground
 * straddles x = 0 the same way, its nearest verticals falling at ±100, so the
 * two agree about phase as well as pitch.
 *
 * It lands on 37, a cell of 200.4 against the ground's 200. That is a fifth of
 * a unit out at the pair beside the crown — the only two columns a phone can
 * see at this depth — and 1.7 at the widest column either surface draws.
 */
const RADIAL = (() => {
  const exact = (2 * Math.PI * WALL_DEPTH) / TERRAIN_CELL;
  return 2 * Math.round((exact - 1) / 2) + 1;
})();

/**
 * Half the frame at the wall's depth — how much further down the wall the foot
 * of the screen sees than the camera does.
 *
 * The one figure that makes the opening wall's length a question at all. On the
 * frame the flight takes over, the About section's grid is still drawn to the
 * bottom of the screen, so the surface has to still be that grid's plane this
 * far past the camera or the rings down there are somewhere it never drew them.
 * Everything {@link TUNNEL.handoverVh} buys is measured from here.
 */
const HALF_FRAME = Math.tan((FOV * Math.PI) / 360) * WALL_DEPTH;

/** the tube radius the preset opens at, in path units */
const WALL_TUBE = 10;

export const TUNNEL = {
  /**
   * World units per path unit.
   *
   * Derived rather than picked: the flat wall stands `tube` out from the spine,
   * so the scale that lands it on {@link WALL_Z} is that distance over the tube
   * the preset opens at.
   *
   * Nothing else in the flight notices. Every other length in here is in path
   * units too, so the scale moves the geometry and the camera *together* — the
   * picture through the lens is the same at any value of it, and the one thing
   * it can actually change is which plane the wall comes out on. It also leaves
   * the camera's 50 unit near plane a very long way inside the tube.
   */
  scale: WALL_DEPTH / WALL_TUBE,

  /**
   * Grid columns around the tube, and so the rule of the wall's lattice — see
   * {@link wallCell}.
   *
   * Not a number to pick. It is the hero's grid pitch, read off the ground in
   * {@link RADIAL} — which is also where the odd count is argued for.
   */
  radial: RADIAL,

  /** curve samples between drawn rings, so a turn's lines stay curved */
  subdiv: 3,

  /** extra surface above the start of the camera path, in path units */
  overhang: 22,
  /** path left ahead of the camera at full scroll, in path units */
  tail: 60,

  /**
   * How far the tunnel is drawn, in path units — the near and far of the fade
   * the grid and the shell are drawn through. The tunnel has no global fog
   * (adding one would reach every other section's materials), so both shaders
   * carry their own; see ./tunnelShader.
   */
  fogNear: 10,
  fogFar: 95,

  /**
   * The wall at rest, and what it goes towards where it is curling.
   *
   * White because the About section's grid is white and the two are one
   * surface — see {@link WALL_Z}. The hot colour is the one part of this that
   * isn't the wall: it only shows while `wrap` is between its two ends, which
   * is the throat and nowhere else.
   */
  colorBase: 0xffffff,
  colorHot: 0xffffff,
  /** the shell just behind the wireframe: the background, but where the pool lights it */
  colorShell: 0x000000,

  /**
   * How bright a line on the flat wall is, as alpha over black.
   *
   * The level the About section's grid leaves on, so the two meet without a
   * step — ../../About/scene/Scene reads its exit level off this rather than
   * the other way round, because past the handover the wall is the only one of
   * them still carrying the picture. Everything else is a multiple of it: see
   * ./geometry, where the wall brightens as it curls.
   */
  level: 0.05,

  /**
   * How much scroll the wall takes to stop being the About section's and start
   * being the tunnel's, in vh — and so the whole length of the seam between the
   * two sections. The knob for it, and the only one.
   *
   * Everything about the opening follows from it. The flat wall the flight
   * starts on is exactly long enough to hold the *whole frame* on the About
   * section's plane for this long and not a unit longer — solved rather than
   * typed, see {@link tunnelPath} — so the curl arrives at the foot of the
   * screen on the frame this runs out. Turn it down and the tunnel starts
   * sooner, with no stretch of flat wall left over behind it either way; the
   * section's own height follows too, since a shorter wall is less page.
   *
   * Zero is allowed and is not a cliff. The wall is still {@link HALF_FRAME}
   * long at zero, which is what keeps the lattice the About grid drew true
   * across the whole frame on the one frame it has to be — the swap simply
   * happens on that frame instead of over a window.
   *
   * What a short one spends is the fade, and it is worth knowing which fade.
   * The two grids are the same lattice on the same plane at this same
   * {@link TUNNEL.level}, so there is no longer anything to *move*; what is
   * left to cross is line weight, ../../About/scene/Scene ruling its grid 1.5
   * world units wide against this wireframe's one device pixel. That is the
   * one thing a short handover has nowhere to hide.
   */
  handoverVh: 0,

  /**
   * How much harder the pointer sway pushes the camera down the tube than on
   * the rest of the page, as a multiple of the offset <ParallaxRig /> leaves.
   *
   * The flight inherits the About pose's sway (see ../scene/Scene), and that is
   * dialled down for a close-up: about 14 world units at the screen edge, in a
   * tube 1180 across. Worse, the rig turns the camera back in towards a target
   * that only moves a fraction as far, which cancels the shift for anything
   * about 4000 units out — and that is right where the walls and the posters
   * are. So inside the tube the shift is multiplied by this, and the turn is
   * taken about {@link TUNNEL.swayPivot} instead.
   *
   * Eased in with the camera's pitch off the wall, so on the flat wall — the
   * About section's grid — the camera is still exactly the rig's. 1 is the
   * old shift.
   */
  sway: 4,

  /**
   * The point down the tube the sway turns about, in path units ahead of the
   * camera: it holds still on the screen, and everything nearer swings the
   * other way from the pointer, more the nearer it is.
   *
   * The rig's own turn is the same thing at about 34 — which is the trouble,
   * since that is where the tunnel is. Out at {@link TUNNEL.fogFar} the far end
   * of what is drawn is what holds still, so the walls and the posters all
   * swing round it. Bring it in for more turn and less slide, down to the
   * rig's 34 where the two cancel again; `Infinity` takes the turn out and
   * leaves the vanishing point pinned.
   */
  swayPivot: 35,

  // Where the posters hang, and how big they are, is not here either: see
  // ./posters.

  /**
   * How much of the section's scroll a path unit is worth. Multiplied by the
   * path's own weight to size the section — change the preset and the page
   * grows or shrinks to keep the same pace, rather than the same flight
   * happening faster.
   */
  vhPerUnit: 1,
} as const;

/**
 * How many columns the wall is ruled into.
 *
 * One count, for every device, and it is worth saying why there isn't a cheaper
 * one for phones — there was, and it was wrong. A coarse pointer used to get 25
 * columns against the full 37, which is about half the tunnel's vertices: the
 * rings march by a cell too (see {@link wallCell}), so dropping the count thins
 * the surface in both directions at once. Cheap, and paid for at the other end
 * of the section. 25 columns rule the wall at 296 world units where the hero's
 * ground runs into this same plane at 200, so the verticals stopped meeting it
 * — and on a phone that seam is the *whole* of the grid anyone ever sees, the
 * frame being barely two columns wide at this depth.
 *
 * So the count is fixed, and a saving has to come from somewhere that doesn't
 * rule the surface. {@link TUNNEL.subdiv} is the one going spare: it only adds
 * samples *between* the rings, and spending it costs a turn some smoothness
 * rather than costing the lattice its pitch.
 */
export function wallColumnCount() {
  return TUNNEL.radial;
}

/* ==========================================================================
   The presets
   ========================================================================== */

/**
 * A preset is a shape *for a number of works*: handed how many cards Prismic
 * has, it returns the segments to fly. Cards carry no content — only where they
 * are. The slice fills them from Prismic in the order they appear; see
 * ../scene/posterDom.
 *
 * Every card a preset adds is a stretch of tunnel added, and the page grows to
 * match — see {@link worksSectionVh}, which sizes the section off the path — so
 * a section is flown at the pace it was tuned at however many works there are.
 *
 * A preset may hand back more card slots than it was asked for: one that
 * cannot grow keeps its own count. {@link tunnelPath} takes the spare ones off.
 *
 * `compact` is below `lg`. A preset may fly at another pace there, but its
 * lengths have to stay the same: {@link posterMoments} and the wall title read
 * the wide path on every screen.
 */
export type TunnelPreset = (count: number, compact: boolean) => TunnelSegment[];

/**
 * How every preset opens: fall down the flat wall the About section shares,
 * then curl it into a tube heading away from the screen.
 *
 * Shared rather than copied into each one, because {@link tunnelPath} sizes the
 * *first* segment as the flat wall — every preset has to start on exactly it.
 */
const OPENING: TunnelSegment[] = [
  // No `run` on this one, and it is the only segment without one: how long the
  // opening wall is is not a fact about the shape, it is what the handover
  // costs, and {@link tunnelPath} solves it from {@link TUNNEL.handoverVh}.
  // First in the list for the same reason — the flat wall the About section
  // shares is where the flight opens, so that is the segment being solved.
  { label: "wall", tube: WALL_TUBE, wrap: 0, aim: 0, pace: 5.5 },
  { label: "throat", pitch: 90, bend: 26, wrap: 1, aim: 1, pace: 4.3 },
];

/** straight on into the pool: past `pool` you are under it */
const PLUNGE: TunnelSegment = {
  label: "plunge",
  run: 85,
  pool: 0.3,
  pace: 1.3,
};

/**
 * {@link PLUNGE}'s `run` below `lg`. A different length is a different tunnel,
 * so everything that reads the path asks for it with `compact` — see
 * {@link segmentsFor} and ../scene/flightPace.
 */
const PLUNGE_RUN_COMPACT = 150;

/** a poster slot `at` along its straight and `u` around the tube, three cells round by two along */
const card = (u: number, at = 0.5) => ({ at, u, w: 3, h: 2 });

/**
 * One card's stretch of a growing preset: whatever leads up to its straight,
 * the straight with the card on it, and anything that has to follow before the
 * next card's stretch can start.
 *
 * `close` is only for the *last* card. Some stretches leave the frame where the
 * finish should not start from — banked across the slope, say, when the pool
 * wants diving into — and this brings it back. It is never put between two
 * cards.
 */
type Stretch = {
  segments: TunnelSegment[];
  close?: TunnelSegment[];
};

/**
 * A preset that grows with the works: `intro` for the first cards, then
 * `cycle` round and round for as many more as there are, then `finish` into
 * the pool.
 *
 * Each stretch carries exactly one card, and the cycle is written so that it
 * can follow itself: whatever the last stretch in it leaves the frame doing is
 * what the first one starts from. Every one here is also written so that five
 * works fly exactly the preset as it was tuned, which is the shape the rest of
 * the page has been looked at against.
 */
function growing({
  intro,
  cycle,
  finish,
}: {
  intro: Stretch[];
  cycle: [Stretch, ...Stretch[]];
  finish: TunnelSegment[];
}): TunnelPreset {
  return (count) => {
    const stretches = Array.from({ length: count }, (_, k) =>
      k < intro.length ? intro[k] : cycle[(k - intro.length) % cycle.length],
    );
    const last = stretches[stretches.length - 1];

    return [
      ...OPENING,
      ...stretches.flatMap((stretch) => stretch.segments),
      ...(last?.close ?? []),
      ...finish,
    ];
  };
}

/**
 * A preset that cannot grow: the same shape for any number of works. Fewer
 * works than it has slots leave the last straights empty; more, and the works
 * past its slots are not shown — the development build says so.
 */
function fixed(segments: TunnelSegment[]): TunnelPreset {
  return () => segments;
}

/*
 * Turns and banks, for writing presets.
 *
 * Every turn is a flat arc about the frame's own axis, so the bank a turn
 * *starts* with decides which way it tilts: banked into the turn it descends,
 * banked away from it it climbs. A `roll` written on the turn itself only rolls
 * the camera along the way — it is the next turn that feels it.
 *
 * Two exact cases, which every preset after SWITCHBACK is built from:
 *
 *   - a 90 degree turn entered banked into it by some angle comes out pitched
 *     down by that same angle, with the bank gone;
 *   - a 90 degree turn entered pitched down by some angle comes out level,
 *     banked by that angle away from the turn — which is into a turn the other
 *     way.
 *
 * So those presets only ever go down, and each names its angle once: the roll
 * and the pitch that later cancels it have to agree, or the frame is left
 * holding a little of both and the next turn tilts. It is also what lets them
 * grow: a pattern that only goes down can be repeated for as long as there are
 * works, where one that climbs would end up upside down.
 *
 * Each card sits on the side the next turn goes, as SWITCHBACK's do.
 */

/**
 * Switchback: fall down a flat wall, curl it into a tube, then a run of
 * alternating turns with a card on every straight, and out into the pool.
 *
 * Its banks are written on the turns, so each one is still held going into a
 * turn the other way: every turn tilts it up a little more. It climbs about 345
 * path units all told and meets the pool nose-up at some 66 degrees.
 *
 * Which is why it cannot grow: a few more turns would carry it over the
 * vertical. It keeps its five slots — see {@link fixed}.
 */
export const SWITCHBACK = fixed([
  ...OPENING,

  { label: "run in", run: 76, card: card(0.22, 0.55) },
  { label: "bear right", yaw: 62, bend: 34, roll: 20 },
  { label: "straight", run: 80, card: card(-0.24) },
  { label: "hard left", yaw: -88, bend: 30, roll: -40 },
  { label: "straight", run: 55, card: card(0.26) },
  { label: "hard right", yaw: 88, bend: 30, roll: 40 },
  { label: "straight", run: 90, card: card(-0.22) },
  { label: "bear left", yaw: -62, bend: 34, roll: -20 },
  { label: "out run", run: 72, card: card(0.2) },

  PLUNGE,
]);

/**
 * Staircase: no turns at all. Level landings with a card each, and between
 * them a steep drop that bends over the edge and back out at the foot. The last
 * edge never levels out, so the pool is at the bottom of a slope.
 *
 * Each step is about 42 path units down: the drop's `run` sets how tall, the
 * edge and foot's `pitch` how steep — keep those two equal and opposite or the
 * landing after them is not level. Every work past the first is another step.
 */
const step = (u: number): Stretch => ({
  segments: [
    { label: "edge", pitch: -50, bend: 26 },
    { label: "drop", run: 30 },
    { label: "foot", pitch: 50, bend: 26 },
    { label: "landing", run: 60, card: card(u) },
  ],
});

export const STAIRCASE = growing({
  intro: [
    { segments: [{ label: "landing", run: 70, card: card(0.22, 0.55) }] },
  ],
  cycle: [step(-0.24), step(0.24), step(-0.22), step(0.2)],
  finish: [
    // down the slope into the pool
    { label: "last edge", pitch: -35, bend: 30 },
    PLUNGE,
  ],
});

/**
 * Well: two flat turns, then over a lip into a vertical shaft, with every card
 * past the third on its walls and the pool at the bottom, looked straight down
 * on.
 *
 * The turns are unbanked so the lip starts from a level frame and the shaft
 * comes out plumb. Bank them and the drop leans to one side. With three works
 * or fewer there is no shaft to put a card in, but there is still the lip: the
 * pool is always looked straight down on.
 */
const LIP: TunnelSegment = { label: "lip", pitch: -90, bend: 26 };

export const WELL = growing({
  intro: [
    {
      segments: [{ label: "run in", run: 70, card: card(0.22, 0.55) }],
      close: [LIP],
    },
    {
      segments: [
        { label: "bear right", yaw: 70, bend: 34 },
        { label: "straight", run: 70, card: card(-0.24) },
      ],
      close: [LIP],
    },
    {
      segments: [
        { label: "hard left", yaw: -90, bend: 30 },
        { label: "straight", run: 60, card: card(0.22) },
        // the throat run backwards: level to straight down
        LIP,
      ],
    },
  ],
  cycle: [
    { segments: [{ label: "shaft", run: 70, card: card(-0.22) }] },
    { segments: [{ label: "shaft", run: 60, card: card(0.22) }] },
  ],
  // straight down into the pool
  finish: [PLUNGE],
});

/**
 * Bobsled: lean into every turn on the way in, so every turn drops. The lean
 * comes out of the turn as a dive, a chute carries the card down, and the
 * flatten levels off while leaning the other way for the next turn.
 *
 * Every turn is 90 degrees and opposite to the one before, so it zigzags off
 * on a diagonal, about 55 path units lower per turn. The last chute has no
 * flatten: it carries on down into the pool.
 */
const BOBSLED_BANK = 25;

const bank = (dir: 1 | -1): TunnelSegment => ({
  label: dir > 0 ? "bank right" : "bank left",
  yaw: 90 * dir,
  bend: 34,
});

/** level off out of a chute, leaning into a turn the `next` way */
const flatten = (next: 1 | -1): TunnelSegment => ({
  label: "flatten",
  pitch: BOBSLED_BANK,
  bend: 30,
  roll: BOBSLED_BANK * next,
});

const chute = (u: number, run = 55): TunnelSegment => ({
  label: "chute",
  run,
  card: card(u),
});

export const BOBSLED = growing({
  intro: [
    {
      // the lean builds over the run in, so it is all there when the turn starts
      segments: [
        {
          label: "run in",
          run: 76,
          roll: BOBSLED_BANK,
          card: card(0.22, 0.55),
        },
      ],
      // the only card that does not end on a dive: take the turn it leant into
      close: [bank(1)],
    },
    { segments: [bank(1), chute(-0.24)] },
  ],
  cycle: [
    { segments: [flatten(-1), bank(-1), chute(0.24)] },
    { segments: [flatten(1), bank(1), chute(-0.22)] },
    { segments: [flatten(-1), bank(-1), chute(0.2, 60)] },
    { segments: [flatten(1), bank(1), chute(-0.24)] },
  ],
  // no flatten: on down the last chute into the pool
  finish: [PLUNGE],
});

/**
 * Slalom: tip over once and never level out again. Each carve trades the dive
 * for a lean and the next carve trades it back, so the straights alternate
 * between a banked traverse and a dive down the fall line.
 *
 * The one rule: a traverse leans away from the carve before it, so the carve
 * after it has to go the other way. A dive can go either way. Right, left,
 * left, right keeps it snaking about the same heading instead of drifting off
 * to one side, and it repeats: the fourth carve leaves it on the fall line the
 * first one started from.
 *
 * A traverse is no way to meet the pool — level, and leaning — so a run of
 * works that ends on one takes the carve after it as well, back onto the fall
 * line.
 */
const SLALOM_DIVE = 24;

const carve = (dir: 1 | -1): TunnelSegment => ({
  label: dir > 0 ? "carve right" : "carve left",
  yaw: 90 * dir,
  bend: 36,
});

export const SLALOM = growing({
  intro: [
    {
      segments: [
        { label: "run in", run: 60, card: card(0.22, 0.55) },
        { label: "tip over", pitch: -SLALOM_DIVE, bend: 40 },
      ],
    },
  ],
  cycle: [
    {
      // leaning left now, so the next carve is left
      segments: [carve(1), { label: "traverse", run: 55, card: card(-0.24) }],
      close: [carve(-1)],
    },
    {
      segments: [carve(-1), { label: "fall line", run: 50, card: card(-0.22) }],
    },
    {
      // leaning right now, so the next carve is right
      segments: [carve(-1), { label: "traverse", run: 55, card: card(0.24) }],
      close: [carve(1)],
    },
    {
      segments: [carve(1), { label: "fall line", run: 50, card: card(0.2) }],
    },
  ],
  // on down the fall line into the pool
  finish: [PLUNGE],
});

/**
 * Spiral: the bobsled's turn, always to the right, so it corkscrews down —
 * a card on the run in and on every chute after it, then a turn and a half
 * more before the pool.
 *
 * A lap drops about 100 path units, which keeps the coils well clear of each
 * other however many there are. Tighten it (a smaller bank or shorter chutes)
 * and the development build warns once they come close.
 */
const SPIRAL_BANK = 18;

const SPIRAL_TURN: TunnelSegment = { label: "turn", yaw: 90, bend: 34 };
const SPIRAL_FLATTEN: TunnelSegment = {
  label: "flatten",
  pitch: SPIRAL_BANK,
  bend: 30,
  roll: SPIRAL_BANK,
};

export const SPIRAL = growing({
  intro: [
    {
      segments: [
        {
          label: "run in",
          run: 60,
          roll: SPIRAL_BANK,
          card: card(0.22, 0.55),
        },
      ],
    },
  ],
  cycle: [
    {
      segments: [
        SPIRAL_TURN,
        { label: "chute", run: 40, card: card(0.24, 0.6) },
        SPIRAL_FLATTEN,
      ],
    },
  ],
  finish: [
    SPIRAL_TURN,
    { label: "chute", run: 40 },
    SPIRAL_FLATTEN,
    SPIRAL_TURN,
    // out of the last turn and down into the pool
    PLUNGE,
  ],
});

/**
 * Gallery: straight on out of the throat, with the works hung on the walls as
 * posters, and on down the same straight into the pool. No turns, so the
 * camera never makes one: it flies down the middle of the tube, the posters
 * slide by on either side, and the far end of the tunnel stays in the middle
 * of the screen the whole way — which is where the work's name is written
 * (see ../scene/WorksPosters).
 *
 * Nothing about the posters is written here. Where they hang, how many cells
 * they take and how fast the straight is flown are the dials in ./posters, and
 * this builds the straight to fit them: long enough to hold the last one and
 * {@link POSTERS.after} cells more.
 *
 * The pace eases from the throat's into the straight's, and back out to the
 * plunge's over the cells past the last poster, so neither joint is a step.
 */

/** one cell of the wall's grid, in path units: the tube's round over its columns */
const GRID_CELL = (2 * Math.PI * WALL_TUBE) / RADIAL;

/** how many cells the pace takes to change from the throat's to the straight's */
const EASE_IN_CELLS = 8;

const THROAT = OPENING[1];
/** the throat's length: a quarter turn of its bend */
const THROAT_RUN = (Math.PI / 2) * (THROAT.bend ?? 20);

/**
 * Straights taking the pace from `from` to `to` over `run` path units. Eased
 * in speed, the pace's inverse, in a straight line — so it is the camera's
 * speed that changes evenly, not the scroll it costs.
 */
function ramp(
  label: string,
  run: number,
  from: number,
  to: number,
  steps = 6,
): TunnelSegment[] {
  if (run <= 0) return [];

  return Array.from({ length: steps }, (_, j) => {
    const k = (j + 0.5) / steps;
    const speed = 1 / from + (1 / to - 1 / from) * k;
    return { label, run: run / steps, pace: 1 / speed };
  });
}

/** how long a segment is, in path units, before it is compiled */
function runOf(seg: TunnelSegment) {
  const angle = seg.pitch || seg.yaw;
  return angle
    ? (seg.bend ?? 20) * Math.abs((angle * Math.PI) / 180)
    : (seg.run ?? 20);
}

/**
 * Hang each poster on whichever segment holds its middle, `s` path units down
 * the spine from its very start — the lead-in above the wall included, which
 * the compile puts in front of these. The flat wall has no `run` of its own
 * until the compile solves it, so it is taken at `wallRun`.
 */
function hang(
  segments: TunnelSegment[],
  posters: { s: number; card: TunnelCard }[],
  wallRun: number,
) {
  const out = segments.map((seg) => ({ ...seg }));
  const starts: number[] = [];
  let s = TUNNEL.overhang;

  out.forEach((seg, i) => {
    starts.push(s);
    s += i === 0 ? wallRun : runOf(seg);
  });

  for (const poster of posters) {
    let i = out.length - 1;
    while (i > 0 && starts[i] > poster.s) i--;

    const len = i === 0 ? wallRun : runOf(out[i]);
    const at = Math.min(1, Math.max(0, (poster.s - starts[i]) / len));
    const held = out[i].card === undefined ? [] : [out[i].card!].flat();

    out[i].card = [...held, { ...poster.card, at }];

    if (process.env.NODE_ENV !== "production" && i === 0) {
      console.warn(
        "[works tunnel] a poster is on the flat wall — start the posters past cell 2 (see ./posters)",
      );
    }
  }

  return out;
}

export const GALLERY: TunnelPreset = (count, compact) => {
  const places = posterLayout(count, RADIAL);

  // The rings are marched a cell at a time from the spine's start, which is a
  // lead-in above the wall's top. So the wall's top is not on a ring, and
  // "cell 0" is the ring nearest it; every cell after it is a ring on.
  const zero = Math.round(TUNNEL.overhang / GRID_CELL);
  const cellAt = (cell: number) => (zero + cell) * GRID_CELL;

  // Solved later from the handover (see tunnelPath); at the zero handover the
  // section runs with, the flat wall is exactly this long.
  const wallRun = HALF_FRAME / TUNNEL.scale;
  const curlEnd = TUNNEL.overhang + wallRun + THROAT_RUN;

  // Sized by the wide screens' posters only, so the floor's below `lg` never
  // move the plunge: the last of them may run a few cells into it, which is
  // straight too.
  const last = places
    .filter((p) => p.screens === "wide")
    .reduce((m, p) => Math.max(m, p.to), POSTERS.start);
  const run = Math.max(10 * GRID_CELL, cellAt(last + POSTERS.after) - curlEnd);

  const vhPerCell = compact ? POSTERS.vhPerCellCompact : POSTERS.vhPerCell;
  const pace = vhPerCell / (GRID_CELL * TUNNEL.vhPerUnit);
  const inRun = Math.min(EASE_IN_CELLS * GRID_CELL, run / 3);
  const outRun = Math.min(POSTERS.after * GRID_CELL, run / 3);

  const segments: TunnelSegment[] = [
    ...OPENING,
    ...ramp("ease in", inRun, THROAT.pace ?? 1, pace),
    { label: "gallery", run: run - inRun - outRun, pace },
    ...ramp("ease out", outRun, pace, PLUNGE.pace ?? 1),
    PLUNGE,
  ];

  return hang(
    segments,
    places.map((p) => ({
      // Its middle, and a hair past it: a poster an even number of cells long
      // has its middle on a ring, and the patch is snapped from the ring at or
      // before it (see ./geometry) — a rounding error short of that ring would
      // hang the whole poster a cell early.
      s: (cellAt(p.from) + cellAt(p.to)) / 2 + 0.01 * GRID_CELL,
      card: {
        u: p.u,
        w: p.w,
        h: p.h,
        work: p.work,
        image: p.image,
        stretch: p.stretch,
        screens: p.screens,
      },
    })),
    wallRun,
  );
};

/** Every preset, by name. */
export const TUNNEL_PRESETS = {
  SWITCHBACK,
  STAIRCASE,
  WELL,
  BOBSLED,
  SLALOM,
  SPIRAL,
  GALLERY,
} satisfies Record<string, TunnelPreset>;

/**
 * The one the section flies — change it to any name in {@link TUNNEL_PRESETS}.
 * Nothing else moves: the page height follows the new path's length.
 */
const SELECTED_PRESET: keyof typeof TUNNEL_PRESETS = "GALLERY";

/* ==========================================================================
   Where it sits in the world
   ========================================================================== */

/**
 * The spine's start, in world coordinates.
 *
 * Placed so that the far end of the lead-in — the first frame the camera
 * actually occupies — lands exactly on {@link ABOUT_POSE}. The lead-in falls
 * straight down, so the origin is `overhang` above that pose and on the same
 * x/z. The camera is therefore already where the rig had left it on the frame
 * the section takes over, and the handover has nothing to cross.
 */
export const TUNNEL_ORIGIN = new THREE.Vector3(
  ABOUT_POSE.position[0],
  ABOUT_POSE.position[1] + TUNNEL.overhang * TUNNEL.scale,
  ABOUT_POSE.position[2],
);

/* ==========================================================================
   The wall, as a lattice
   ========================================================================== */

/**
 * One cell of the wall, in world units.
 *
 * The strip is `2*PI*tube` across whatever the wrap is doing, and ./geometry
 * marches the rings by this same figure — which is what keeps the cells square.
 * So one number rules the wall in both directions.
 */
export function wallCell(columns: number) {
  return (2 * Math.PI * WALL_DEPTH) / columns;
}

/**
 * The world x of every column ruled on the flat wall, out to `reach` either
 * side of the crown, ascending.
 *
 * The wall is a great deal wider than the screen — half of it is
 * `PI * WALL_DEPTH` — so a caller that only wants the columns crossing its own
 * plane says how far that reaches.
 */
export function wallColumns(columns: number, reach: number) {
  const cell = wallCell(columns);
  const out: number[] = [];

  for (let j = 0; j <= columns; j++) {
    const x = (j - columns / 2) * cell;
    if (Math.abs(x) <= reach) out.push(x);
  }

  return out;
}

/**
 * The world y of every ring on the flat wall between two heights, descending.
 *
 * Read off the rings ./geometry actually builds rather than from a spacing of
 * its own: they start at the spine's origin and step down by a cell from there,
 * and above that origin there is no surface at all. Only meaningful while the
 * spine is still falling — which is the whole of the wall and a good deal more.
 */
export function wallRows(columns: number, from: number, to: number) {
  const cell = wallCell(columns);
  const top = TUNNEL_ORIGIN.y;
  const out: number[] = [];

  const first = Math.max(0, Math.ceil((top - to) / cell));
  const last = Math.floor((top - from) / cell);

  for (let i = first; i <= last; i++) out.push(top - i * cell);

  return out;
}

/* ==========================================================================
   Where the flight takes over
   ========================================================================== */

/**
 * How many whole cells the About section's grid rises across its exit: the
 * exit's lift snapped to the lattice. ../../About/scene/Scene lifts its grid by
 * exactly this, which is what keeps that grid on the wall's rings.
 */
export function aboutGridLiftCells() {
  return Math.round(ABOUT_EXIT_LIFT / wallCell(TUNNEL.radial));
}

/**
 * How many of those cells the flight takes over from the exit — and so how
 * many cells' worth of scroll sooner it starts.
 *
 * The exit is the About scene rising, and the scene rising is the same picture
 * as the camera falling, at exactly the speed the flight launches at (see
 * {@link launch}). So the flight can start before the exit has run out and do
 * the rest of the fall itself: the About scene stops where it is and the
 * camera carries on down. The one thing on screen that cares *when* is the
 * grid, which the wall takes over on that frame and so has to be on the wall's
 * lattice then — and the lattice repeats every cell, so the takeover can come
 * early by whole cells and nothing in between.
 *
 * Fewer than {@link aboutGridLiftCells}, which would start the flight before
 * the exit had begun. Each one is a third of a screen at today's figures, and
 * the first comes cheap: the flat wall is about a third of a screen of scroll
 * too, so with one the throat starts curling a couple of vh before where the
 * handover used to be, by which point the column has all but gone. Past one,
 * the camera starts moving forward into the throat while the About section's
 * head and title are still on screen.
 */
export const HANDOVER_EARLY_CELLS = 1;

/**
 * How far the Works section is pulled up over the About section's foot, in vh:
 * the scroll the About grid spends rising {@link HANDOVER_EARLY_CELLS}.
 */
export function worksOverlapVh() {
  return (100 * HANDOVER_EARLY_CELLS) / aboutGridLiftCells();
}

/* ==========================================================================
   The compiled path, once per number of works
   ========================================================================== */

/**
 * The selected preset's segments for `count` works.
 *
 * Asked for at least one card's worth, because every shape needs its first
 * straight — the curl opens onto it — and then any card for a work past the
 * count is taken off: the one it says it is for, or, for a card that does not
 * say, its place in the list. With no works that leaves the first straight
 * empty, and a preset that cannot grow leaves its spare straights empty. Empty
 * meaning *not there*: no patch is built for a card that is not on the path, so
 * nothing downstream has to know the CMS ran short.
 */
function segmentsFor(count: number, compact: boolean) {
  let k = 0;

  const segments = TUNNEL_PRESETS[SELECTED_PRESET](Math.max(1, count), compact);

  return segments.map((seg) => {
    // by label: some presets hand back copies of it (see `hang`)
    if (compact && seg.label === PLUNGE.label) {
      return { ...seg, run: PLUNGE_RUN_COMPACT };
    }
    if (seg.card === undefined) return seg;

    const kept = [seg.card].flat().filter((card) => (card.work ?? k++) < count);
    return { ...seg, card: kept.length > 0 ? kept : undefined };
  });
}

/** A compiled path, and the launch worked out for it — see {@link launchFor}. */
type Tunnel = { path: CompiledPath; launch: Launch };

/**
 * Keyed by how many works the tunnel was built for, and which side of `lg` it
 * is for (the plunge is longer below it — see {@link PLUNGE_RUN_COMPACT}). One
 * entry per side in practice — the count is whatever Prismic sent — and
 * another only if a preview changes it mid-session.
 */
const tunnels = new Map<string, Tunnel>();

/**
 * The segments compiled with the opening wall at `run` path units.
 *
 * The wall is the first segment by construction — it is the one the About
 * section shares, so it is where the flight opens — and its length is the only
 * thing about the shape this file decides rather than reads.
 */
function compileWall(segments: TunnelSegment[], run: number): Tunnel {
  const [wall, ...rest] = segments;

  const path = compile([{ ...wall, run }, ...rest], {
    scale: TUNNEL.scale,
    origin: TUNNEL_ORIGIN,
    overhang: TUNNEL.overhang,
    tail: TUNNEL.tail,
  });

  return { path, launch: launchFor(path) };
}

function tunnel(count: number, compact = false): Tunnel {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const key = `${n}:${compact}`;

  const hit = tunnels.get(key);
  if (hit) return hit;

  const segments = segmentsFor(n, compact);

  // ── How long the opening wall is ──────────────────────────────────────
  //
  // Solved, not authored — {@link TUNNEL.handoverVh} is the number it is in
  // service of. The wall has to hold the whole frame flat for as long as the
  // handover lasts, which is {@link HALF_FRAME} for what the foot of the
  // screen can see past the camera, plus however far the camera itself falls
  // in that time. And that fall is a question about the launch ease, which is
  // a question about the path — which is this. So it is asked of a trial path,
  // and then asked again of the answer.
  //
  // It converges at once, and three rounds is already generous. The wall is a
  // couple of percent of the flight's weight, so its own length barely moves
  // the section's height or the speed the ease has reached by the end of the
  // handover; what is being iterated is a fall of a few dozen units taken at
  // the slowest the flight ever goes.
  //
  // Nothing longer than it needs, either, and that is the half worth having:
  // the curl reaches the foot of the screen on the exact frame the handover
  // runs out, rather than after a stretch of flat wall nobody asked for.
  const want = Math.max(0, TUNNEL.handoverVh);
  let t = compileWall(segments, HALF_FRAME / TUNNEL.scale);

  for (let i = 0; i < 3; i++) {
    const fall =
      distanceOn(t, want / Math.max(1, sectionVhOf(t) - 100)) - t.path.travelA;

    t = compileWall(segments, (HALF_FRAME + fall) / TUNNEL.scale);
  }

  tunnels.set(key, t);

  if (process.env.NODE_ENV !== "production") warnAbout(t, n, want);

  return t;
}

/** What the development build says about a freshly compiled tunnel. */
function warnAbout(t: Tunnel, count: number, want: number) {
  const { path } = t;

  for (const w of path.warn.concat(proximityWarnings(path))) {
    console.warn(`[works tunnel] ${w}`);
  }

  // Only a preset that cannot grow runs out of slots — see {@link fixed}.
  const room = new Set(path.cards.map((card) => card.work)).size;
  if (room < count) {
    console.warn(
      `[works tunnel] Prismic has ${count} works and ${SELECTED_PRESET} has room for ${room} — the rest are not shown. Pick a preset that grows.`,
    );
  }

  // The solve should land the handover on the knob exactly, so a miss means
  // the preset has done something it does not know about — a first segment
  // that is not the flat wall, most likely. Worth saying out loud: what is
  // downstream of it is the About section handing its grid to a surface that
  // has already moved, and nothing over there can see that from where it sits.
  const got = handoverOf(t);

  if (Math.abs(got - want) > 0.5) {
    console.warn(
      `[works tunnel] asked for a ${want}vh handover, the opening wall carries ${got.toFixed(1)}vh of one — is the first segment still the flat wall?`,
    );
  }

  // And the other end of it, which the wall cannot see: the About section's
  // grid runs out before the wall does. See {@link HANDOVER_LIMIT_VH}.
  if (want > HANDOVER_LIMIT_VH) {
    console.warn(
      `[works tunnel] a ${want}vh handover outlives the About section's own grid — past about ${HANDOVER_LIMIT_VH}vh the bottom ends of its verticals rise into frame while it is still being drawn`,
    );
  }
}

/**
 * The path every part of the section reads, for `count` works: the geometry
 * builder, the flight, the cards, the HUD, and the slice that sizes the page
 * off its weight.
 *
 * Compiled once per count and kept, rather than in a hook, for ../scene/
 * posterDom's reason — there is only ever one Works section, and the compile
 * has to happen before React renders anything so the section's own height can
 * be a function of it. The count is the one input that comes from outside: it
 * is how many works Prismic sent, and everything that asks for the path asks
 * with it.
 */
export function tunnelPath(count: number, compact = false): CompiledPath {
  return tunnel(count, compact).path;
}

/* ==========================================================================
   The launch
   ========================================================================== */

/**
 * The flight cannot start at flying speed.
 *
 * The wall is the About section's grid — see {@link WALL_Z} — and that grid is
 * already moving when the flight takes it over: the section rises
 * {@link ABOUT_EXIT_LIFT} over its last screen of scroll. Handing the same
 * surface to a camera that falls thirteen times faster the moment it arrives is
 * a change of pace in a thing that has not changed, and it reads as two
 * backgrounds rather than one.
 *
 * So the section's scroll is not linear in the path's weight. It opens at the
 * speed the exit ends on and eases up to the flight's own across the flat wall,
 * reaching it exactly as the wall starts to curl. The three numbers here are
 * that ease, and every one of them is worked out rather than typed, because
 * every input to them lives somewhere else: the exit's lift, the pace the
 * preset opens at, and how much of the path is flat.
 */
type Launch = {
  /** the opening speed, as a fraction of the flight's nominal */
  slow: number;
  /** how much of the section's scroll the ease takes, as a fraction */
  span: number;
  /**
   * What the ease costs, as a divisor on the section's height.
   *
   * The scroll a slow opening eats has to come from somewhere. Taking it out of
   * the rest of the flight would speed that up to pay for it, so the page grows
   * instead and everything past the wall runs at exactly the pace it was
   * authored at.
   */
  cost: number;
  /**
   * The paced launch's ease, sampled — see {@link throatLaunchFor}. Section
   * progress at each sample, and the share of the flight's weight there. When
   * it is set, `slow` and `span` are not read.
   */
  table?: { p: Float64Array; x: Float64Array };
};

function launchFor(path: CompiledPath): Launch {
  const total = path.weightB - path.weightA;

  // How much of the flight is spent on the flat wall: everything up to the
  // first segment that starts to curl. That is where the ease has to be done,
  // because it is where the surface stops being the one the About section was
  // composed against.
  const curl = path.segs.find((seg) => seg.wrap1 > seg.wrap0);
  const flat = Math.min(
    0.9,
    Math.max(0, ((curl ? curl.w0 : path.weight) - path.weightA) / total),
  );

  // The opening speed the flight would have without any of this, in world units
  // per vh: one vh is `scale / vhPerUnit` of weight, and how much distance that
  // buys depends on the pace the path opens at. Differenced off the path rather
  // than read off the preset, so it stays true of whatever segment is first.
  const dw = total * 1e-6;
  const nominal =
    ((distanceOf(path, path.weightA + dw) - path.travelA) / dw) *
    (TUNNEL.scale / TUNNEL.vhPerUnit);

  const slow = Math.min(1, ABOUT_EXIT_LIFT / 100 / nominal);

  // and the span that lands the end of the ease on the end of the wall: the
  // solution of `launchEase(span) === flat`
  const span = flat > 0 ? (2 * flat) / (1 + slow + flat * (1 - slow)) : 0;

  return { slow, span, cost: 1 - ((1 - slow) * span) / 2 };
}

/**
 * The share of the flight's weight covered at a scroll progress of 0..1.
 *
 * A smoothstep on *speed* rather than on position — the multiplier runs from
 * `slow` up to 1 over the first `span` of the section and stays there — and
 * this is its integral, normalised so that full scroll is still the whole
 * flight. Closed form, and it can be: the section asks for a distance from a
 * progress and never the other way round, so there is nothing to invert.
 */
function launchEase({ slow, span, cost, table }: Launch, p: number) {
  if (table) return sampled(table.p, table.x, p);
  if (span <= 0) return p;

  if (p >= span) return ((span * (1 + slow)) / 2 + p - span) / cost;

  const u = p / span;
  return (
    (slow * p + (1 - slow) * span * (u * u * u - (u * u * u * u) / 2)) / cost
  );
}

/** `ys` at `v` along the increasing `xs`, linearly between samples */
function sampled(xs: Float64Array, ys: Float64Array, v: number) {
  const n = xs.length - 1;
  if (v <= xs[0]) return ys[0];
  if (v >= xs[n]) return ys[n];

  let lo = 0;
  let hi = n;

  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= v) lo = mid;
    else hi = mid;
  }

  const t = (v - xs[lo]) / Math.max(1e-12, xs[hi] - xs[lo]);
  return ys[lo] + (ys[hi] - ys[lo]) * t;
}

/* --------------------------------------------------------------------------
   The paced launch, below `lg`
   -------------------------------------------------------------------------- */

/**
 * Below `lg` the About column is still on screen when the flight takes over —
 * the stats ride up over the throat (see `FOOT_PULL_SM` in
 * ../../About/scene/AboutContent) — and the column goes at the page's pace: one
 * screen per screen of scroll. The ordinary launch reaches the flight's own
 * pace by the curl, and on the crown that is a couple of screens per screen, so
 * the wall title shot up past type that was barely moving.
 *
 * So below `lg` the launch has a second stage. From the exit's speed it eases
 * up across the flat wall to {@link THROAT_PACE}, a speed near the page's own
 * and measured on the crown, holds that over the throat until the title has
 * gone off the top, and only then eases up to the flight's own pace. The
 * scroll the hold spends comes out of the page, as the first stage's does:
 * everything past the throat still runs at exactly the pace it was authored at.
 *
 * On the crown rather than the spine because the crown is what is on screen,
 * and the throat's bend puts it on the inside of the turn — a stretch of spine
 * buys about 0.6 of it there (see ./titleSheet). A hold on the spine would
 * speed up and slow down over the bend; on the crown it is steady.
 */

/**
 * The hold's speed on the crown, in screens per screen of scroll. At 1 the
 * title rises exactly with the About column; higher gets through the opening
 * in less scroll, with the title outrunning the column by that much.
 */
const THROAT_PACE = 1.25;

/**
 * Crown arc past the curl over which the pace is held — the wall title's
 * reach, `WAKE_END` in ../scene/WorksTitle, plus half a frame for the screen
 * centre to get there, so the last of the column has gone off the top before
 * the flight picks up.
 */
const THROAT_HOLD = 1500 + HALF_FRAME;

/** crown arc the pick-up after it takes, in world units — two screens */
const THROAT_RAMP = 4 * HALF_FRAME;

/** samples of the paced ease, over the whole flight */
const THROAT_SAMPLES = 4096;

const smooth = (u: number) => {
  const v = u < 0 ? 0 : u > 1 ? 1 : u;
  return v * v * (3 - 2 * v);
};

function throatLaunchFor(path: CompiledPath): Launch {
  const curl = path.segs.find((seg) => seg.wrap1 > seg.wrap0);
  if (!curl) return launchFor(path);

  const total = path.weightB - path.weightA;
  const N = THROAT_SAMPLES;

  // spine distance at every sample of the flight's weight
  const x = new Float64Array(N + 1);
  const s = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) {
    x[i] = i / N;
    s[i] = distanceOf(path, path.weightA + total * x[i]);
  }

  // the crown, from the top of the flight to well past the pick-up: the bend
  // buys no less than about half its spine in crown, so three times over is
  // ample
  const crownEnd = Math.min(
    path.total,
    curl.s0 + 3 * (THROAT_HOLD + THROAT_RAMP),
  );
  const crown = crownTable(path, path.travelA, crownEnd, curl.s0, 2048);
  const crownAt = (v: number) => sampled(crown.s, crown.L, v);

  // The camera's crown position runs half a frame above the foot of the
  // screen, which is what the curl is measured from: so the hold ends with the
  // camera at THROAT_HOLD and the pick-up a ramp after that.
  const holdEnd = THROAT_HOLD;
  const rampEnd = THROAT_HOLD + THROAT_RAMP;
  const flatEnd = (curl.w0 - path.weightA) / total;

  // speeds as weight per vh
  const nominal = TUNNEL.scale / TUNNEL.vhPerUnit;
  const exit = ABOUT_EXIT_LIFT / 100;
  const page = (THROAT_PACE * 2 * HALF_FRAME) / 100;

  const vh = new Float64Array(N + 1);

  for (let i = 1; i <= N; i++) {
    const dw = (x[i] - x[i - 1]) * total;
    const ds = s[i] - s[i - 1];
    const sMid = (s[i] + s[i - 1]) / 2;
    const dL = crownAt(s[i]) - crownAt(s[i - 1]);
    const L = crownAt(sMid);

    // each stage's speed in weight per vh at this sample: the exit's and the
    // page's are distances per vh, the spine's and the crown's respectively
    const atExit = ds > 0 ? (exit * dw) / ds : nominal;
    const atPage = dL > 1e-9 ? (page * dw) / dL : nominal;

    let r: number;
    const xm = (x[i] + x[i - 1]) / 2;

    if (xm < flatEnd) {
      r = atExit + (atPage - atExit) * smooth(xm / Math.max(1e-9, flatEnd));
    } else if (L < holdEnd) {
      r = atPage;
    } else {
      r =
        atPage +
        (nominal - atPage) * smooth((L - holdEnd) / (rampEnd - holdEnd));
    }

    // never faster than the flight was authored at
    vh[i] = vh[i - 1] + dw / Math.min(nominal, Math.max(1e-9, r));
  }

  const flightVh = vh[N];
  const p = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) p[i] = vh[i] / flightVh;

  // `cost` is a divisor on the flight's nominal length — see `sectionVhOf`
  const travel = total / path.scale;
  const cost = (travel * TUNNEL.vhPerUnit) / flightVh;

  return { slow: 0, span: 0, cost, table: { p, x } };
}

/** The tunnel with the launch its pace asks for — see {@link throatLaunchFor}. */
const pacedTunnels = new Map<number, Tunnel>();

function paced(count: number, compact: boolean): Tunnel {
  const t = tunnel(count, compact);
  if (!compact) return t;

  // The path is the ordinary one: its opening wall is solved off the ordinary
  // launch, and the two launches open identically, so it is the same wall —
  // exactly, at a zero handover; to within the first few vh of the ease above
  // that.
  const hit = pacedTunnels.get(count);
  if (hit?.path === t.path) return hit;

  const out = { path: t.path, launch: throatLaunchFor(t.path) };
  pacedTunnels.set(count, out);
  return out;
}

function distanceOn(t: Tunnel, progress: number) {
  const p = progress < 0 ? 0 : progress > 1 ? 1 : progress;

  return distanceAtProgress(t.path, launchEase(t.launch, p));
}

/**
 * Where along the spine a scroll progress of 0..1 puts the camera, in the
 * tunnel built for `count` works. `compact` is below `lg` — see
 * {@link throatLaunchFor}.
 */
export function flightDistance(
  count: number,
  progress: number,
  compact = false,
) {
  return distanceOn(paced(count, compact), progress);
}

function sectionVhOf(t: Tunnel) {
  const travel = (t.path.weightB - t.path.weightA) / t.path.scale;

  return Math.round(100 + (travel * TUNNEL.vhPerUnit) / t.launch.cost);
}

/**
 * How tall the section is, in `vh`, for `count` works.
 *
 * A screen for the tunnel to be seen through, plus the flight's own weight at
 * {@link TUNNEL.vhPerUnit}, plus what {@link launchFor} spends getting up to
 * speed. Derived rather than typed so that neither editing the preset nor
 * adding a work in Prismic can silently change the pace of the whole thing: a
 * longer tunnel takes more page, exactly as much more as it added.
 */
export function worksSectionVh(count: number, compact = false) {
  return sectionVhOf(paced(count, compact));
}

/**
 * The most of a handover the *other* section can actually back up, in vh.
 *
 * A warning threshold and deliberately not a cap: {@link TUNNEL.handoverVh} is
 * a knob and a knob that quietly disobeys is worse than one that lets you see
 * what you asked for. Past this you can, and the picture tells you why.
 *
 * What runs out is not the wall — the wall is solved to fit — but the plane the
 * About section rules its copy of the grid on. That grid is 2000 units tall and
 * the wall is not: on the frame the flight starts, the bottom ends of its
 * verticals are only about 175 units below the fold at the corners of a wide
 * window, and the camera is falling into them at somewhere between five and
 * thirteen units a vh. Twenty of those is about 165 units, which still clears.
 * Cross it and the handover ends as a row of stubs sweeping up the screen,
 * which is a worse seam than the one it exists to hide.
 *
 * Quoted against the *fall* and not against a speed, which is the correction
 * this figure needed once: the launch is an ease, so the wall is moving half as
 * fast again at the end of the window as at its start.
 */
const HANDOVER_LIMIT_VH = 20;

/**
 * Where the flat wall stops filling the frame, as a distance along the spine.
 *
 * Not where the *camera* reaches the curl: the foot of the screen sees
 * {@link HALF_FRAME} further down the wall than the camera does, so it gets
 * there first. That half frame is the whole of the difference between this and
 * the curl's own start, and it is why the wall's length is solved from a
 * handover rather than typed — see {@link tunnelPath}.
 *
 * Infinity for a preset that never curls, which is flat for all of it.
 */
function flatWallEnd(path: CompiledPath) {
  const curl = path.segs.find((seg) => seg.wrap1 > seg.wrap0);
  if (!curl) return Infinity;

  return curl.s0 - HALF_FRAME;
}

function handoverOf(t: Tunnel) {
  const want = Math.max(0, TUNNEL.handoverVh);
  const s = flatWallEnd(t.path);

  if (s === Infinity) return want;
  if (s <= t.path.travelA) return 0;

  // The ease is only ever asked forwards — see {@link launchEase}, which is
  // closed form for exactly that reason — so this reads it the same way and
  // bisects instead. Forty halvings of a monotone function, asked once.
  let lo = 0;
  let hi = 1;

  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (distanceOn(t, mid) < s) lo = mid;
    else hi = mid;
  }

  return Math.min(want, lo * (sectionVhOf(t) - 100));
}

/**
 * How long the About section's copy of the wall stays true, in vh of the
 * flight — and so how long the two sections have to cross one grid into the
 * other.
 *
 * {@link TUNNEL.handoverVh} is what that wants to be and the wall is solved to
 * carry exactly it, so this is in practice the knob read back off the geometry
 * rather than a second opinion about it. Read back rather than simply returned,
 * because reading it back is the one place the two can disagree:
 * ../../About/scene/Scene draws its grid — and the black plane behind it — on
 * the flat plane at {@link WALL_Z}, and both stop being the wall the moment any
 * part of the frame is showing surface that has begun to turn.
 *
 * One figure and not two, because both halves of the fade are run off it:
 * ../scene/Scene brings the tunnel's own grid up over exactly this window as
 * the About section takes its copy out. Split them and the middle of the
 * handover is a brightness step, which is the thing being hidden. The About
 * section gets it through ../scene/worksScroll, which the slice publishes it
 * to — it has no way to know how many works there are.
 *
 * Zero is a real answer and a reachable one, {@link TUNNEL.handoverVh} being
 * allowed to be zero. There is no window to spend then, only the one frame on
 * which the two lattices coincide exactly — so the swap happens on that.
 */
export function wallHandoverVh(count: number, compact = false) {
  return handoverOf(paced(count, compact));
}

/* ==========================================================================
   Under the water
   ========================================================================== */

/**
 * How far under counts as under: the wash has the whole frame by here. Its
 * alpha is the submersion, so what is behind it adds under a thousandth to
 * any pixel, and ../scene/Scene stops drawing the tunnel.
 */
export const WASH_FULL = 0.999;

const washes = new Map<string, number>();

/**
 * How much of the section's scroll is spent fully under water, in vh: from
 * the frame the wash has the whole screen to the end of the flight.
 *
 * Nothing on screen moves over that stretch. The wash is drawn in screen space
 * (see ../scene/Scene), so the camera's last run down the tube shows nothing.
 * So the section leaves it off (../index): its scroll ends on the frame the
 * wash is whole, and the Contact slice, laid over its last screen, is in place
 * on that frame (../../Contact).
 *
 * Zero for a path with no pool, where there is nothing to be under.
 */
export function washVh(count: number, compact = false) {
  const t = paced(count, compact);
  const key = `${count}:${compact}`;

  const hit = washes.get(key);
  if (hit !== undefined) return hit;

  const { pool, scale } = t.path;
  let vh = 0;

  if (pool != null) {
    // submersion only rises along the flight, so bisect for where it is whole
    const under = (p: number) => submersion(pool - distanceOn(t, p), scale);
    let lo = 0;
    let hi = 1;

    if (under(hi) >= WASH_FULL) {
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (under(mid) < WASH_FULL) lo = mid;
        else hi = mid;
      }
      vh = (1 - hi) * (sectionVhOf(t) - 100);
    }
  }

  washes.set(key, vh);
  return vh;
}

/* ==========================================================================
   When a poster is presented
   ========================================================================== */

const moments = new Map<number, number[]>();
const spans = new Map<number, number[]>();

/**
 * Where the camera is when each work counts as presented — {@link
 * POSTERS.view} cells short of the middle of its first poster, the one on the
 * wall — as distances along the spine, in work order. It is where the work is
 * best seen: where the HUD's tick for it sits and where clicking that tick
 * lands. Its second picture is hung to be in view then too (see ./posters).
 *
 * Read off the cards rather than off the drawn patches, which snap to the
 * rings. On the gallery the two agree to a hair, by construction.
 */
export function posterMoments(count: number): number[] {
  const hit = moments.get(count);
  if (hit) return hit;

  const path = tunnelPath(count);
  const cell = wallCell(TUNNEL.radial);
  const out = path.cards
    .filter((card) => card.image === 0 && card.screens !== "compact")
    .sort((a, b) => a.work - b.work)
    .map((card) => card.s - POSTERS.view * cell);

  moments.set(count, out);
  return out;
}

/**
 * Which work is up, as the stretch of the flight each one has: `n + 1`
 * distances along the spine, poster `i` up from the `i`th to the next. Each
 * hands over to the next halfway between their two moments — about where it
 * goes off the side of the screen — and the first comes up, and the last goes,
 * half a step either side of its own.
 *
 * What the name in the middle of the tunnel says, and what the HUD counts:
 * the two always agree.
 */
export function posterSpans(count: number): number[] {
  const hit = spans.get(count);
  if (hit) return hit;

  const m = posterMoments(count);
  const cell = wallCell(TUNNEL.radial);

  // the mean step between two, or for a gallery of one, a poster and a gap
  const step =
    m.length > 1
      ? (m[m.length - 1] - m[0]) / (m.length - 1)
      : ((POSTER_SLOTS[0]?.along ?? 8) + POSTERS.gap) * cell;

  const out =
    m.length === 0
      ? []
      : [
          m[0] - step / 2,
          ...m.map((at, i) =>
            i + 1 < m.length ? (at + m[i + 1]) / 2 : at + step / 2,
          ),
        ];

  spans.set(count, out);
  return out;
}
