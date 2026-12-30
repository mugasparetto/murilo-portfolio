"use client";

import * as THREE from "three";

import { intro } from "./intro";
import { STAR_MEDIA, WEIGHTS, type LoadItem } from "./weights";

/**
 * How far the page is from ready to open, for the intro (see ./intro).
 *
 * Only what it opens on needs, the hero or the Works tunnel, item by item
 * ({@link WEIGHTS}), and each one is measured rather than guessed:
 *
 * - **js**: chunks in, counted by the head script before any of this exists;
 *   whole once <IntroController /> has mounted.
 * - **model**: the figure's bytes as they stream in. three's `FileLoader`
 *   reports them to whoever asked for the file, and drei's `useGLTF` doesn't
 *   ask, so its `load` is wrapped here, once, for that one URL.
 * - **fonts**: `document.fonts`, a face at a time.
 * - **star**: three's loading manager.
 * - **posters**: <Posters />, for the work the tunnel opens on.
 * - **gpu**: <Warmup />, which counts programs as the driver links them.
 *
 * Every item only ever goes up, so the sum does too. One that failed counts as
 * done: there is nothing left to wait for.
 *
 * The rest of the page isn't in the count. {@link assetsSettled} covers all of it, for the part of
 * <Warmup /> that runs behind the page.
 *
 * A module store, not React state: it is read every frame, and nothing should
 * re-render for it.
 */

const MODEL_URL = "/models/test-material.glb";
const STAR_URL = "/textures/star.webp";

/**
 * What the model weighs. Hosts that compress it either don't say how much is
 * coming or give the compressed size, while the bytes counted are the
 * uncompressed ones. Only a floor for the total, so a model of another size
 * still counts, less evenly.
 */
const MODEL_BYTES = 791_384;

/** the model's share that is its download; the rest is its parse */
const DOWNLOADED = 0.95;

/** the page's two faces, as globals.css declares them */
const FACES = ['400 1em "Monument Normal"', '800 1em "Monument Extended"'];

const items: Record<LoadItem, number> = {
  js: 0,
  model: 0,
  fonts: 0,
  star: 0,
  posters: 0,
  gpu: 0,
};

/** the shares that apply to this visit */
const weights = { ...WEIGHTS[intro.mode === "tunnel" ? "tunnel" : "hero"] };

const state = {
  /** when any item last went up, for the intro's give-up */
  movedAt: 0,
  /** load events three's manager started, and how many of them have ended */
  started: 0,
  ended: 0,
  /** Suspense fallbacks in the scene that are up right now, and the hero's */
  suspended: 0,
  heroSuspended: 0,
};

/** Moves an item on. Never back. */
export function report(item: LoadItem, share: number) {
  const next = Math.min(1, share);
  if (!(next > items[item])) return;
  items[item] = next;
  state.movedAt = performance.now();
}

/* ---- three's loads -------------------------------------------------------- */

/**
 * Per URL, the starts not yet matched by an end. A GLTF starts twice (the
 * loader, then its file loader) and ends twice, the second time once it has
 * been parsed. A load that started before this module ran ends with nothing to
 * match, and is left out of the totals rather than driving them below zero.
 */
const open = new Map<string, number>();

function patchManager() {
  const m = THREE.DefaultLoadingManager as THREE.LoadingManager & {
    __loadProgress?: boolean;
  };
  // Fast Refresh evaluates this module again; wrap only once
  if (m.__loadProgress) return;
  m.__loadProgress = true;

  const itemStart = m.itemStart;
  const itemEnd = m.itemEnd;

  m.itemStart = (url: string) => {
    open.set(url, (open.get(url) ?? 0) + 1);
    state.started++;
    itemStart.call(m, url);
  };

  // `itemError` is always followed by this, so a failed load ends as well
  m.itemEnd = (url: string) => {
    const n = open.get(url) ?? 0;
    if (n > 0) {
      if (n === 1) open.delete(url);
      else open.set(url, n - 1);
      state.ended++;
    }
    if (n <= 1) {
      if (url.endsWith(MODEL_URL)) report("model", 1);
      else if (url.endsWith(STAR_URL)) report("star", 1);
    }
    itemEnd.call(m, url);
  };
}

function patchFileLoader() {
  const proto = THREE.FileLoader.prototype as THREE.FileLoader & {
    __loadProgress?: boolean;
  };
  if (proto.__loadProgress) return;
  proto.__loadProgress = true;

  const load = proto.load;

  proto.load = function (
    this: THREE.FileLoader,
    url,
    onLoad,
    onProgress,
    onError,
  ) {
    if (!url.endsWith(MODEL_URL)) {
      return load.call(this, url, onLoad, onProgress, onError);
    }

    const counted = (e: ProgressEvent) => {
      report("model", DOWNLOADED * (e.loaded / Math.max(e.total, MODEL_BYTES)));
      onProgress?.(e);
    };
    return load.call(this, url, onLoad, counted, onError);
  };
}

if (typeof window !== "undefined") {
  patchManager();
  patchFileLoader();

  // no ring, no star: out of the sum altogether, so the count starts at zero
  if (!window.matchMedia(STAR_MEDIA).matches) {
    delete weights.star;
    items.star = 1;
  }

  const fonts = document.fonts;
  let faces = 0;
  const faceIn = () => report("fonts", ++faces / FACES.length);
  for (const face of FACES) {
    if (fonts?.load) fonts.load(face).then(faceIn, faceIn);
    else faceIn();
  }
}

/* ---- Suspense, reported by <Pending /> ------------------------------------ */

export function suspenseStart(hero: boolean) {
  state.suspended++;
  if (hero) state.heroSuspended++;
}

export function suspenseEnd(hero: boolean) {
  state.suspended = Math.max(0, state.suspended - 1);
  if (hero) state.heroSuspended = Math.max(0, state.heroSuspended - 1);
}

/* ---- reading -------------------------------------------------------------- */

/** The real progress, 0..1. Only ever goes up. */
export function loadProgress() {
  let done = 0;
  let all = 0;
  for (const name in weights) {
    const weight = weights[name as LoadItem] ?? 0;
    done += weight * items[name as LoadItem];
    all += weight;
  }
  return done / all;
}

/** Everything the hero needs has arrived and is mounted; the GPU may not be. */
export function heroArrived() {
  return (
    items.model === 1 &&
    items.fonts === 1 &&
    items.star === 1 &&
    state.heroSuspended === 0
  );
}

/** Whether one item is all in. */
export function arrived(item: LoadItem) {
  return items[item] === 1;
}

/** Nothing left to wait for. */
export function loadReady() {
  for (const name in weights) if (!arrived(name as LoadItem)) return false;
  return true;
}

/** When the progress last moved, on `performance.now()`'s clock. */
export function loadMovedAt() {
  return state.movedAt;
}

/**
 * Whether everything the whole page has asked for has arrived: no loads in
 * flight, no fallback up, fonts in.
 */
export function assetsSettled() {
  return (
    items.fonts === 1 && state.started === state.ended && state.suspended === 0
  );
}
