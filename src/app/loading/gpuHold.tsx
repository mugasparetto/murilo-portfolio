"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import * as THREE from "three";

import { intro, subscribeIntro } from "./intro";

/**
 * Keeps parts of the scene out of the frame until the GPU has their programs.
 *
 * A program drawn before the driver has linked it is waited for on the main
 * thread. The canvas's first frame drew the whole hero, and on a cold profile
 * that was 2.9s in one task (2026-12-29, the Radeon 780M; the terrain's cut
 * face alone took 1.3s): no count, no fluid, nothing. Now that frame is only
 * the door. The rest is handed to the driver by <Warmup />, which links it in
 * the background, and joins the frame part by part as each one is ready. They
 * join unseen: the intro has their lines dark and no light on them yet.
 *
 * Hidden, never unmounted. The hero's parts only while the intro is loading:
 * with no intro, or once the reveal has started, they are plain groups. The
 * rest ({@link LateName}) whenever they are mounted.
 */

/** the parts <Warmup /> counts; the figure and the ring come with their files */
export type HeroPart = "ground" | "sky" | "figure" | "ring";

/**
 * The slow ones, which are not counted, and nothing waits for them, the reveal
 * included. Each joins when it is ready, whatever the page is doing by then,
 * so a visitor who gets there first isn't stopped in their tracks:
 *
 * - `curtain`: the terrain's cut face. It takes as long to link as all the
 *   hero's others together, and only shows in the handover to About;
 * - `grid`: About's, which works that same cut out;
 * - `head` and `contact`: About's face and the contact's figure, which come
 *   with their files, after the intro.
 */
export type LateName = "curtain" | "grid" | "head" | "contact";

export type HoldName = HeroPart | LateName;

const LATE = new Set<HoldName>(["curtain", "grid", "head", "contact"]);

export type Hold = {
  name: HoldName;
  /** joins when it is ready and not before: see {@link LateName} */
  late: boolean;
  group: THREE.Group;
  /** materials still being linked; null before it has been handed over */
  linking: Set<THREE.Material> | null;
  /** a late one's objects still to be handed over, by material */
  links?: THREE.Object3D[][];
  /** how many there were, and when they were handed over */
  total: number;
  since: number;
  open: boolean;
};

const holds = new Set<Hold>();
const waiting = new Set<Hold>();
const failed = new Set<HeroPart>();

/** Every part mounted so far. <Warmup /> reads it each frame while loading. */
export function gpuHolds(): ReadonlySet<Hold> {
  return holds;
}

/** The late ones still to join: empty at rest, which is all it is read for. */
export function lateHolds(): ReadonlySet<Hold> {
  return waiting;
}

export function openHold(hold: Hold) {
  hold.open = true;
  hold.group.visible = true;
  waiting.delete(hold);
}

/** Its file never came, so the part never will: nothing should wait for it. */
export function failHold(name: HeroPart) {
  failed.add(name);
}

export function holdFailed(name: HeroPart) {
  return failed.has(name);
}

/** Whether the ground is in the frame, for the door's light to land on. */
export function groundOpen() {
  if (intro.phase !== "load") return true;
  for (const hold of holds) if (hold.name === "ground") return hold.open;
  return false;
}

/* ---- whole sections, for a page that opens down the tunnel ---------------- */

const heldSections = new Set<THREE.Object3D>();

/**
 * Keeps a section out of the frame while the page loads, for a page that opens
 * down the tunnel: nothing shows behind the count, and the canvas's first frame
 * would have waited for every program of every section. <Warmup /> lets the
 * tunnel in once it is linked, and the rest comes back with the reveal.
 *
 * A ref for the section's outer group (see <SceneManager />), so it is hidden
 * before the first frame that would draw it.
 */
export function holdSection(section: THREE.Object3D | null) {
  if (!section || intro.mode !== "tunnel" || intro.phase !== "load") return;
  section.visible = false;
  heldSections.add(section);
}

export function openSection(section: THREE.Object3D) {
  if (heldSections.delete(section)) section.visible = true;
}

// whatever is still held when the reveal starts comes in with it, ready or not
subscribeIntro(() => {
  if (intro.phase === "load") return;
  for (const hold of holds) if (!hold.late) openHold(hold);
  for (const section of heldSections) openSection(section);
});

/* ---- scenes of their own ------------------------------------------------- */

/**
 * Something the hero draws outside the scene, into a texture, so that nothing
 * walking the scene would find it: linked along with the part it belongs to.
 */
export type SideScene = {
  scene: THREE.Object3D;
  camera: THREE.Camera;
  hold: HeroPart;
};

const sideScenes = new Set<SideScene>();

export function addSideScene(side: SideScene) {
  sideScenes.add(side);
  return () => {
    sideScenes.delete(side);
  };
}

export function gpuSideScenes(): ReadonlySet<SideScene> {
  return sideScenes;
}

export default function GpuHold({
  name,
  children,
}: {
  name: HoldName;
  children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);

  // before the frame that would draw it
  useLayoutEffect(() => {
    const group = ref.current;
    const late = LATE.has(name);
    if (!group || (!late && intro.phase !== "load")) return;

    const hold: Hold = {
      name,
      late,
      group,
      linking: null,
      total: 0,
      since: 0,
      open: false,
    };
    group.visible = false;
    holds.add(hold);
    if (late) waiting.add(hold);

    return () => {
      holds.delete(hold);
      waiting.delete(hold);
      group.visible = true;
    };
  }, [name]);

  return <group ref={ref}>{children}</group>;
}
