/**
 * What the count is made of: only what the page needs to open, and each item's
 * share of the bar. Read by ./loadProgress and, for the JS, by the inline head
 * script, which counts before any of the app has arrived (./headScript).
 *
 * The shares are dials for how evenly the count moves, not sizes. They only
 * have to be positive: whoever reads them divides by the sum of those that
 * apply.
 */
export type LoadItem = "js" | "model" | "fonts" | "star" | "posters" | "gpu";

/** where the page opens: at the top, or partway down the Works tunnel */
export type LoadTarget = "hero" | "tunnel";

export const WEIGHTS: Record<LoadTarget, Partial<Record<LoadItem, number>>> = {
  hero: {
    /** the page's own script: chunks in, then hydrated */
    js: 0.3,
    /** the figure's model, by the byte */
    model: 0.3,
    /** both CSS faces */
    fonts: 0.05,
    /** the ring's star. Only from md: there is no ring below it */
    star: 0.02,
    /** the GPU: the hero's programs linked, then drawn once */
    gpu: 0.33,
  },
  tunnel: {
    js: 0.45,
    fonts: 0.05,
    /** the pictures of the work it opens on */
    posters: 0.15,
    /** the tunnel's programs linked, then drawn once */
    gpu: 0.35,
  },
};

/** where the ring, and so its star, starts to be shown */
export const STAR_MEDIA = "(min-width: 48rem)";

/** the most the count may show while anything is still missing */
export const NEARLY = 0.99;

/**
 * How the shown count follows the real one, per second: a share of the gap,
 * held between a rate it never exceeds and one it never drops below while there
 * is a gap to close. The head script and <IntroController /> both use it, so
 * the count doesn't change pace where one takes over from the other.
 */
export const FOLLOW = { ease: 6, max: 1.2, min: 0.12 };

/**
 * The page is let go without the rest if nothing has arrived for this long, or
 * at all costs once it has been this long altogether. A slow connection that is
 * still delivering gets the longer one. The head script holds the page to both
 * until the app takes over, and <IntroController /> starts them again from
 * there.
 */
export const STALLED_MS = 8000;
export const GIVE_UP_MS = 25000;
