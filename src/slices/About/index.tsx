"use client";

import { CSSProperties, FC, useEffect, useRef, useId } from "react";
import { Content } from "@prismicio/client";
import { SliceComponentProps } from "@prismicio/react";

import { useSceneRegistry } from "@/app/hooks/SceneRegistry";
import { blockInset } from "@/slices/Hero/scene/Name";

import Scene, { PLANE_LEAD_MD_VH } from "./scene/Scene";
import { setAboutOnScreen } from "./scene/aboutVisibility";
import AboutContent from "./scene/AboutContent";

/**
 * How far the section starts above the hero's foot between `md` and `lg`. See
 * {@link PLANE_LEAD_MD_VH}. This is the backdrop's edge stepping up at `md`
 * while the column only changes layout at `lg`.
 */
const LEAD = { "--about-lead": `${PLANE_LEAD_MD_VH}vh` } as CSSProperties;

/**
 * Props for `About`.
 */
export type AboutProps = SliceComponentProps<Content.AboutSlice>;

/**
 * Component for "About" Slices.
 */
const About: FC<AboutProps> = ({ slice }) => {
  const aboutRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const { register, remove, setActive } = useSceneRegistry();

  // Register scene once
  useEffect(() => {
    register({
      id,
      name: "scene-about",
      priority: 20,
      node: <Scene />,
      active: true,
    });

    return () => remove(id);
  }, [id, register, remove]);

  /**
   * Whether the section is on screen at all, for the two things on it that
   * would otherwise keep working the whole way down the page: <SolidIcon />'s
   * ticker and the meta list's clock — see ./scene/aboutVisibility.
   *
   * This used to fall out of <AboutOverlayDriver />, which was already deciding
   * every frame whether the layer it was translating had left the screen. With
   * the section back in normal flow there is nothing to translate and nothing
   * to derive it from, and an observer is what the answer always wanted to be:
   * it is a question about a box and the viewport, and it costs nothing between
   * the two crossings a page-load actually has.
   *
   * Tighter than the `setActive` margin below on purpose. That one keeps the
   * scene *drawn* well beyond the fold so the camera flight has something to
   * fly to; this one is about work nobody can see the result of, so it wants
   * the plain answer with no margin at all.
   */
  useEffect(() => {
    const el = aboutRef.current;
    if (!el) return;

    const io = new IntersectionObserver(
      ([entry]) => setAboutOnScreen(entry.isIntersecting),
      { root: null, threshold: 0 },
    );

    io.observe(el);

    return () => {
      io.disconnect();
      // a slice that unmounts mid-scroll would otherwise leave the work hung
      // off the flag running behind it
      setAboutOnScreen(false);
    };
  }, []);

  // Drawn while the section is anywhere near the viewport, hidden once it is a
  // long way off — see {@link setSectionOnScreen}. `active` drives `visible` on
  // the group now rather than filtering the entry out of the scene, so this
  // costs a frame either way and nothing is rebuilt on the way back.
  //
  // A whole viewport of margin on each side, which is far more than the picture
  // needs and deliberately so: the two sections share a camera flight, and the
  // one being flown away from has to stay drawn until it is certainly out of
  // frame. Tighten it by measuring — the section that pops is the one whose
  // margin is too small.
  useEffect(() => {
    const el = aboutRef.current;
    if (!el) return;

    const io = new IntersectionObserver(
      ([entry]) => setActive(id, entry.isIntersecting),
      { root: null, threshold: 0, rootMargin: "100% 0px 100% 0px" },
    );

    io.observe(el);
    return () => io.disconnect();
  }, [id, setActive]);

  return (
    <section
      ref={aboutRef}
      id="about"
      data-slice-type={slice.slice_type}
      data-slice-variation={slice.variation}
      style={{ ...blockInset, ...LEAD }}
      // Below `lg` a plain column; from `lg` up exactly one screen, nothing
      // pinned and nothing scrolled through — see <AboutContent />, which is
      // the whole composition and sizes itself.
      //
      // `blockInset` rides on the section so the column inherits the same
      // `px-(--block-inset)` the hero's overlays line up against.
      //
      // From `md` to `lg` the section is pulled up over the hero's foot. See
      // {@link LEAD}. The hero has nothing in that last stretch of its own
      // to cover, and the canvas takes its events from <main>, so the overlap
      // does not block clicks or drags. The scroll margin takes the pull back
      // off for `#about`, which lands on the hero's foot at every width.
      className="relative md:-mt-(--about-lead) md:-scroll-mt-(--about-lead) lg:mt-0 lg:scroll-mt-0"
    >
      <AboutContent
        sectionRef={aboutRef}
        title={slice.primary.title}
        description={slice.primary.description}
        numbers={slice.primary.numbers}
        skills={slice.primary.skills}
      />
    </section>
  );
};

export default About;
