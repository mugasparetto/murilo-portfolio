import { expect, test } from "@playwright/test";

import { RESEND } from "../playwright.config";
import { aWork, fillIn, introOver, watchErrors } from "./helpers";

/**
 * The page as someone without a graphics card gets it. Until the canvas is no
 * longer tried at all there, giving up on it is an error.
 */
const NO_CARD = [/No graphics card/];

const ROUTES = [
  { path: "/", shows: '[data-slice-type="hero"]' },
  { path: aWork(), shows: "#works" },
  // not where it lands: see the test after these
  { path: "/#about", shows: null },
  { path: "/#contact", shows: "#contact" },
];

for (const { path, shows } of ROUTES) {
  test(`${path} opens`, async ({ page }) => {
    const errors = watchErrors(page, NO_CARD);
    await page.goto(path);
    await introOver(page, 15_000);

    await expect(page.locator("html[data-canvas]")).toHaveCount(0);
    if (shows) await expect(page.locator(shows)).toBeInViewport();
    expect(errors).toEqual([]);
  });
}

/**
 * Known to fail: the browser goes to the hash before the page finds out it has
 * no canvas, and the page gets much shorter then, so it is left past the
 * section. This goes red once that is fixed: put `shows` back above, and
 * delete it.
 */
test("/#about lands on the section", async ({ page }) => {
  test.fail();
  await page.goto("/#about");
  await introOver(page, 15_000);
  await expect(page.locator("html[data-canvas]")).toHaveCount(0);
  await expect(page.locator("#about")).toBeInViewport({ timeout: 2_000 });
});

test.describe("the page is as wide as the phone", () => {
  for (const width of [320, 360, 375, 390, 393, 412, 430, 768]) {
    test(`${width}px`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        isMobile: true,
        hasTouch: true,
      });
      const page = await context.newPage();
      await page.goto("/");
      await introOver(page, 15_000);

      expect(await page.evaluate(() => window.innerWidth)).toBe(width);
      await context.close();
    });
  }
});

test("the contact section's form sends", async ({ page, request }) => {
  await page.goto("/#contact");
  await introOver(page, 15_000);
  const form = page.locator("#contact");
  const send = form.getByRole("button", { name: "Send message" });

  await fillIn(form, "From the section: refuse this.");
  await send.click();
  await expect(form.getByRole("alert")).toContainText("didn’t go through");

  await fillIn(form, "From the section, as it should be.");
  await send.dblclick();
  await expect(form.getByText("Thanks, Ana!")).toBeVisible();

  const sent = await (await request.get(`${RESEND}/sent`)).json();
  expect(
    sent.filter((m: { text: string }) => m.text.startsWith("From the section")),
  ).toHaveLength(1);
});
