import { readFileSync } from "node:fs";

import { expect, type Locator, type Page } from "@playwright/test";

/** One work's address, from the pages the build made: the CMS may rename them. */
export function aWork(): string {
  const { routes } = JSON.parse(
    readFileSync(".next/prerender-manifest.json", "utf8"),
  ) as { routes: Record<string, { srcRoute: string | null }> };
  const work = Object.keys(routes).find((r) => routes[r].srcRoute === "/[uid]");
  if (!work) throw new Error("the build has no work page");
  return work;
}

/** The errors on the page, but for the ones in `allowed`. Call before opening it. */
export function watchErrors(page: Page, allowed: RegExp[] = []): string[] {
  const errors: string[] = [];
  const add = (text: string) => {
    if (!allowed.some((ok) => ok.test(text))) errors.push(text);
  };
  page.on("console", (message) => {
    if (message.type() === "error") add(message.text());
  });
  page.on("pageerror", (error) => add(error.message));
  return errors;
}

/** Has the scene drawn without a graphics card. Call before opening the page. */
export async function drawInSoftware(page: Page) {
  await page.addInitScript(() => {
    window.__drawInSoftware = true;
  });
}

/** Waits for the intro to be over: see src/app/loading/intro.ts. */
export async function introOver(page: Page, timeout: number) {
  await expect(page.locator("html:not([data-intro], [data-intro-hold])")).toBeAttached(
    { timeout },
  );
}

/** Fills one of the two contact forms in. */
export async function fillIn(form: Locator, message: string) {
  await form.locator('[name="name"]').fill("Ana Visitor");
  await form.locator('[name="email"]').fill("ana@example.com");
  await form.locator('[name="message"]').fill(message);
}
