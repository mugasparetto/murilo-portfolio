import { asImageSrc, asLink, isFilled } from "@prismicio/client";
import type { Content } from "@prismicio/client";

/**
 * What the section reads off each Prismic entry: the work it links to, and
 * that work's title, image and live site. Shared by the posters on the wall
 * (./Posters), their buttons and names (./WorksPosters) and the HUD.
 */

export type WorkItem = Content.WorksSliceDefaultPrimaryWorksItem;

/** the linked work's own fields, once Prismic has filled the link in */
function workData(item: WorkItem) {
  const link = item.works;

  return link && "data" in link
    ? (link.data as Partial<Content.WorkDocumentData> | undefined)
    : undefined;
}

/**
 * The works that actually point at something: an entry whose link was never
 * set, or whose document has since been unpublished, would otherwise be a
 * poster called "Untitled" that goes nowhere. The tunnel is built for this
 * many.
 */
export function linkedWorks(items: WorkItem[]) {
  return items.filter(
    (item) => isFilled.contentRelationship(item.works) && !item.works.isBroken,
  );
}

/** what a work is called, wherever it is named */
export function workTitle(item: WorkItem) {
  return workData(item)?.title ?? "Untitled";
}

/**
 * The poster's picture: the work's thumbnail, at a width that holds up at the
 * nearest a poster is seen on a large screen, and never scaled up past the
 * original.
 */
export function workImage(item: WorkItem) {
  const thumb = workData(item)?.thumbnail;

  return thumb && isFilled.image(thumb)
    ? asImageSrc(thumb, { w: 1600, fit: "max" })
    : null;
}

/** the live site, or null when the work has none */
export function workLive(item: WorkItem) {
  const live = workData(item)?.live_url;

  return live && isFilled.link(live) ? asLink(live) : null;
}

/** the year the work is from, as written, or null when it has none */
export function workYear(item: WorkItem) {
  return workData(item)?.year?.trim() || null;
}
