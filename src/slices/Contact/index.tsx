"use client";

import { CSSProperties, FC, Suspense, useEffect, useId, useRef } from "react";
import { asLink, Content, isFilled } from "@prismicio/client";
import { SliceComponentProps } from "@prismicio/react";

import { useNoCanvas } from "@/app/hooks/noCanvas";
import { useSceneRegistry } from "@/app/hooks/SceneRegistry";
import { blockInset } from "@/slices/Hero/scene/Name";
import { publishOverWash } from "@/slices/Works/scene/overWash";

import ContactContent from "./scene/ContactContent";
import ContactScene from "./scene/ContactScene";
import { measureContactSlots } from "./scene/contactSlots";
import SceneErrorBoundary from "@/app/components/SceneErrorBoundary";
import AfterIntro from "@/app/loading/AfterIntro";
import GpuHold from "@/app/loading/gpuHold";
import { intro } from "@/app/loading/intro";
import Pending from "@/app/loading/Pending";

/**
 * The room under the last block below `lg`, where <SiteNav /> sits — the
 * About section's figure (see NAV_CLEAR_SM there).
 */
const NAV_CLEAR_SM = "calc(max(var(--block-inset), 1.5rem) + 3rem + 2.5rem)";

/**
 * Props for `Contact`.
 */
export type ContactProps = SliceComponentProps<Content.ContactSlice>;

/**
 * Component for "Contact" Slices: the end of the Works tunnel, under the
 * water.
 *
 * The Works section's scroll ends on the frame its wash has the whole screen
 * (see `washVh` in ../Works/scene-core/presets). This section is pulled up
 * over that section's last screen, so its top is the top of the screen on
 * that same frame: through the pool's surface and the contact is there, with
 * nothing more to scroll. From `lg` up it is one screen and the page ends on
 * it; below, it stacks into a column that carries on down.
 *
 * It fades in with the water closing over the screen, and out as it drains,
 * its pieces coming in one after another as it arrives (./scene/arrival):
 * laid over the end of the flight, it would otherwise scroll up across the
 * plunge.
 *
 * Only right after the Works section, which is what it is laid over. Anywhere
 * else it is a plain section in the page's flow.
 */
const Contact: FC<ContactProps> = ({ slice, index, slices }) => {
  const sectionRef = useRef<HTMLElement>(null);
  const id = useId();
  const { register, remove } = useSceneRegistry();

  // with no canvas there is no water either, and the works are a list above it
  const noCanvas = useNoCanvas();
  const underWorks = !noCanvas && slices[index - 1]?.slice_type === "works";

  // One with no label or no address yet is left out rather than linked
  // nowhere.
  const socials = (slice.primary.socials ?? []).flatMap(({ label, url }) => {
    const href = isFilled.link(url) ? asLink(url) : null;
    return label && href ? [{ label, href }] : [];
  });

  // The figure and the ring, in the shared canvas after the Works section's
  // 30. Always `active`: ./scene/ContactScene draws nothing until the section
  // has arrived, and keeps itself hidden by itself. Its own boundary, since the
  // model and the ring's font load on their own and nothing else should wait
  // for them.
  useEffect(() => {
    register({
      id,
      name: "scene-contact",
      priority: 40,
      node: (
        <SceneErrorBoundary name="The contact scene">
          <AfterIntro now={intro.at === "contact"}>
            <Suspense fallback={<Pending />}>
              <GpuHold name="contact">
                <ContactScene />
              </GpuHold>
            </Suspense>
          </AfterIntro>
        </SceneErrorBoundary>
      ),
      active: true,
    });

    return () => remove(id);
  }, [id, register, remove]);

  // The wash behind it is the Works scene's, which hides itself when its own
  // section is a long way off. Below `lg` this one runs on well past that
  // section's foot, so it says it is on the wash too — see
  // ../Works/scene/overWash.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || !underWorks) return;
    return publishOverWash(el);
  }, [underWorks]);

  /**
   * Re-measure the canvas' boxes and the wash's calm one whenever the page
   * could have reflowed: this section resizing, the Works section above it
   * changing height (the flight is longer below `lg`), the window, the display
   * face arriving, or the copy blocks the wash calms behind changing size (a
   * field's error, the message growing, the thank-you). And once more each
   * time the section comes near, which is cheap and covers anything further up
   * the page that moved without telling anyone. Coalesced to one measurement
   * a frame.
   */
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    let pending = 0;
    const measure = () => {
      pending = 0;
      measureContactSlots();
    };
    const schedule = () => {
      if (!pending) pending = requestAnimationFrame(measure);
    };

    measure();

    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    if (el.previousElementSibling) ro.observe(el.previousElementSibling);
    ro.observe(document.documentElement);
    el.querySelectorAll("[data-calm]").forEach((block) => ro.observe(block));

    const near = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) schedule();
      },
      { rootMargin: "100% 0px 100% 0px" },
    );
    near.observe(el);

    window.addEventListener("resize", schedule, { passive: true });
    document.fonts?.ready.then(schedule);

    return () => {
      cancelAnimationFrame(pending);
      ro.disconnect();
      near.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      id="contact"
      data-slice-type={slice.slice_type}
      data-slice-variation={slice.variation}
      aria-labelledby="contact-heading"
      // Transparent to the pointer, like the About column; the form opts back
      // in. Over the Works section's fixed layers, which it is laid across.
      className="pointer-events-none relative z-20"
      style={
        {
          ...blockInset,
          // a whole screen: the Works section's last, where the wash is whole
          marginTop: underWorks ? "-100vh" : undefined,
          "--nav-clear-sm": NAV_CLEAR_SM,
        } as CSSProperties
      }
    >
      {/* "GET IN TOUCH" itself is drawn, out of a reader's reach */}
      <h2 id="contact-heading" className="sr-only">
        Get in touch
      </h2>

      <ContactContent
        paragraph={slice.primary.paragraph ?? ""}
        secondParagraph={slice.primary.second_paragraph ?? ""}
        socials={socials}
        underWorks={underWorks}
      />
    </section>
  );
};

export default Contact;
