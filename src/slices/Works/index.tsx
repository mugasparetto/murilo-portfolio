"use client";

import { CSSProperties, FC, useEffect, useId, useMemo, useRef } from "react";
import { Content } from "@prismicio/client";
import { SliceComponentProps } from "@prismicio/react";

import { useSceneRegistry } from "@/app/hooks/SceneRegistry";

import { useCompactFlight } from "./scene/flightPace";
import { useOverWash } from "./scene/overWash";
import Scene from "./scene/Scene";
import { linkedWorks, workImages, workTitle } from "./scene/works";
import WorksDetail from "./scene/WorksDetail";
import WorksHud from "./scene/WorksHud";
import { hudLayout } from "./scene/hud";
import WorksPosters from "./scene/WorksPosters";
import {
  measureWorks,
  publishWorks,
  publishWorksFlight,
} from "./scene/worksScroll";
import {
  wallHandoverVh,
  washVh,
  worksOverlapVh,
  worksSectionVh,
} from "./scene-core/presets";

/**
 * How far past the HUD's zero `#works` lands, in vh of scroll. At the zero
 * itself the wall title is only just up, sitting on the foot of the screen
 * behind the nav; this much further carries it up to about the middle.
 */
const ENTRY_LEAD_VH = 30;

/**
 * The section's box at one of the flight's two paces (see ./scene/flightPace),
 * in vh:
 *
 * - `height`: the flight's scroll, less the end of it under the water, where
 *   the wash has the whole screen and nothing on it moves (see {@link washVh}).
 *   The section ends on the frame the wash is whole, and the Contact slice is
 *   laid over its last screen, so going through the pool lands on it with
 *   nothing left to scroll. The flight keeps its pace regardless: progress is
 *   read against the whole of it (./scene/worksScroll), so the section simply
 *   stops short of 1.
 * - `entry`: how far down it `#works` lands, {@link ENTRY_LEAD_VH} past where
 *   the wall starts to curl (`revealT` in ./scene/hud). The section's top is no
 *   place to land: it is pulled up over the About section's foot, so there the
 *   screen is still that section leaving.
 */
function sectionBox(count: number, compact: boolean) {
  const sectionVh = worksSectionVh(count, compact);

  return {
    height: sectionVh - washVh(count, compact),
    entry:
      hudLayout(count, compact).revealT * (sectionVh - 100) + ENTRY_LEAD_VH,
  };
}

/**
 * Props for `Works`.
 */
export type WorksProps = SliceComponentProps<Content.WorksSlice>;

/**
 * Component for "Works" Slices.
 */
const Works: FC<WorksProps> = ({ slice }) => {
  const worksRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const { register, remove, setActive } = useSceneRegistry();

  /**
   * The works the tunnel is built for — every entry that links to a published
   * work. The tunnel grows a stretch per work, and the page with it, so this
   * count is the one number here that comes from Prismic.
   */
  const works = useMemo(
    () => linkedWorks(slice.primary.works ?? []),
    [slice.primary.works],
  );
  const count = works.length;

  /**
   * Each work's pictures, in work order: the one for its wall poster, then
   * its second. Kept by value rather than by the array's identity, so the
   * scene is only registered again when a picture actually changes.
   */
  const imageKey = works
    .map((item) =>
      workImages(item)
        .map((url) => url ?? "")
        .join("\t"),
    )
    .join("\n");
  const images = useMemo(
    () =>
      count > 0
        ? imageKey
            .split("\n")
            .map((row) => row.split("\t").map((url) => url || null))
        : [],
    [imageKey, count],
  );

  /**
   * How much scroll the flight is worth.
   *
   * A screen for the tunnel to be seen through, plus the flight's own weight,
   * plus what the launch spends getting up to the About section's speed — see
   * {@link worksSectionVh}, which reads all three off the path. Derived
   * rather than typed so that neither editing the preset in ./scene-core/presets
   * nor adding a work can quietly change the pace of the whole thing: a longer
   * tunnel takes more page, exactly as much more as it added.
   */
  //
  // Another figure below `lg`, where the flight holds a slower pace over the
  // throat and a quicker one along the gallery — see ./scene/flightPace.
  const compact = useCompactFlight();
  const heightVh = useMemo(
    () => worksSectionVh(count, compact),
    [count, compact],
  );

  /**
   * The section's box at both paces, for the stylesheet to pick between at
   * `lg`. Not `compact`'s alone: the server cannot know it, so below `lg` the
   * page used to arrive with the shorter flight and grow by two screens once
   * the app ran, after the browser had already jumped to the address's hash.
   */
  const boxVars = useMemo(() => {
    const wide = sectionBox(count, false);
    const paced = sectionBox(count, true);

    return {
      "--works-h": `${wide.height}vh`,
      "--works-h-sm": `${paced.height}vh`,
      "--works-entry": `${wide.entry}vh`,
      "--works-entry-sm": `${paced.entry}vh`,
    } as CSSProperties;
  }, [count]);

  /**
   * How far the section starts above the About section's foot — whole cells of
   * that section's exit, which the flight takes over and finishes itself. See
   * {@link worksOverlapVh}.
   */
  const overlapVh = useMemo(() => worksOverlapVh(), []);

  // Register scene once, after About's 20 — the entries are sorted by priority
  // and mounted in that order, so this section's geometry keeps the same
  // relation to the one above it that the page does.
  useEffect(() => {
    register({
      id,
      name: "scene-works",
      priority: 30,
      node: <Scene count={count} images={images} />,
      active: true,
    });

    return () => remove(id);
  }, [id, register, remove, count, images]);

  // The About section reads this section's progress in vh to hand its grid
  // over to the wall, and how long the flight is depends on the count — so it
  // gets the figures from here. See ./scene/worksScroll.
  useEffect(() => {
    publishWorksFlight(heightVh - 100, wallHandoverVh(count, compact));
  }, [count, compact, heightVh]);

  // Drawn while the section is anywhere near the viewport, hidden once it is a
  // long way off — the same margin the other two sections use, so a section
  // being flown towards is already drawn by the time it is in frame.
  //
  // It is the coarse gate, not the whole answer: <Scene /> hides the tunnel
  // again unless the section's own scroll has actually started, because the
  // wall stands 400 units in front of the About head and a viewport of margin
  // would otherwise put it there while the head is still on screen.
  //
  // Anything laid over the wash counts as this section: the contact, below
  // `lg`, runs on long past this one's foot with the wash behind it. See
  // ./scene/overWash.
  const overWash = useOverWash((s) => s.els);

  useEffect(() => {
    const own = worksRef.current;
    if (!own) return;

    const near = new Set<Element>();

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) near.add(entry.target);
          else near.delete(entry.target);
        }
        setActive(id, near.size > 0);
      },
      { root: null, threshold: 0, rootMargin: "100% 0px 100% 0px" },
    );

    io.observe(own);
    for (const el of overWash) io.observe(el);
    return () => io.disconnect();
  }, [id, setActive, overWash]);

  /**
   * Re-measure the section's box whenever the page could have reflowed.
   *
   * The section's own height only changes with the viewport, but its *position*
   * moves whenever anything above it does — the About section is as tall as
   * Prismic has skills — so the document is watched as well as the element.
   * ../About/scene/AboutContent makes the same pair of subscriptions, for the
   * same two reasons.
   *
   * Coalesced to one measurement a frame: on iOS every step of the address
   * bar's animation fires a `resize`, and each of those would otherwise be a
   * forced layout in a frame that is also drawing the tunnel.
   */
  useEffect(() => {
    const el = worksRef.current;
    if (!el) return;

    let pending = 0;

    const measure = () => {
      pending = 0;
      measureWorks();
    };

    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(measure);
    };

    publishWorks(el);

    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    observer.observe(document.documentElement);
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      cancelAnimationFrame(pending);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      publishWorks(null);
    };
  }, []);

  return (
    <section
      ref={worksRef}
      id="works"
      data-slice-type={slice.slice_type}
      data-slice-variation={slice.variation}
      // Nothing but scroll: everything this section shows is either in the
      // shared canvas or in the fixed layers below, and the height is what
      // gives the flight something to be driven by — all of it but the stretch
      // under the water, see {@link sectionBox}.
      //
      // The scroll margin is where `#works` lands, for the browser's own jump
      // and the nav's flight alike (see app/components/sections).
      //
      // Pulled up over the About section's foot by {@link overlapVh}, which is
      // why it is also transparent to the pointer: for that stretch its box
      // sits over the end of the About column. The posters' buttons opt back in
      // on their own.
      className="pointer-events-none relative h-(--works-h-sm) -scroll-mt-(--works-entry-sm) lg:h-(--works-h) lg:-scroll-mt-(--works-entry)"
      style={{ ...boxVars, marginTop: `${-overlapVh}vh` }}
    >
      {/* The section's heading in the DOM, at every width — the wall title is
          canvas, and <WorksHud />'s word is hidden below xl and inert whenever
          the HUD is off, so that one is only decoration. */}
      <h2 className="sr-only">Works</h2>

      <WorksPosters works={works} />
      <WorksDetail works={works} />
      <WorksHud titles={works.map(workTitle)} />
    </section>
  );
};

export default Works;
