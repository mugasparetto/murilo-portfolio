/** what a link, a field or a button looks like to the pointer */
export const INTERACTIVE =
  "a, button, input, select, textarea, label, [role='button']";

/** how far a press may move and still be a click, in CSS px */
export const CLICK_SLOP = 8;

const claimed = new WeakSet<Event>();

/**
 * Marks a press as taken by something in the scene, so that whatever answers
 * presses on empty space (the hero's shooting stars) leaves it alone.
 *
 * Not `preventDefault()` + `defaultPrevented`: R3F registers its `pointerdown`
 * listener as passive, where `preventDefault()` does nothing at all.
 */
export function claimPress(event: Event) {
  claimed.add(event);
}

export function isPressClaimed(event: Event) {
  return claimed.has(event);
}
