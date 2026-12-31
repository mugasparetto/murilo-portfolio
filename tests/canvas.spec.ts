import { expect, test } from "@playwright/test";

import { RESEND } from "../playwright.config";
import {
  aWork,
  drawInSoftware,
  fillIn,
  introOver,
  watchErrors,
} from "./helpers";

/**
 * The page with its scene, drawn in software: see playwright.config.ts.
 *
 * That slow, the intro never gets its count to 100: the scene's programs take
 * so long to link that it opens the page through its own way out (STALLED_MS in
 * src/app/loading/weights.ts). So these say that the page is always let go and
 * that nothing breaks, not that the loader counts right.
 */

/** longer than the last of the intro's ways out, GIVE_UP_MS */
const INTRO_MS = 80_000;

const ROUTES = [
  { path: "/", shows: '[data-slice-type="hero"]' },
  { path: aWork(), shows: "#works" },
  { path: "/#about", shows: "#about" },
  { path: "/#contact", shows: "#contact" },
];

for (const { path, shows } of ROUTES) {
  test(`${path} opens, with its scene`, async ({ page, request }) => {
    const errors = watchErrors(page);
    await drawInSoftware(page);
    await page.goto(path);
    await introOver(page, INTRO_MS);

    await expect(page.locator("html[data-canvas]")).toBeAttached();
    await expect(page.locator("canvas").first()).toBeVisible();
    await expect(page.locator(shows)).toBeInViewport();

    // the same load, as getting here is what takes the time
    if (path === "/") {
      await test.step("the form in the hero's door sends", async () => {
        await page
          .locator('[data-reveal="headline"]')
          .getByText("Get in touch")
          .first()
          .click();

        const form = page.getByRole("dialog");
        await fillIn(form, "From the door, as it should be.");
        await form.getByRole("button", { name: "Send message" }).click();
        await expect(form.getByText("Thanks, Ana!")).toBeVisible({
          timeout: 30_000,
        });

        const sent = await (await request.get(`${RESEND}/sent`)).json();
        expect(
          sent.filter((m: { text: string }) =>
            m.text.startsWith("From the door"),
          ),
        ).toHaveLength(1);
      });
    }

    expect(errors).toEqual([]);
  });
}
