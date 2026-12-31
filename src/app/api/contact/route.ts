import { NextResponse } from "next/server";

import {
  readContactFields,
  validateContact,
  type ContactFields,
} from "@/slices/Contact/validate";

/**
 * Where the contact form (src/slices/Contact/scene/ContactForm.tsx) posts
 * its three fields, as JSON. It is on the page twice, in the contact section
 * and in the hero's door, and both come here.
 *
 * It checks them again, since a post can come from anywhere, has Resend mail
 * them, and answers:
 *
 * - 413 when the body is bigger than any valid message;
 * - 400 when it is not JSON;
 * - 200 `{ ok: true }`, and nothing more, when the hidden `company` field
 *   came back filled in: only a bot fills that in, and it is not told so;
 * - 422 with `{ errors }`, one sentence per bad field, the same ones the form
 *   shows;
 * - 429 when the same address has posted too many in a while;
 * - 503 when the server is missing one of the variables below;
 * - 502 when Resend did not take it;
 * - 200 `{ ok: true }` only once Resend has.
 *
 * The form shows its failure line, with the address to write to instead, for
 * everything but the 200 and the 422.
 *
 * On the server: `RESEND_API_KEY`; `CONTACT_FROM`, on a domain verified in
 * Resend; and `CONTACT_TO`. `RESEND_URL` is for the tests, which must not send
 * real mail.
 */

const RESEND_URL = "https://api.resend.com/emails";

/** how long Resend gets before the visitor is told it didn't go through */
const RESEND_TIMEOUT_MS = 10_000;

/** Bytes. The longest valid message is 5000 characters, 4 bytes each at most. */
const BODY_LIMIT = 32 * 1024;

/** this many posts from one address in this long */
const RATE = { max: 5, windowMs: 10 * 60_000 };

export async function POST(request: Request) {
  const text = await readBody(request);
  if (text === null) {
    return NextResponse.json({ error: "too-large" }, { status: 413 });
  }

  let body: unknown;

  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "bad-request" }, { status: 400 });
  }

  const trap = read(body, "company");
  if (typeof trap === "string" && trap.trim()) {
    return NextResponse.json({ ok: true });
  }

  const fields = readContactFields(body);
  const errors = validateContact(fields);

  if (Object.keys(errors).length > 0) {
    return NextResponse.json({ errors }, { status: 422 });
  }

  const { RESEND_API_KEY, CONTACT_FROM, CONTACT_TO } = process.env;
  if (!RESEND_API_KEY || !CONTACT_FROM || !CONTACT_TO) {
    const missing = Object.entries({ RESEND_API_KEY, CONTACT_FROM, CONTACT_TO })
      .filter(([, value]) => !value)
      .map(([name]) => name);
    console.error(`contact: not sent, ${missing.join(", ")} not set`);
    return NextResponse.json({ error: "not-configured" }, { status: 503 });
  }

  if (!allowed(addressOf(request))) {
    return NextResponse.json({ error: "too-many" }, { status: 429 });
  }

  const sent = await send(fields, submissionId(read(body, "id")), {
    key: RESEND_API_KEY,
    from: CONTACT_FROM,
    to: CONTACT_TO,
  });

  return sent
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "not-sent" }, { status: 502 });
}

/** One field of whatever was posted. */
function read(body: unknown, key: string): unknown {
  return body && typeof body === "object"
    ? (body as Record<string, unknown>)[key]
    : undefined;
}

/**
 * The body as text, or null once it goes over {@link BODY_LIMIT}. Counted as
 * it comes in: the length a request declares is only what it says.
 */
async function readBody(request: Request): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > BODY_LIMIT) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > BODY_LIMIT) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The form's own id for this submission, or a new one if it sent none. */
function submissionId(id: unknown): string {
  return typeof id === "string" && /^[\w-]{8,64}$/.test(id)
    ? id
    : crypto.randomUUID();
}

/* ---- the rate limit ------------------------------------------------------ */

/**
 * When each address posted lately. In this process's memory, so on a host that
 * runs several, or stops them when idle, the limit is per instance. It is there
 * to stop a script in a loop, not a determined one; for that, use the host's
 * own firewall rules.
 */
const recent = new Map<string, number[]>();

function allowed(address: string): boolean {
  const now = Date.now();
  for (const [who, times] of recent) {
    const kept = times.filter((at) => now - at < RATE.windowMs);
    if (kept.length) recent.set(who, kept);
    else recent.delete(who);
  }

  const times = recent.get(address) ?? [];
  if (times.length >= RATE.max) return false;
  recent.set(address, [...times, now]);
  return true;
}

/** The visitor's address, as the host's proxy gives it. */
function addressOf(request: Request): string {
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    "unknown"
  );
}

/* ---- Resend -------------------------------------------------------------- */

/** Mails it. Whether Resend took it; why not goes to the log, never the key. */
async function send(
  { name, email, message }: ContactFields,
  id: string,
  { key, from, to }: { key: string; from: string; to: string },
): Promise<boolean> {
  try {
    const res = await fetch(process.env.RESEND_URL || RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        // two posts with the same key are one email, for 24 hours
        "Idempotency-Key": `contact/${id}`,
      },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: email,
        subject: `Portfolio: message from ${oneLine(name)}`,
        text: `${message}\n\n${oneLine(name)}\n${email}`,
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    if (res.ok) return true;

    const why = (await res.json().catch(() => null)) as {
      name?: string;
      message?: string;
    } | null;
    console.error(
      `contact: Resend answered ${res.status} ${why?.name ?? ""} ${why?.message ?? ""}`,
    );
  } catch (error) {
    console.error(
      `contact: could not reach Resend, ${error instanceof Error ? error.name : "unknown error"}`,
    );
  }
  return false;
}

/** No line breaks or other control characters, for anything in the subject. */
function oneLine(text: string): string {
  return text.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
}
