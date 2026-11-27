"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import {
  emergence,
  lerp,
  makeFrame,
  sightline,
  smoothstep,
} from "../scene-core/path";
import { TUNNEL } from "../scene-core/presets";
import { SEGMENTS_PER_CARD, tunnelResources } from "../scene-core/resources";
import {
  focusOf,
  STACK,
  stackAxis,
  stackFocus,
  stackPhase,
  stackPlan,
} from "../scene-core/stack";
import {
  cardFit,
  GROWTH_AFTER,
  stackFit,
  type CardFit,
  type StackFit,
} from "./cardFit";
import { cardSlot } from "./cardSlots";
import { flight } from "./flight";

/**
 * The cards, and the cells they come out of.
 *
 * Three things move together here, and they have to agree to the pixel or the
 * illusion goes: the patch of grid that lights up on the wall, four beams
 * leaving its corners, and a card sitting on the plane those beams arrive at.
 * The first two are geometry. The third is markup — see ./WorksCards for why —
 * so it is placed by projecting the same four corners the beams end on.
 *
 * That is the whole trick to the alignment. The card's corners are built by
 * stepping along the camera's own right and up vectors, so whatever the camera
 * is doing they project to an *axis-aligned* screen rectangle; a `translate`
 * and a `scale` then land the element exactly on it, with no perspective
 * transform on the element and no rounding to argue about.
 *
 * How big that rectangle is, and how far off the wall the card comes, depends
 * on the screen — see ./cardFit. This writes the layout size it settles on
 * onto the markup, and the plane is sized to land at exactly that.
 *
 * Runs at priority 0.6: after <Scene /> has placed the camera at 0.5, before
 * <EffectComposer /> draws with it at 1. See <Scene />, where that ordering is
 * set out at length — it is what keeps the markup and the geometry in the same
 * frame as each other.
 *
 * ── A stack's cards are panels, not billboards ───────────────────────────
 *
 * On a preset with a stack (see ../scene-core/stack) the cards stand across
 * the tube in a row, and the camera swings round to see them from the side.
 * Turned to face the camera, as a wall card is, a row seen from the side would
 * read as tiles fanned out rather than panels one behind another. So a stack
 * card keeps its plane square to the axis, and the markup is put on it with a
 * projective `matrix3d` taken from where its four corners land on screen —
 * exact for a flat panel, and still no 3D context on the page for it. Seen
 * straight on, as the first card is when it lands, that matrix has no
 * perspective in it at all, and the card lands at its layout size.
 *
 * Bar the card in focus (see `face` in ../scene-core/stack): that one turns
 * about its upright to face the camera, so it reads flat on the screen while
 * the rest keep to the row.
 *
 * Each one stands up out of a slot in the floor, so the part still under the
 * floor is cut off with a `clip-path` along the tube's round floor.
 */

/** the CSS `matrix3d` taking a `w` by `h` box onto a screen quad: TL, TR, BR, BL */
function quadMatrix(w: number, h: number, p: { x: number; y: number }[]) {
  const [p0, p1, p2, p3] = p;

  // the unit square onto the quad — Heckbert's closed form
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;

  let g = 0;
  let k = 0;

  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const dx1 = p1.x - p2.x;
    const dx2 = p3.x - p2.x;
    const dy1 = p1.y - p2.y;
    const dy2 = p3.y - p2.y;
    const det = dx1 * dy2 - dx2 * dy1;

    g = (sx * dy2 - dx2 * sy) / det;
    k = (dx1 * sy - sx * dy1) / det;
  }

  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + k * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + k * p3.y;

  // then the box onto the unit square, folded into the first two columns
  return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${p0.x},${p0.y},0,1)`;
}

/** points along the floor's curve the clip follows */
const CLIP_STEPS = 16;

/**
 * The part of a stack card above the floor, as a `clip-path` in the card's
 * own px — or none, once it is clear of the floor all the way across.
 *
 * The floor is the bottom of the tube's circle, so it is highest under the
 * card's two edges and lowest under its middle: a card coming up shows its
 * top edge as an arch first, the middle before the corners.
 *
 * `across` is how much of the card's width runs across the tube: 1 square to
 * the axis, less once it has turned to face the camera, which brings its
 * edges in over lower floor.
 */
function floorClip(y: number, fit: StackFit, tube: number, across: number) {
  const { w, h, hw, hh } = fit;
  const reach = hw * across;

  if (y - hh >= -Math.sqrt(Math.max(0, tube * tube - reach * reach))) {
    return "";
  }

  const top = y + hh;
  const pts = ["0 0", `${w}px 0`];

  for (let k = 0; k <= CLIP_STEPS; k++) {
    // from the card's right edge to its left, along the tube's side axis
    const x = hw - (2 * hw * k) / CLIP_STEPS;
    const floor = -Math.sqrt(Math.max(0, tube * tube - (x * across) ** 2));
    const py = Math.min(h, Math.max(0, ((top - floor) / (2 * hh)) * h));

    pts.push(`${(((x + hw) / (2 * hw)) * w).toFixed(1)}px ${py.toFixed(1)}px`);
  }

  return `polygon(${pts.join(",")})`;
}

export default function TunnelCards({
  radial,
  count,
}: {
  radial: number;
  count: number;
}) {
  const size = useThree((s) => s.size);
  const res = tunnelResources(radial, count);

  const scratch = useMemo(
    () => ({
      frame: makeFrame(),
      anchor: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      back: new THREE.Vector3(),
      fwd: new THREE.Vector3(),
      tmp: new THREE.Vector3(),
      /** a stack card's own right and the way it faces, once turned */
      face: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      /** the tube's up × side: where a card's right goes as it turns */
      across: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
      corners: [
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      ],
      ndc: new THREE.Vector3(),
      screen: [
        new THREE.Vector2(),
        new THREE.Vector2(),
        new THREE.Vector2(),
        new THREE.Vector2(),
      ],
    }),
    [],
  );

  /** whether each card is laid out, so `display` is only written on a change */
  const shown = useRef<boolean[]>([]);

  /** the fit each card's size was last written for, likewise */
  const sized = useRef<(CardFit | StackFit | null)[]>([]);

  /** a stack card's floor clip and stacking order, as last written */
  const clipped = useRef<string[]>([]);
  const layered = useRef<number[]>([]);

  /** whether each card is marked as the one in focus, as last written */
  const focused = useRef<boolean[]>([]);

  useFrame((state) => {
    // for <Scene />'s reason: a frame callback may not write to anything it
    // closed over from render
    const live = tunnelResources(radial, count);
    if (!live) return;

    const { path, build, beams, patchMats } = live;

    const pos = beams.attributes.position.array as Float32Array;
    const col = beams.attributes.color.array as Float32Array;
    let n = 0;

    const put = (x: THREE.Vector3, y: THREE.Vector3, g: number) => {
      pos[n] = x.x;
      pos[n + 1] = x.y;
      pos[n + 2] = x.z;
      pos[n + 3] = y.x;
      pos[n + 4] = y.y;
      pos[n + 5] = y.z;
      // the beams' own colour, dimmed by `g` — over black that is the fade
      col[n] = col[n + 3] = g * 0.55;
      col[n + 1] = col[n + 4] = g * 0.89;
      col[n + 2] = col[n + 5] = g;
      n += 6;
    };

    const hide = (i: number) => {
      if (!shown.current[i]) return;

      const el = cardSlot(i);
      if (el) el.style.display = "none";
      shown.current[i] = false;
    };

    // `data-focused` is what shows a card's actions (see <WorksCards />)
    const markFocus = (el: HTMLElement, i: number, on: boolean) => {
      if (focused.current[i] === on) return;
      el.toggleAttribute("data-focused", on);
      focused.current[i] = on;
    };

    if (!flight.active) {
      for (let i = 0; i < build.patches.length; i++) {
        hide(i);
        patchMats[i].lines.opacity = 0;
        patchMats[i].fill.opacity = 0;
      }

      beams.setDrawRange(0, 0);
      return;
    }

    const camera = state.camera as THREE.PerspectiveCamera;
    const reach = TUNNEL.fogFar * TUNNEL.scale;

    camera.matrixWorld.extractBasis(scratch.right, scratch.up, scratch.back);
    scratch.fwd.copy(scratch.back).negate();

    const flush = () => {
      beams.attributes.position.needsUpdate = true;
      beams.attributes.color.needsUpdate = true;
      beams.setDrawRange(0, n / 3);
    };

    const plan = stackPlan(path, build.patches);

    if (plan) {
      const ph = stackPhase(plan, flight.s);
      const sf = stackFit(plan.land, size.width, size.height, camera.fov);
      const tube = plan.tube;
      const rest = STACK.rest * tube;
      const near = 0.1 * tube;

      // The card nearest the middle of the screen stands at rest; the rest
      // sit a little lower. See `dip` in ../scene-core/stack.
      const at = stackFocus(plan, flight.s, ph.swing);
      const restOf = (focus: number) => rest - STACK.dip * tube * (1 - focus);

      // The first card's middle, rising from where its top edge is level with
      // the floor's lowest point to where it rests.
      const y0 = lerp(-tube - sf.hh, restOf(focusOf(0, at)), ph.rise);
      const d0 = plan.cardS[0] - flight.s;

      // The turn about the tube's up that takes a card's right, square to the
      // axis, onto the camera's right laid level: what a card turns by to
      // face the camera. Read off the camera itself, sway and all, so the one
      // that does stays square to the screen. See `face` in ../scene-core/stack.
      scratch.across.crossVectors(plan.up, plan.side);
      scratch.a
        .copy(scratch.right)
        .addScaledVector(plan.up, -scratch.right.dot(plan.up));
      const turn = Math.atan2(
        scratch.a.dot(scratch.across),
        scratch.a.dot(plan.side),
      );

      const corners = scratch.corners;

      for (let i = 0; i < build.patches.length; i++) {
        const patch = build.patches[i];
        const mat = patchMats[i];
        const di = plan.cardS[i] - flight.s;
        const focus = focusOf(i, at);
        const lit = lerp(i < at ? STACK.dimPast : STACK.dimAhead, 1, focus);

        // its right, turned towards the camera as far as it is in focus
        const yaw = turn * STACK.face * focus;
        const cos = Math.cos(yaw);
        scratch.face
          .copy(plan.side)
          .multiplyScalar(cos)
          .addScaledVector(scratch.across, Math.sin(yaw));
        scratch.normal.crossVectors(scratch.face, plan.up);

        // The rest come up with the first, kept behind it: a card further off
        // shows its top edge higher on screen at the same height, so each is
        // held low enough that its edge is never above the first's. Seen from
        // the axis, that is every edge — the card is narrower on screen and its
        // floor is higher. Once the first is up each is at its own rest, which
        // is a little lower for a card out of focus.
        const y =
          i === 0
            ? y0
            : ph.rise >= 1 || d0 <= 0
              ? restOf(focus)
              : Math.min(restOf(focus), ((y0 + sf.hh) * di) / d0 - sf.hh);

        stackAxis(plan, plan.cardS[i], scratch.anchor).addScaledVector(
          plan.up,
          y,
        );

        const depth = scratch.tmp
          .copy(scratch.anchor)
          .sub(camera.position)
          .dot(scratch.fwd);

        // Faded out as the camera closes in on it — how far the camera is from
        // the nearest point of the card, which is along the axis while the
        // camera is within the card's width and off its edge while it is out
        // beside it. See `fadeFrom` in ../scene-core/stack.
        scratch.tmp.copy(camera.position).sub(scratch.anchor);
        const offEdge = Math.max(
          0,
          Math.abs(scratch.tmp.dot(scratch.face)) - sf.hw,
        );
        const offTop = Math.max(0, Math.abs(scratch.tmp.dot(plan.up)) - sf.hh);
        const along = scratch.tmp.dot(scratch.normal);
        const nearest = Math.sqrt(
          along * along + offEdge * offEdge + offTop * offTop,
        );
        const close = smoothstep(
          (nearest / tube - STACK.fadeTo) / (STACK.fadeFrom - STACK.fadeTo),
        );

        // The first slot lights as its card comes up; the rest as the swing
        // shows them, not before, or they would light the floor beyond the
        // first card while the cards on them were still being kept hidden.
        // And all of it goes with the card when the camera closes in, and dims
        // with it out of focus.
        const light = (i === 0 ? ph.slot : ph.shown) * close * lit;

        mat.lines.opacity = Math.min(1, light * 1.5) * 0.95;
        mat.fill.opacity = light * 0.16;

        // the panel, square to the axis unless turned: TL, TR, BR, BL
        corners[0]
          .copy(scratch.anchor)
          .addScaledVector(scratch.face, -sf.hw)
          .addScaledVector(plan.up, sf.hh);
        corners[1]
          .copy(scratch.anchor)
          .addScaledVector(scratch.face, sf.hw)
          .addScaledVector(plan.up, sf.hh);
        corners[2]
          .copy(scratch.anchor)
          .addScaledVector(scratch.face, sf.hw)
          .addScaledVector(plan.up, -sf.hh);
        corners[3]
          .copy(scratch.anchor)
          .addScaledVector(scratch.face, -sf.hw)
          .addScaledVector(plan.up, -sf.hh);

        if (light > 0.005) {
          // The slot's corners run near-right, near-left, far-left, far-right
          // (see ../scene-core/geometry: rows go along the spine, columns round
          // the tube, and at the floor round the tube is towards the left). So
          // each side of the slot sends its two beams up to the card's foot on
          // that side.
          put(patch.corners[0], corners[2], light * 0.5);
          put(patch.corners[1], corners[3], light * 0.5);
          put(patch.corners[2], corners[3], light * 0.5);
          put(patch.corners[3], corners[2], light * 0.5);
          for (let c = 0; c < 4; c++)
            put(corners[c], corners[(c + 1) % 4], light);
        } else {
          for (let z = 0; z < SEGMENTS_PER_CARD; z++) {
            put(patch.centre, patch.centre, 0);
          }
        }

        const el = cardSlot(i);
        if (!el) continue;

        // all of it still under the floor
        if (y + sf.hh <= -tube + 1e-3) {
          hide(i);
          continue;
        }

        // Every corner well in front of the camera, or the projection folds.
        // Alongside the row this is only ever a card the camera has gone past,
        // and by then it is off the left of the frame: the camera is out to
        // the side, never in the cards' way, so nothing needs fading out.
        let behind = false;
        for (let c = 0; c < 4; c++) {
          if (
            scratch.tmp.copy(corners[c]).sub(camera.position).dot(scratch.fwd) <
            near
          ) {
            behind = true;
          }
        }
        if (behind) {
          hide(i);
          continue;
        }

        // the wall's own fade, for the cards furthest along the row
        const fog = Math.min(1, Math.max(0, (reach - depth) / (reach * 0.4)));
        const alpha = fog * close * lit * (1 - flight.submersion);

        if (alpha < 0.01) {
          hide(i);
          continue;
        }

        for (let c = 0; c < 4; c++) {
          scratch.ndc.copy(corners[c]).project(camera);
          scratch.screen[c].set(
            (scratch.ndc.x * 0.5 + 0.5) * size.width,
            (-scratch.ndc.y * 0.5 + 0.5) * size.height,
          );
        }

        if (sized.current[i] !== sf) {
          el.style.width = `${sf.w}px`;
          el.style.height = `${sf.h}px`;
          sized.current[i] = sf;
        }

        // The nearest card on top: the markup is in work order, which is front
        // to back, so later ones would otherwise cover earlier ones. Bar the
        // card in focus, which goes over everything — otherwise the dimmed one
        // before it, nearer and overlapping it alongside the row, would lay a
        // veil over its near side. It takes the top halfway through the
        // hand-over, when both are down and dimmed, so the swap barely shows.
        const z =
          i === Math.round(at)
            ? build.patches.length + 1
            : build.patches.length - i;
        if (layered.current[i] !== z) {
          el.style.zIndex = String(z);
          layered.current[i] = z;
        }

        // Its actions, while it is mostly up. Past halfway down the hand-over
        // has none marked, so one card's buttons go before the next's come.
        markFocus(el, i, focus > 0.5);

        const clip = floorClip(y, sf, tube, Math.abs(cos));
        if (clipped.current[i] !== clip) {
          el.style.clipPath = clip;
          clipped.current[i] = clip;
        }

        if (!shown.current[i]) {
          el.style.display = "flex";
          shown.current[i] = true;
        }

        el.style.transform = quadMatrix(sf.w, sf.h, scratch.screen);
        el.style.opacity = alpha.toFixed(3);
      }

      flush();
      return;
    }

    // cached on the viewport, so a few compares on every frame but the one
    // after a resize
    const fit = cardFit(
      path,
      build.patches,
      count,
      size.width,
      size.height,
      camera.fov,
    );

    for (let i = 0; i < build.patches.length; i++) {
      const patch = build.patches[i];
      const mat = patchMats[i];

      const e = emergence(patch.s - flight.s, patch.aim, path.scale);

      mat.lines.opacity = Math.min(1, e * 1.5) * 0.95;
      mat.fill.opacity = e * 0.16;

      if (e < 0.01) {
        hide(i);
        for (let z = 0; z < SEGMENTS_PER_CARD; z++) {
          put(patch.centre, patch.centre, 0);
        }
        continue;
      }

      // push the card off the wall, towards the axis, as far as it needs to
      // come to fit the screen
      scratch.anchor
        .copy(patch.centre)
        .addScaledVector(
          patch.inward,
          smoothstep(e) * patch.tube * fit.push[i],
        );

      const depth = scratch.tmp
        .copy(scratch.anchor)
        .sub(camera.position)
        .dot(scratch.fwd);

      // Up to its landing the card is a plain plane, growing as it is
      // approached. Past it, the plane shrinks with the distance left, so the
      // card holds close to the size it landed at — see GROWTH_AFTER.
      const land = fit.depth[i];
      const hold =
        depth < land
          ? Math.pow(Math.max(depth, 1e-3) / land, 1 - GROWTH_AFTER)
          : 1;
      const hw = fit.hw[i] * hold;
      const hh = fit.hh[i] * hold;

      const corners = scratch.corners;
      corners[0]
        .copy(scratch.anchor)
        .addScaledVector(scratch.right, -hw)
        .addScaledVector(scratch.up, hh);
      corners[1]
        .copy(scratch.anchor)
        .addScaledVector(scratch.right, hw)
        .addScaledVector(scratch.up, hh);
      corners[2]
        .copy(scratch.anchor)
        .addScaledVector(scratch.right, hw)
        .addScaledVector(scratch.up, -hh);
      corners[3]
        .copy(scratch.anchor)
        .addScaledVector(scratch.right, -hw)
        .addScaledVector(scratch.up, -hh);

      for (let c = 0; c < 4; c++) put(patch.corners[c], corners[c], e * 0.5);
      for (let c = 0; c < 4; c++) put(corners[c], corners[(c + 1) % 4], e);

      const el = cardSlot(i);
      if (!el) continue;

      // behind the camera, where `project` would fold it back into frame
      if (depth < 0.5) {
        hide(i);
        continue;
      }

      // Fade over the distance the geometry fades over, hide anything still
      // round a corner, and go with the water once it has closed over. The
      // sightline is the one thing the 3D parts don't need: they depth-test
      // against the shell, and DOM cannot.
      const fade = Math.min(1, Math.max(0, (reach - depth) / (reach * 0.4)));
      const alpha =
        smoothstep(e) *
        fade *
        sightline(
          path,
          camera.position,
          flight.s,
          scratch.anchor,
          patch.s,
          scratch.frame,
        ) *
        (1 - flight.submersion);

      if (alpha < 0.01) {
        hide(i);
        continue;
      }

      scratch.a.copy(corners[0]).project(camera);
      scratch.b.copy(corners[2]).project(camera);

      const x0 = (scratch.a.x * 0.5 + 0.5) * size.width;
      const y0 = (-scratch.a.y * 0.5 + 0.5) * size.height;
      const x1 = (scratch.b.x * 0.5 + 0.5) * size.width;
      const y1 = (-scratch.b.y * 0.5 + 0.5) * size.height;

      if (sized.current[i] !== fit) {
        el.style.width = `${fit.w}px`;
        el.style.height = `${fit.h}px`;
        sized.current[i] = fit;
      }

      // on the wall there is no one card in focus, so every card has its actions
      markFocus(el, i, true);

      if (!shown.current[i]) {
        el.style.display = "flex";
        shown.current[i] = true;
      }

      const scale = Math.abs(x1 - x0) / fit.w;
      const left = Math.min(x0, x1).toFixed(1);
      const top = Math.min(y0, y1).toFixed(1);

      el.style.transform = `translate(${left}px,${top}px) scale(${scale.toFixed(4)})`;
      el.style.opacity = alpha.toFixed(3);
    }

    flush();
  }, 0.6);

  if (!res) return null;

  return (
    <>
      {res.build.patches.map((patch, i) => (
        <group key={i}>
          <mesh
            geometry={patch.fill}
            material={res.patchMats[i].fill}
            renderOrder={2}
            frustumCulled={false}
            dispose={null}
          />
          <lineSegments
            geometry={patch.lines}
            material={res.patchMats[i].lines}
            renderOrder={3}
            frustumCulled={false}
            dispose={null}
          />
        </group>
      ))}

      <lineSegments
        geometry={res.beams}
        material={res.beamMat}
        renderOrder={4}
        frustumCulled={false}
        dispose={null}
      />
    </>
  );
}
