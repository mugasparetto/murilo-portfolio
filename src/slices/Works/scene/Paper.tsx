"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";

import { smoothstep } from "../scene-core/path";
import { posterOnScreen, tunnelResources } from "../scene-core/resources";
import { detailScroll, tickDetailScroll } from "./detailScroll";
import { flight } from "./flight";
import { useCompactFlight } from "./flightPace";
import { cover } from "./Posters";
import { paper, settlePaper } from "./workDetail";

/**
 * The open work's poster, off the wall: peeled off it like paper and flown to
 * the left of the screen, where it stays while the work is open, and put back
 * when it closes. See ./WorksDetail for when, and for the rest of the screen.
 *
 * ── One sheet, two places ────────────────────────────────────────────────
 *
 * The sheet is the poster again (see `paperGeometry` in ../scene-core/geometry)
 * and every vertex of it has two places: where it is on the wall, and where it
 * is on the sheet laid flat in a frame this works out every frame. The shader
 * (`PAPER_VERT`) moves each vertex from one to the other — the corner nearest
 * where it is going first, the far one last — so it comes away from the wall
 * the way a poster does, and straightens out as it goes. While it is off, the
 * poster's own mesh is hidden, and the cells it hung on are bare grid.
 *
 * The frame flies from the poster's own (its middle, facing in off the wall)
 * to the slot ./WorksDetail measures off its markup, at a depth that keeps the
 * sheet the size it was on the wall: a real thing, brought nearer, rather than
 * a picture scaled up. On a phone, where the slot is narrow, that is further
 * down the tunnel; it is drawn over the tunnel either way.
 *
 * On the wall a poster is whatever shape its cells make, which changes with
 * how many works the tunnel holds; in the slot it is always {@link ASPECT}.
 * It changes shape on the way, keeping its area, and its picture is cropped
 * to whatever shape it is at.
 *
 * Laid out in view space, so the camera can sway under it and it holds its
 * place on the screen. It tilts a touch towards the pointer.
 *
 * Runs at 0.6 like <Posters />: after <Scene /> has placed the camera (0.5),
 * before the composer draws (1).
 */

/**
 * The sheet's shape once settled, width over height, whatever the poster's
 * on the wall. The slot in ./WorksDetail (`.detail-frame` in globals.css) is
 * drawn to the same shape.
 */
const ASPECT = 4 / 3;

/** how long the poster takes to come off and settle, and to go back, in s */
const OPEN_S = 0.95;
const CLOSE_S = 0.85;

/**
 * The share of the way at which the whole sheet is off the wall. The flight
 * has started long before: the pulled corner leads the sheet away while the
 * far one is still letting go, so coming off and flying are one movement.
 */
const PEEL = 0.9;

/**
 * How far the sheet's path bulges out square to the wall, as a share of the
 * whole way it travels: it leaves the wall face first and curves round towards
 * where it is going, rather than sliding along the wall — which reads as
 * nothing at the angle a side wall is seen at.
 */
const LIFT = 0.4;

/**
 * How much of the flight's ease leans towards leaving at once: 0 is a plain
 * smoothstep, which sits still at the start; 1 sets off at full speed.
 */
const LAUNCH = 0.9;

/**
 * How it sits once settled: turned a little, its left edge nearer than its
 * right and its top than its bottom, so it reads as a sheet in the tunnel
 * rather than a picture on the glass. Radians.
 */
const REST = new THREE.Euler(0.07, 0.2, -0.012);

/** how far it turns towards the pointer, in radians, and how fast, in s */
const TILT = { x: 0.06, y: 0.09, tc: 0.35 };

/**
 * The paper's give, as shares of its longer side: how far the pulled corner
 * curls up, how far the trailing edge drags, the turn it makes on the way,
 * in radians, and its ripple once settled.
 */
const BEND = 0.32;
const DRAG = 0.08;
const SPIN = { x: 0.22, y: 0.4 };
const FLUTTER = 0.006;

/**
 * A light from the top left, in view space, and how much it shades a bend —
 * against the sheet's own plane, so a flat sheet is its picture whichever way
 * it faces, and only its curl catches the light.
 */
const LIGHT = new THREE.Vector3(-0.35, 0.55, 1).normalize();
const SHADE = 0.8;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * The flight's ease: moving from the first frame, and a long settle into the
 * slot — a smoothstep leaned towards an ease-out by {@link LAUNCH}.
 */
const flightEase = (x: number) =>
  smoothstep(x) * (1 - LAUNCH) + (1 - (1 - x) ** 3) * LAUNCH;

export default function Paper({
  radial,
  count,
}: {
  radial: number;
  count: number;
}) {
  const size = useThree((s) => s.size);
  const compact = useCompactFlight();

  const scratch = useMemo(
    () => ({
      s0: new THREE.Vector3(),
      sx: new THREE.Vector3(),
      sy: new THREE.Vector3(),
      sn: new THREE.Vector3(),
      t0: new THREE.Vector3(),
      m: new THREE.Matrix4(),
      qs: new THREE.Quaternion(),
      qt: new THREE.Quaternion(),
      q: new THREE.Quaternion(),
      qSpin: new THREE.Quaternion(),
      e: new THREE.Euler(),
      corner: new THREE.Vector3(),
      rest: new THREE.Vector3(),
    }),
    [],
  );

  /** the pointer's pull, eased, and the corner the sheet is pulled by */
  const motion = useRef({
    tiltX: 0,
    tiltY: 0,
    /** the patch it was worked out for, and the corner, as signs on the sheet */
    grabFor: -1,
    gx: 1,
    gy: 1,
    still: false,
  });

  useEffect(() => {
    const m = motion.current;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => {
      m.still = mq.matches;
    };
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);

  // Whatever is off the wall goes back on it with this node.
  useEffect(
    () => () => {
      const live = tunnelResources(radial, count, compact);
      if (!live) return;
      live.paperMesh.visible = false;
      live.posterMeshes.forEach((mesh, k) => {
        mesh.visible = posterOnScreen(live.build.patches[k], compact);
      });
    },
    [radial, count, compact],
  );

  useFrame((state, delta) => {
    // The open work's panel moves first, so the slot below is read where the
    // panel is painted in this same frame — see ./detailScroll.
    tickDetailScroll(state.clock.elapsedTime * 1000);

    const live = tunnelResources(radial, count, compact);
    if (!live) return;

    const { paperMesh: mesh, paperMat: mat, posterMeshes, posterMats } = live;
    const patches = live.build.patches;
    const m = motion.current;
    const dt = Math.min(0.1, delta);

    // ── How far ─────────────────────────────────────────────────────────
    if (paper.t !== paper.to) {
      const opening = paper.to > paper.t;
      const step = m.still ? 1 : dt / (opening ? OPEN_S : CLOSE_S);
      paper.t = opening
        ? Math.min(paper.to, paper.t + step)
        : Math.max(paper.to, paper.t - step);
    }
    if (paper.t === paper.to) settlePaper();

    // back on the wall: the next time it comes off, it may be from elsewhere
    if (paper.t === 0) m.grabFor = -1;

    // the posters this screen hangs — see `posterOnScreen`

    let i = -1;
    if (paper.work >= 0) {
      i = patches.findIndex(
        (p) =>
          p.work === paper.work && p.image === 0 && posterOnScreen(p, compact),
      );
    }

    const out = i >= 0 && paper.t > 0 && flight.active;

    for (let k = 0; k < posterMeshes.length; k++) {
      const shown = posterOnScreen(patches[k], compact) && !(out && k === i);
      if (posterMeshes[k].visible !== shown) posterMeshes[k].visible = shown;
    }

    mesh.visible = out;
    if (!out) return;

    const patch = patches[i];
    const sheet = live.paperSheet(i);
    if (mesh.geometry !== sheet) mesh.geometry = sheet;

    const cam = state.camera as THREE.PerspectiveCamera;
    const view = cam.matrixWorldInverse;
    const W = patch.width;
    const H = patch.height;
    const t = paper.t;

    // its size settled: ASPECT, and as much paper as it had on the wall
    const restW = Math.sqrt(W * H * ASPECT);
    const restH = restW / ASPECT;

    // ── Where it starts: the poster's own frame, in view space ───────────
    const s = scratch;
    s.s0.copy(patch.centre).applyMatrix4(view);
    s.sx.copy(patch.right).transformDirection(view);
    s.sy.copy(patch.up).transformDirection(view);
    s.sn.copy(patch.inward).transformDirection(view);
    s.qs.setFromRotationMatrix(s.m.makeBasis(s.sx, s.sy, s.sn));

    // ── Where it settles ────────────────────────────────────────────────
    //
    // In the slot, as big as it fits — and at whatever depth makes that its
    // size on the wall.
    const slot =
      paper.slot.w > 0 && paper.slot.h > 0
        ? paper.slot
        : {
            x: size.width * 0.06,
            y: size.height * 0.14,
            w: size.width * 0.5,
            h: size.height * 0.7,
          };
    const tanH = Math.tan((cam.fov * Math.PI) / 360);
    const depth =
      (Math.max(restW / slot.w, restH / slot.h) * size.height) / (2 * tanH);
    const ndcX = ((slot.x + slot.w / 2) / size.width) * 2 - 1;
    // up with the panel's scroll, as it runs on into the work's pictures
    const top = slot.y - detailScroll.y;
    const ndcY = 1 - ((top + slot.h / 2) / size.height) * 2;
    s.t0.set(ndcX * depth * tanH * cam.aspect, ndcY * depth * tanH, -depth);

    m.tiltX += (state.pointer.x - m.tiltX) * (1 - Math.exp(-dt / TILT.tc));
    m.tiltY += (state.pointer.y - m.tiltY) * (1 - Math.exp(-dt / TILT.tc));
    s.e.set(REST.x - m.tiltY * TILT.x, REST.y + m.tiltX * TILT.y, REST.z);
    s.qt.setFromEuler(s.e);

    // ── The corner it is pulled by ──────────────────────────────────────
    //
    // The one nearest, on the screen, to where it is going, so the sheet
    // leads with it. Worked out once a work, on its way out, so it doesn't
    // change its mind as the camera sways.
    if (m.grabFor !== i) {
      let best = Infinity;
      const tx = s.t0.x / -s.t0.z;
      const ty = s.t0.y / -s.t0.z;

      for (const gx of [-1, 1]) {
        for (const gy of [-1, 1]) {
          s.corner
            .copy(s.s0)
            .addScaledVector(s.sx, (gx * W) / 2)
            .addScaledVector(s.sy, (gy * H) / 2);
          // a corner behind the camera is the furthest of all
          const z = Math.max(1e-3, -s.corner.z);
          const d = Math.hypot(s.corner.x / z - tx, s.corner.y / z - ty);
          const score = s.corner.z < 0 ? d : Infinity;
          if (score < best) {
            best = score;
            m.gx = gx;
            m.gy = gy;
          }
        }
      }
      m.grabFor = i;
    }

    // ── On the way ──────────────────────────────────────────────────────
    const fly = flightEase(clamp01(t));
    const swing = Math.sin(Math.PI * fly);

    // its shape on the way, from the wall's to the slot's
    const w = W + (restW - W) * fly;
    const h = H + (restH - H) * fly;
    const longest = Math.max(w, h);

    s.q.copy(s.qs).slerp(s.qt, fly);
    // It turns on the way, leading with its pulled corner.
    s.e.set(-m.gy * SPIN.x * swing, m.gx * SPIN.y * swing, 0);
    s.q.multiply(s.qSpin.setFromEuler(s.e));

    const u = mat.uniforms;
    // One curve: off the wall square to it, bending round into the slot — a
    // quadratic Bézier whose middle point stands out from the poster.
    s.corner.copy(s.s0).addScaledVector(s.sn, LIFT * s.s0.distanceTo(s.t0));
    const a = (1 - fly) * (1 - fly);
    const b = 2 * (1 - fly) * fly;
    const c = fly * fly;
    u.uO.value
      .copy(s.s0)
      .multiplyScalar(a)
      .addScaledVector(s.corner, b)
      .addScaledVector(s.t0, c);
    u.uX.value.set(1, 0, 0).applyQuaternion(s.q);
    u.uY.value.set(0, 1, 0).applyQuaternion(s.q);
    u.uN.value.set(0, 0, 1).applyQuaternion(s.q);

    u.uPeel.value = clamp01(t / PEEL);
    u.uSize.value.set(w, h);
    u.uGrab.value.set(m.gx * w, m.gy * h).normalize();
    // the curl comes in fast with the peel, and lets go over the flight
    u.uBend.value =
      BEND *
      longest *
      smoothstep(t / 0.15) *
      (1 - smoothstep((t - 0.2) / 0.65));
    u.uDrag.value = DRAG * longest * swing;
    u.uFlutter.value = FLUTTER * longest * smoothstep((t - 0.75) / 0.25);
    u.uTime.value = state.clock.elapsedTime;

    // ── Its look, carried over from the wall ────────────────────────────
    const wall = posterMats[i].uniforms;
    const hover = wall.uHover.value as number;

    u.uMap.value = wall.uMap.value;
    // the picture cropped to the shape it is now — the wall's own crop, until
    // the image is in
    const img = (wall.uMap.value as THREE.Texture | null)?.image as
      | { width: number; height: number }
      | undefined;
    if (img?.width) cover(img, w / h, u.uCrop.value);
    else u.uCrop.value.copy(wall.uCrop.value);
    u.uReady.value = wall.uReady.value;
    u.uOpacity.value = wall.uOpacity.value;
    u.uBorder.value = wall.uBorder.value;
    u.uGlow.value = wall.uGlow.value;
    u.uGlowWidth.value = wall.uGlowWidth.value;
    u.uGlowInner.value = wall.uGlowInner.value;
    u.uColor.value = Math.max(
      hover,
      wall.uColor.value as number,
      smoothstep(t / 0.3),
    );
    u.uFrame.value = hover * (1 - smoothstep(t / 0.12));

    // the sheet's own plane, turned to the camera (at the origin, in view
    // space) as the shader's facet normals are
    s.rest.copy(u.uN.value);
    if (s.rest.dot(u.uO.value) > 0) s.rest.negate();
    u.uLight.value.copy(LIGHT);
    u.uRest.value = Math.max(0, s.rest.dot(LIGHT));
    u.uShade.value = SHADE * smoothstep(t / 0.15);
  }, 0.6);

  const live = tunnelResources(radial, count, compact);
  if (!live) return null;

  // the mesh outlives this node — see ../scene-core/resources
  return <primitive object={live.paperMesh} dispose={null} />;
}
