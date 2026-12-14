import { NextResponse } from "next/server";

import { readContactFields, validateContact } from "@/slices/Contact/validate";

/**
 * Where the contact form (src/slices/Contact/scene/ContactContent.tsx) posts
 * its three fields, as JSON.
 *
 * It checks them again, since a post can come from anywhere, and answers:
 *
 * - 400 when the body is not JSON;
 * - 200 `{ ok: true }`, and nothing more, when the hidden `company` field
 *   came back filled in: only a bot fills that in, and it is not told so;
 * - 422 with `{ errors }`, one sentence per bad field, the same ones the form
 *   shows;
 * - 501 for a valid message, for now.
 *
 * The 501 is on purpose. Delivery is not wired up yet: there is no mail
 * service in this project and no address to send to. This is the one place
 * that changes when there is: send `fields` on, and answer 200 `{ ok: true }`,
 * which the form already treats as sent.
 */
export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad-request" }, { status: 400 });
  }

  const trap =
    body && typeof body === "object"
      ? (body as Record<string, unknown>).company
      : undefined;
  if (typeof trap === "string" && trap.trim()) {
    return NextResponse.json({ ok: true });
  }

  const fields = readContactFields(body);
  const errors = validateContact(fields);

  if (Object.keys(errors).length > 0) {
    return NextResponse.json({ errors }, { status: 422 });
  }

  return NextResponse.json({ error: "not-configured" }, { status: 501 });
}
