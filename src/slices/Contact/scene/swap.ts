"use client";

import { useSyncExternalStore } from "react";
import gsap from "gsap";

import { setWashDark } from "@/slices/Works/scene/washCalm";

/**
 * The figure and the wash trading places: a click on him fills him with the
 * fluid behind him and leaves the wash black; another puts them back.
 *
 * One amount, 0..1, runs all of it. ./ContactScene fills him by it and turns
 * the ring and the band from black to white; the Works scene darkens the wash
 * by it (`washCalm.dark`). The copy, set in black on the wash, turns too: the
 * stage's `data-swapped` flips `--ink` and `--paper` in globals.css, over the
 * same {@link SWAP_SECONDS}.
 *
 * Leaving the section puts them back at once (./arrival), so it is always
 * arrived at as it was designed.
 */

export const SWAP_SECONDS = 0.2;

/** How far the two have traded places. Read every frame by ./ContactScene. */
export const swap = { amount: 0 };

let swapped = false;
let turning = false;
const listeners = new Set<() => void>();

function set(nextSwapped: boolean, nextTurning: boolean) {
  swapped = nextSwapped;
  turning = nextTurning;
  listeners.forEach((fn) => fn());
}

export function toggleSwap() {
  set(!swapped, true);
  gsap.to(swap, {
    amount: swapped ? 1 : 0,
    duration: SWAP_SECONDS,
    // the curve `.contact-stage` turns its ink on
    ease: "sine.inOut",
    overwrite: true,
    onUpdate: () => setWashDark(swap.amount),
    onComplete: () => set(swapped, false),
  });
}

export function resetSwap() {
  if (!swapped && !turning) return;
  gsap.killTweensOf(swap);
  swap.amount = 0;
  setWashDark(0);
  set(false, false);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const no = () => false;

/** Whether they have traded places, and whether they are on the way, either way. */
export function useSwap() {
  return {
    swapped: useSyncExternalStore(subscribe, () => swapped, no),
    turning: useSyncExternalStore(subscribe, () => turning, no),
  };
}

type FigureHit = (x: number, y: number) => boolean;

let hit: FigureHit | null = null;

/** ./ContactScene's test of a point against him, as he is posed right now. */
export function publishFigureHit(test: FigureHit) {
  hit = test;
  return () => {
    if (hit === test) hit = null;
  };
}

/** Whether a point of the viewport, in CSS px, is on the figure. */
export function overFigure(x: number, y: number) {
  return hit?.(x, y) ?? false;
}
