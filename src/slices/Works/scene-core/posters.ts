/**
 * The posters: two per work, hung in the gallery — the straight the tunnel
 * runs on after the throat (see `GALLERY` in ./presets). The work's first
 * picture goes on a side wall, and its second overhead or underfoot, on the
 * ceiling or the floor a little further on.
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
 * the crown's shoulder to the floor's is about 9 cells high, and so is the
 * ceiling or the floor from one shoulder to the other.
 *
 * The section's height follows all of it: move a poster further down the
 * tunnel, or space them out, and the page grows to fly the extra cells at
 * {@link POSTERS.vhPerCell}, or {@link POSTERS.vhPerCellCompact} below `lg`.
 *
 * ── What the camera can see ───────────────────────────────────────────────
 *
 * It flies down the middle of the tube with a 40° field of view, so how far
 * ahead a poster has to be to be all on screen depends on which wall it is on
 * and on the screen's shape:
 *
 *  - On the ceiling or the floor, about 16 cells ahead, whatever the screen.
 *    Nearer than that its near end is off the top or the bottom.
 *  - On a side wall, about 10 cells ahead on a 16:10 desktop, and about 35 on
 *    a phone held upright — there a wall poster is mostly a sliver at the
 *    edge, and the ceiling and the floor are what is seen.
 *
 * Which is why a work's second picture hangs *past* its first: it is all in
 * view, top or bottom, at the moment the first is presented (see `view`), and
 * gone off the edge about when the next work's name comes up.
 */

export type PosterSide = "left" | "right" | "ceiling" | "floor";

export type PosterSlot = {
  /** the wall it hangs on */
  side: "left" | "right";
  /** cells along the tunnel — the poster's width */
  along: number;
  /** cells round the tube — the poster's height */
  around: number;
  /** cells up the wall from its middle, or down if negative */
  lift?: number;
  /**
   * Empty cells along the tunnel between the wall poster before and this one,
   * in place of {@link POSTERS.gap}.
   */
  gap?: number;
  /** the work's second picture, on the ceiling or the floor */
  second?: SecondSlot;
};

export type SecondSlot = {
  side: "ceiling" | "floor";
  /** cells along the tunnel — the picture's height, as it is seen */
  along: number;
  /** cells round the tube — its width */
  around: number;
  /**
   * Cells towards the right wall from the middle of the ceiling or the floor,
   * or towards the left if negative. Keep it within three: past about 30°
   * round from the middle, the picture counts as on a wall and stands up the
   * way a wall's does.
   */
  lift?: number;
  /**
   * Cells from the middle of the work's wall poster to this one's near edge,
   * in place of {@link POSTERS.ahead}.
   */
  ahead?: number;
  /** in place of {@link POSTERS.stretch} */
  stretch?: number;
};

export const POSTERS = {
  /**
   * The cell along the tunnel where the first poster's near edge is.
   *
   * It is presented (see `view`) `view` cells short of its middle, and that
   * is worth keeping past the curl's end at cell 26: before it, the tube ahead
   * is still bending, so the far end of the tunnel — and the name written on
   * it — are not yet in the middle of the screen. With `view` 14 and posters
   * 10 long, that is a start of 35 or more.
   */
  start: 42,
  /** empty cells along the tunnel between one wall poster and the next */
  gap: 8,
  /**
   * Scroll per cell along the gallery, in vh, from `lg` up. The speed of the
   * whole stretch: 6 flies a poster and its gap (18 cells) in 108vh.
   */
  vhPerCell: 6,
  /**
   * The same below `lg`, where a swipe moves the page less than a wheel does.
   * Lower is faster. The opening before the gallery has its own dial there:
   * `THROAT_PACE` in ./presets.
   */
  vhPerCellCompact: 3,
  /**
   * How far ahead of the camera a wall poster is when it counts as presented,
   * in cells to its middle: its name takes the middle of the tunnel, its HUD
   * tick lights and the counter turns over, and clicking the tick lands here.
   */
  view: 14,
  /**
   * Cells of straight past the last poster's far edge, before the plunge. The
   * pace eases from the gallery's to the plunge's over them.
   */
  after: 0,
  /**
   * The second pictures': cells from the middle of their wall poster to their
   * own near edge. At 3, with `view` 14, a second picture's near edge is 17
   * cells ahead when its work is presented — all of it on screen, a cell
   * clear of the edge.
   */
  ahead: 3,
  /**
   * How far the second pictures are drawn out along the tunnel. Seen from the
   * middle of the tube, a picture on the ceiling or the floor at the moment
   * its work is presented looks about a third of its height; drawn twice its
   * length, it reads as a picture laid flat, not a smear. 1 is true to shape.
   */
  stretch: 2,
};

/**
 * Below `lg`, where a wall poster is a sliver at the edge of an upright
 * screen: one poster per work, its first picture, laid on the floor down the
 * middle and in colour, in place of the wall poster and the second picture.
 * The works are presented at the same places along the tunnel (see `view`), so
 * the names and the HUD go by the same posters on every screen. Only the scroll
 * between them differs (see {@link POSTERS.vhPerCellCompact}).
 */
export const FLOOR_POSTERS = {
  /** cells along the tunnel — the picture's height, as it is seen */
  along: 12,
  /**
   * Cells round the tube — its width. An upright phone sees about six cells
   * of floor across where the poster's near edge is (see `ahead`).
   */
  around: 8,
  /**
   * Cells from the middle of the work's wall poster, as it hangs on a wide
   * screen, to this one's near edge. At 3, with `view` 14, the near edge is
   * 17 cells ahead when its work is presented — clear of the screen's bottom.
   */
  ahead: 3,
  /** as {@link POSTERS.stretch} */
  stretch: 2,
};

/**
 * Where each work's posters hang and how big they are, in turn: the first work
 * gets the first slot, the second the second, and the list starts over when
 * there are more works than slots.
 *
 * On a wall the image stands upright, its top towards the ceiling. On the
 * ceiling or the floor its top points down the tunnel as it is seen coming —
 * away on the floor, back towards you on the ceiling — so it is the right way
 * up on the screen either way.
 *
 * Varied on purpose, so the gallery is not a metronome: high and low on the
 * walls, the side changing every other work rather than every one, and each
 * work's second picture across the tube from its first — and smaller than
 * it, about half its cells, so the wall poster stays the work's main image.
 */
export const POSTER_SLOTS: readonly PosterSlot[] = [
  {
    side: "left",
    along: 10,
    around: 7,
    lift: 1.5,
    second: { side: "floor", along: 7, around: 5, lift: 2 },
  },
  {
    side: "right",
    along: 9,
    around: 8,
    lift: -1,
    gap: 15,
    second: { side: "ceiling", along: 8, around: 6, ahead: 0, lift: -1.5 },
  },
  {
    side: "right",
    along: 11,
    around: 6,
    lift: 2,
    gap: 13,
    second: { side: "floor", along: 6, around: 5, lift: -1.5, ahead: 4 },
  },
  {
    side: "left",
    along: 9,
    around: 7,
    lift: -1.5,
    gap: 12,
    second: { side: "ceiling", along: 7, around: 6, ahead: 0, lift: 1.5 },
  },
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
  /** the work it shows, and which of its pictures: 0 the wall's, 1 the second */
  work: number;
  image: number;
  /** how many times its length the picture is drawn along the tunnel */
  stretch: number;
  /** wide screens' posters, or the floor's below `lg` — see {@link FLOOR_POSTERS} */
  screens: "wide" | "compact";
};

/** where round the tube a slot's middle sits, as ./path's `u` */
function slotU(side: PosterSide, lift: number, columns: number) {
  const k = lift / columns;

  const u =
    side === "right"
      ? 0.25 - k
      : side === "left"
        ? -0.25 + k
        : side === "ceiling"
          ? k
          : 0.5 - k;

  // back into -0.5..0.5, for a floor poster lifted to the left
  return u > 0.5 ? u - 1 : u < -0.5 ? u + 1 : u;
}

/**
 * The posters for `count` works, on a tube ruled into `columns` cells round:
 * each work's wall poster, then its second, then — for below `lg` — every
 * work's floor poster (see {@link FLOOR_POSTERS}). Each wall poster starts where the
 * one before it ended plus its gap — but never before the one before it
 * started, so the works keep their order along the tunnel. A second picture
 * hangs off its own wall poster, and does not move the next.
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
      u: slotU(slot.side, slot.lift ?? 0, columns),
      w: around,
      h: along,
      work: i,
      image: 0,
      stretch: 1,
      screens: "wide",
    });

    const second = slot.second;
    if (second) {
      const sAlong = Math.max(1, Math.round(second.along));
      const sFrom = Math.round(
        from + along / 2 + (second.ahead ?? POSTERS.ahead),
      );

      out.push({
        from: sFrom,
        to: sFrom + sAlong,
        u: slotU(second.side, second.lift ?? 0, columns),
        w: Math.max(1, Math.round(second.around)),
        h: sAlong,
        work: i,
        image: 1,
        stretch: second.stretch ?? POSTERS.stretch,
        screens: "wide",
      });
    }

    prevFrom = from;
    end = Math.max(end, from + along);
  }

  const floor: PosterPlace[] = out
    .filter((p) => p.image === 0)
    .map((p) => {
      const along = Math.max(1, Math.round(FLOOR_POSTERS.along));
      const from = Math.round((p.from + p.to) / 2 + FLOOR_POSTERS.ahead);

      return {
        from,
        to: from + along,
        u: slotU("floor", 0, columns),
        w: Math.max(1, Math.round(FLOOR_POSTERS.around)),
        h: along,
        work: p.work,
        image: 0,
        stretch: FLOOR_POSTERS.stretch,
        screens: "compact",
      };
    });

  if (process.env.NODE_ENV !== "production") {
    warnOverlaps(out, columns);
    warnOverlaps(floor, columns);
  }

  return [...out, ...floor];
}

/**
 * Says so when two posters take any of the same cells — a second picture
 * reaching along the ceiling into a wall poster hung high, most likely. The
 * columns are worked out the way ./geometry snaps them.
 */
function warnOverlaps(places: PosterPlace[], columns: number) {
  const first = (p: PosterPlace) => Math.round((p.u + 0.5) * columns - p.w / 2);

  for (let a = 0; a < places.length; a++) {
    for (let b = a + 1; b < places.length; b++) {
      const p = places[a];
      const q = places[b];
      if (p.to <= q.from || q.to <= p.from) continue;

      // round the tube, the gap from p's first column to q's, either way
      const d = (((first(q) - first(p)) % columns) + columns) % columns;
      if (d < p.w || columns - d < q.w) {
        console.warn(
          `[works tunnel] work ${p.work + 1}'s ${p.image ? "second" : "wall"} poster and work ${q.work + 1}'s ${q.image ? "second" : "wall"} poster overlap — see POSTER_SLOTS in ./posters`,
        );
      }
    }
  }
}
