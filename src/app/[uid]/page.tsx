import { Metadata } from "next";
import { notFound } from "next/navigation";

import { asImageSrc, asText } from "@prismicio/client";
import { SliceZone } from "@prismicio/react";

import { createClient } from "@/prismicio";
import { components } from "@/slices";
import { WORK_LINKS } from "@/slices/Works/fetchLinks";

type Params = { uid: string };

/**
 * A work's own address — `/:uid`, as the route resolver in src/prismicio has
 * it.
 *
 * A work has no page of its own: it is opened inside the Works tunnel, where
 * its poster comes off the wall and its name moves over to make room for the
 * rest of it (see src/slices/Works/scene/WorksDetail). Clicking one on the
 * homepage only changes the address, through `history.pushState`, so the
 * page and its canvas never unmount. This is what that address serves when it
 * is loaded fresh — shared, bookmarked, reloaded: the homepage, which opens
 * the work it finds in the address once it is up.
 */
export default async function Page({ params }: { params: Promise<Params> }) {
  const { uid } = await params;
  const client = createClient();

  // an address that names no work is a 404, like any other
  await client.getByUID("work", uid).catch(() => notFound());
  const home = await client
    .getSingle("homepage", { fetchLinks: WORK_LINKS })
    .catch(() => notFound());

  return <SliceZone slices={home.data.slices} components={components} />;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { uid } = await params;
  const client = createClient();

  const work = await client.getByUID("work", uid).catch(() => notFound());
  const home = await client.getSingle("homepage").catch(() => null);

  const title = work.data.title?.trim();
  const site = home?.data.meta_title?.trim();
  // the work's own fields may not be on it yet: asText gives null for those
  const description =
    asText(work.data.description)?.trim() ||
    home?.data.meta_description ||
    undefined;
  const image =
    asImageSrc(work.data.thumbnail) ?? asImageSrc(home?.data.meta_image);

  return {
    title: title && site ? `${title} — ${site}` : (title ?? site),
    description,
    openGraph: image ? { images: [{ url: image }] } : undefined,
  };
}

export async function generateStaticParams() {
  const client = createClient();
  const works = await client.getAllByType("work");

  return works.map((work) => ({ uid: work.uid }));
}
