import { expect, test, type APIRequestContext } from "@playwright/test";

import { RESEND } from "../playwright.config";

/** The two endpoints that take a POST from outside. */

const MESSAGE = {
  name: "Ana Visitor",
  email: "ana@example.com",
  message: "Hello there,\nthis is long enough.",
};

let visitors = 0;
/** Posts to the contact route, as another visitor each time unless told who. */
const post = (
  request: APIRequestContext,
  data: unknown,
  from = `${test.info().testId}-${visitors++}`,
) => request.post("/api/contact", { data, headers: { "x-real-ip": from } });

const sentAs = async (request: APIRequestContext, id: string) =>
  ((await (await request.get(`${RESEND}/sent`)).json()) as { key: string }[]).filter(
    (mail) => mail.key === `contact/${id}`,
  );

test("a message is mailed, once per submission", async ({ request }) => {
  const id = "a-message-0001";
  const data = { ...MESSAGE, name: "Ana\r\nBcc: other@example.com", id };
  const answers = await Promise.all([post(request, data), post(request, data)]);

  expect(answers.map((a) => a.status())).toEqual([200, 200]);
  const mails = await sentAs(request, id);
  expect(mails).toHaveLength(1);
  expect(mails[0]).toMatchObject({
    from: "Site <site@example.com>",
    to: ["owner@example.com"],
    reply_to: MESSAGE.email,
    subject: "Portfolio: message from Ana Bcc: other@example.com",
  });
});

test("what can't be mailed is refused", async ({ request }) => {
  const status = async (data: unknown) => (await post(request, data)).status();

  expect(await status({ name: "", email: "no", message: "" })).toBe(422);
  expect(await status("{")).toBe(400);
  expect(await status({ ...MESSAGE, message: "refuse this, Resend" })).toBe(502);
  expect(await status({ ...MESSAGE, message: "a".repeat(40_000) })).toBe(413);
});

test("a bot is told nothing, and nothing is mailed", async ({ request }) => {
  const id = "from-a-bot-0001";
  const answer = await post(request, { ...MESSAGE, id, company: "Acme" });

  expect(answer.status()).toBe(200);
  expect(await sentAs(request, id)).toHaveLength(0);
});

test("one address can't post forever", async ({ request }) => {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await post(request, MESSAGE, "same-visitor")).status());
  }
  expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
});

test("only Prismic can clear the cache", async ({ request }) => {
  const status = async (data?: unknown) =>
    (await request.post("/api/revalidate", { data })).status();

  expect(await status()).toBe(401);
  expect(await status({ type: "api-update", secret: null })).toBe(401);
  expect(await status({ type: "api-update", secret: "wrong" })).toBe(401);
  expect(await status({ type: "api-update", secret: "webhook-secret" })).toBe(200);
});
