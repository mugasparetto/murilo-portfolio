import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke tests, against a production build: run `next build` first.
 *
 * The browser draws WebGL in software in both projects, as a CI runner has no
 * graphics card, so they are the same everywhere:
 *
 * - `no-canvas`: what the site does about that by itself, which is to go on
 *   without its scene (src/app/helpers/softwareGl.ts);
 * - `canvas`: the scene drawn all the same. A few frames a second, so few tests
 *   and long timeouts. Nothing about speed can be read off it.
 *
 * No mail is ever sent: the site is given a stand-in for Resend.
 */

const PORT = 3210;
const RESEND_PORT = 3211;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    { name: "no-canvas", testIgnore: /canvas\.spec/ },
    {
      name: "canvas",
      testMatch: /canvas\.spec/,
      timeout: 120_000,
      // small, as every pixel is the processor's to draw
      use: { viewport: { width: 1040, height: 600 } },
    },
  ],
  webServer: [
    {
      command: `node tests/fake-resend.mjs ${RESEND_PORT}`,
      port: RESEND_PORT,
    },
    {
      command: `npx next start -p ${PORT}`,
      port: PORT,
      env: {
        RESEND_URL: `http://localhost:${RESEND_PORT}/emails`,
        RESEND_API_KEY: "not-a-real-key",
        CONTACT_FROM: "Site <site@example.com>",
        CONTACT_TO: "owner@example.com",
        PRISMIC_WEBHOOK_SECRET: "webhook-secret",
      },
    },
  ],
});

export const RESEND = `http://localhost:${RESEND_PORT}`;
