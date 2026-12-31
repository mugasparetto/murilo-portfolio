import { timingSafeEqual, createHash } from "node:crypto";

import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";

/**
 * This endpoint purges Prismic content from Next.js' cache. It is called when
 * content is published in Prismic.
 *
 * Only by Prismic: the webhook there has a secret set, which it sends as
 * `secret` in the JSON body (https://prismic.io/docs/webhooks), and it has to
 * be the one in `PRISMIC_WEBHOOK_SECRET`. Anything else gets a 401, and so
 * does everyone while that variable is not set.
 */
export async function POST(request: Request) {
  const expected = process.env.PRISMIC_WEBHOOK_SECRET;
  if (!expected) {
    console.error("revalidate: PRISMIC_WEBHOOK_SECRET is not set");
  }

  const body: unknown = await request.json().catch(() => null);
  const secret =
    body && typeof body === "object"
      ? (body as Record<string, unknown>).secret
      : undefined;

  if (!expected || typeof secret !== "string" || !same(secret, expected)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  revalidateTag("prismic", "max");

  return NextResponse.json({ revalidated: true, now: Date.now() });
}

/** Compared by hash, so how long it takes says nothing about the secret. */
function same(a: string, b: string) {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}
