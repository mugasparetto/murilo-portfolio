/**
 * The keys that scroll a page by themselves. Stopping Lenis stops the wheel and
 * the finger, but not these, so whatever holds the page still (an open work, the
 * hero's door with its form) has to keep them back too.
 */
export const SCROLL_KEYS = new Set([
  " ",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "ArrowUp",
  "ArrowDown",
]);

/** what takes typing, and so needs those keys for itself */
export const TYPING = "input, textarea, select, [contenteditable]";
