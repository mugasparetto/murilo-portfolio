// Usage: node scripts/first-page-js.mjs, after `next build`
// Fails when the JavaScript the home page loads with goes over its budget.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

/**
 * KB, gzipped. What it was once Next, React and R3F were upgraded (738), and a
 * little room for the bundler. Lower it whenever the page gets lighter.
 */
const BUDGET = 740;

const html = readFileSync(".next/server/app/index.html", "utf8");
const files = new Set();
for (const [tag, src] of html.matchAll(/<script\b[^>]*\bsrc="([^"?]+)[^>]*>/g)) {
  // the polyfills are for browsers that don't fetch the rest
  if (src.startsWith("/_next/") && !/\bnomodule\b/i.test(tag)) files.add(src);
}
if (files.size === 0) throw new Error("no scripts found in the home page");

const sizes = [...files]
  .map((src) => {
    const path = `.next/${decodeURIComponent(src.slice("/_next/".length))}`;
    return { src, kb: gzipSync(readFileSync(path), { level: 9 }).length / 1024 };
  })
  .sort((a, b) => b.kb - a.kb);
const total = sizes.reduce((sum, { kb }) => sum + kb, 0);

for (const { src, kb } of sizes.slice(0, 8)) {
  console.log(`${kb.toFixed(1).padStart(7)} KB  ${src}`);
}
console.log(
  `${total.toFixed(1).padStart(7)} KB  in all, ${sizes.length} files. Budget: ${BUDGET} KB`,
);

if (total > BUDGET) {
  console.error(`Over the first page's JavaScript budget by ${(total - BUDGET).toFixed(1)} KB`);
  process.exit(1);
}
