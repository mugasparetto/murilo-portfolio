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

/** a work's pictures, one per poster it hangs — see ../scene-core/posters */
export type WorkImages = readonly (string | null)[];

/** an image field, at a width that holds up at the nearest a poster is seen */
function posterSrc(field: Content.WorkDocumentData["thumbnail"] | undefined) {
  return field && isFilled.image(field)
    ? asImageSrc(field, { w: 1600, fit: "max" })
    : null;
}

/**
 * The posters' pictures, in the order the gallery hangs them: the thumbnail
 * on the wall, then the secondary thumbnail on the ceiling or the floor — or
 * the thumbnail again, for a work that has no second. Never scaled up past the
 * original.
 *
 * Both have to be among the fields the slice's link fetches (../model.json),
 * or they never arrive.
 */
export function workImages(item: WorkItem): WorkImages {
  const data = workData(item);
  const wall = posterSrc(data?.thumbnail);

  return [wall, posterSrc(data?.thumbnail_secondary) ?? wall];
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

/**
 * The work's own page, as the route resolver in src/prismicio writes it — the
 * address the tunnel shows a work at (see ./WorksDetail). Null for a link
 * Prismic could not resolve.
 */
export function workUrl(item: WorkItem) {
  return asLink(item.works) ?? null;
}

/** what kind of work it is, for the line over its name — "Live visuals" */
export function workCategory(item: WorkItem) {
  return workData(item)?.category?.trim() || null;
}

/** who it was for, under its name — "For Nachtlicht Festival" */
export function workClient(item: WorkItem) {
  return workData(item)?.client?.trim() || null;
}

/** a paragraph or two about it, or null when it has none */
export function workDescription(item: WorkItem) {
  const field = workData(item)?.description;
  return field && isFilled.richText(field) ? field : null;
}

/** its facts, label against value — medium, size, place — skipping half-filled rows */
export function workFacts(item: WorkItem) {
  return (workData(item)?.facts ?? []).flatMap((row) => {
    const label = row.label?.trim();
    const value = row.value?.trim();
    return label && value ? [{ label, value }] : [];
  });
}

/** one of a work's pictures or films, under its panel */
export type WorkMedia = {
  kind: "image" | "video";
  url: string;
  /** for an image on Prismic's CDN, the widths it can be asked for at */
  srcSet: string | null;
  /** its size as uploaded, when Prismic knows it, so it holds its place */
  width: number | null;
  height: number | null;
};

const VIDEO = /\.(mp4|webm|mov|m4v|ogv)$/i;

/** what an image can be asked for at, from a phone to a wide screen at 2x */
const MEDIA_WIDTHS = [640, 960, 1280, 1920, 2560, 3200];

/** an image on Prismic's CDN, at a width, never scaled up past the original */
function imageAt(url: string, w: number) {
  const u = new URL(url);
  u.searchParams.set("auto", "format,compress");
  u.searchParams.set("fit", "max");
  u.searchParams.set("w", String(w));
  return u.toString();
}

/**
 * Its pictures and films, in the order they were added, skipping empty rows
 * and anything that is neither — a PDF, say. A film is told by its name, as
 * Prismic files anything that isn't an image under one kind.
 *
 * `medias` has to be among the fields the slice's link fetches
 * (../model.json), or it never arrives.
 */
export function workMedias(item: WorkItem): WorkMedia[] {
  return (workData(item)?.medias ?? []).flatMap(({ media }): WorkMedia[] => {
    if (!isFilled.linkToMedia(media)) return [];

    const width = Number(media.width) || null;
    const height = Number(media.height) || null;

    if (media.kind === "image") {
      const prismic = new URL(media.url).hostname.endsWith("prismic.io");
      const widths = MEDIA_WIDTHS.filter((w) => !width || w < width);

      return [
        {
          kind: "image" as const,
          url: prismic ? imageAt(media.url, 1920) : media.url,
          srcSet: prismic
            ? [
                ...widths.map((w) => `${imageAt(media.url, w)} ${w}w`),
                ...(width ? [`${imageAt(media.url, width)} ${width}w`] : []),
              ].join(", ")
            : null,
          width,
          height,
        },
      ];
    }

    const path = new URL(media.url).pathname;
    return VIDEO.test(media.name) || VIDEO.test(path)
      ? [
          {
            kind: "video" as const,
            url: media.url,
            srcSet: null,
            width,
            height,
          },
        ]
      : [];
  });
}
