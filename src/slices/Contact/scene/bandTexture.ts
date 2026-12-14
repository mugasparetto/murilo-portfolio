"use client";

import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";

import { loadFontFamily } from "@/slices/Hero/scene/CircularText";

/**
 * The texture for the contact's "available for new projects" band below
 * `lg`: the line once, in white (the material tints it), as tall as the
 * band's box and exactly one line wide, so it repeats without a seam (the
 * line ends on its own space). ./ContactScene scrolls it by its offset.
 *
 * In the canvas rather than a CSS marquee: iOS Safari paints a wide moving
 * DOM layer in tiles on the main thread, which the scene keeps busy, and the
 * band showed cut off and jumping.
 */

/** Texture height in px: the band is at most ~110 device px tall (52px at 2x, 35px at 3x). */
const HEIGHT = 128;

export type BandTexture = {
  texture: THREE.CanvasTexture;
  /** width over height of one line */
  aspect: number;
};

export function useBandTexture(text: string, font: string) {
  const [family, setFamily] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadFontFamily(font).then((loaded) => {
      if (!cancelled) setFamily(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [font]);

  const band = useMemo<BandTexture | null>(() => {
    if (!family) return null;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // as the DOM would set it at `leading-none`: a 1em box, the font's size
    // the box's height, the caps centred in it
    const font = `${HEIGHT}px "${family}"`;
    ctx.font = font;
    const metrics = ctx.measureText(text);
    const width = Math.ceil(metrics.width);

    canvas.width = width;
    canvas.height = HEIGHT;

    // resizing the canvas reset its state
    ctx.font = font;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";
    const ascent = metrics.actualBoundingBoxAscent;
    const descent = metrics.actualBoundingBoxDescent;
    ctx.fillText(text, 0, (HEIGHT + ascent - descent) / 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    return { texture, aspect: width / HEIGHT };
  }, [family, text]);

  useEffect(() => () => band?.texture.dispose(), [band]);

  return band;
}
