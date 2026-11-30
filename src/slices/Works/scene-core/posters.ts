/**
 * The posters: one per work, hung on the walls of the gallery — the straight
 * the tunnel runs on after the throat (see `GALLERY` in ./presets).
 *
 * These are the dials. Everything is counted in cells of the wall's grid,
 * because that is what the posters are made of: a poster takes a whole number
 * of cells and snaps to their lines, so its image fills exactly the squares it
 * covers.
 *
 * Along the tunnel, cells are counted from the top of the flat wall, where the
 * camera takes the About section's grid over (cell 0). The wall is flat for
 * the first two or so, curls into the tube over the next twenty-four, and the
 * tube is straight from about cell 26 on. A poster can go on the curl too — it
 * follows the surface — but not on the flat wall.
 *
 * Round the tube there are 37 cells (see `TUNNEL.radial`), so a side wall from
 * the crown's shoulder to the floor's is about 9 cells high.
 *
 * The section's height follows all of it: move a poster further down the
 * tunnel, or space them out, and the page grows to fly the extra cells at
 * {@link POSTERS.vhPerCell}.
 */

export type PosterSide = "left" | "right" | "ceiling" | "floor";

export type PosterSlot = {
  /** the wall it hangs on */
  side: PosterSide;
  /** cells along the tunnel — on a wall, the poster's width */
  along: number;
  /** cells round the tube — on a wall, the poster's height */
  around: number;
  /**
   * Cells up the wall from its middle, or down if negative. On the ceiling or
   * the floor, cells towards the right wall.
   */
  lift?: number;
  /**
   * Empty cells along the tunnel between the poster before and this one, in
   * place of {@link POSTERS.gap}. Negative overlaps them, which is only worth
   * doing on opposite walls: minus the `along` of the one before hangs this
   * one level with it, across the tunnel.
   */
  gap?: number;
};

export const POSTERS = {
  /**
   * The cell along the tunnel where the first poster's near edge is.
   *
   * It is presented (see `view`) `view` cells short of its middle, and that
   * is worth keeping past the curl's end at cell 26: before it, the tube ahead
   * is still bending, so the far end of the tunnel — and the name written on
   * it — are not yet in the middle of the screen. With `view` 16 and posters
   * 8 long, that is a start of 38 or more.
   */
  start: 42,
  /** empty cells along the tunnel between one poster and the next */
  gap: 8,
  /**
   * Scroll per cell along the gallery, in vh. The speed of the whole
   * stretch: 6 flies a poster and its gap (12 cells) in 72vh.
   */
  vhPerCell: 6,
  /**
   * How far ahead of the camera a poster is when it counts as presented, in
   * cells to its middle: its name takes the middle of the tunnel, its HUD
   * tick lights and the counter turns over, and clicking the tick lands here.
   *
   * At 16, a wall poster eight cells long is as big as it gets while all of
   * it is still on a desktop screen: its near edge about a sixth of the way
   * in from the side.
   */
  view: 14,
  /**
   * Cells of straight past the last poster's far edge, before the plunge. The
   * pace eases from the gallery's to the plunge's over them.
   */
  after: 0,
};

/**
 * Where each poster hangs and how big it is, in turn: the first work gets the
 * first slot, the second the second, and the list starts over when there are
 * more works than slots.
 *
 * On a wall the image stands upright, its top towards the ceiling. On the
 * ceiling or the floor its top points down the tunnel, so it reads as it comes
 * towards you.
 */
export const POSTER_SLOTS: readonly PosterSlot[] = [
  { side: "left", along: 10, around: 7 },
  { side: "right", along: 10, around: 7 },
];

/** a poster laid out: where it is along the tunnel, round it, and its size */
export type PosterPlace = {
  /** cells from the top of the wall to its near and far edges */
  from: number;
  to: number;
  /** where round the tube its middle is: 0 the crown, +/-0.5 the floor */
  u: number;
  /** cells round the tube, and along it */
  w: number;
  h: number;
};

/** where round the tube a slot's middle sits, as ./path's `u` */
function slotU(slot: PosterSlot, columns: number) {
  const lift = (slot.lift ?? 0) / columns;

  const u =
    slot.side === "right"
      ? 0.25 - lift
      : slot.side === "left"
        ? -0.25 + lift
        : slot.side === "ceiling"
          ? lift
          : 0.5 - lift;

  // back into -0.5..0.5, for a floor poster lifted to the left
  return u > 0.5 ? u - 1 : u < -0.5 ? u + 1 : u;
}

/**
 * The posters for `count` works, in work order, on a tube ruled into
 * `columns` cells round. Each one starts where the one before it ended plus
 * its gap — but never before the one before it started, so the works keep
 * their order along the tunnel.
 */
export function posterLayout(count: number, columns: number): PosterPlace[] {
  const out: PosterPlace[] = [];
  if (POSTER_SLOTS.length === 0) return out;

  let end = POSTERS.start;
  let prevFrom = POSTERS.start;

  for (let i = 0; i < count; i++) {
    const slot = POSTER_SLOTS[i % POSTER_SLOTS.length];
    const along = Math.max(1, Math.round(slot.along));
    const around = Math.max(1, Math.round(slot.around));

    const from =
      i === 0
        ? POSTERS.start
        : Math.max(prevFrom, end + Math.round(slot.gap ?? POSTERS.gap));

    out.push({
      from,
      to: from + along,
      u: slotU(slot, columns),
      w: around,
      h: along,
    });

    prevFrom = from;
    end = Math.max(end, from + along);
  }

  return out;
}
