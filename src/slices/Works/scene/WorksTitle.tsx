"use client";

import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";

import { ABOUT_POSE, poseFrame } from "@/app/components/poses";
import { BREAKPOINTS, useBreakpoints } from "@/app/hooks/breakpoints";
import { titleWidth } from "@/slices/Hero/scene/Name";

import { tunnelPath, WALL_Z } from "../scene-core/presets";
import { crownTable, wallSheet } from "../scene-core/titleSheet";
import { makeTitleMaterial } from "../scene-core/tunnelShader";

/**
 * The section's title, printed on the wall where it curls.
 *
 * The gap between the About section and the first card is the throat: the flat
 * wall rolling over into the tube, which is the most striking thing the flight
 * does and, until this, had nothing on it. So the title goes there. It rises
 * into frame as the About column leaves, and its echoes run on down the wall
 * after it — over the bend and along the ceiling into the tube — so that by the
 * time the caps have gone off the top of the screen, the wake is what is
 * streaming overhead, thinning out towards the first card.
 *
 * The block is the one the hero name and the About title are built from —
 * solid caps in Monument Extended with stroked echoes under them, cut off at
 * their tops — so the three sections read as one set of headings. Solid here
 * where the About title is a ghost: that one sits behind the head as a
 * backdrop, and this one *is* the picture for the stretch it is on screen.
 *
 * Geometry rather than an overlay because it has to bend; see
 * ../scene-core/titleSheet for how the sheet follows the wall, and the title
 * shader in ../scene-core/tunnelShader for how one line of type becomes the
 * whole block.
 *
 * Below `lg` it is set as a column instead, solid, without the echoes — see
 * {@link STACK_GAP}.
 */

/** what the block says — the same word the nav links to this section with */
const TEXT = "WORKS";

const FONT_FAMILY = '"Monument Extended"';
const FONT_WEIGHT = 800;

/** px the glyphs are typeset at before the art is scaled to the texture */
const NOMINAL = 400;

/** texture width in texels; the height is one line of type */
const TEX_W = 2048;

/**
 * Below `lg` the word is set as a column, one letter a line, and printed solid
 * with no echoes: on a narrow screen one line of it is a sliver across the
 * throat, and the stack fills the wall it has instead.
 *
 * Lines are spaced the way the hero name's stacked lines are, and each letter
 * is centred on the widest. The texture is the column's height long, so its
 * long side gets the texels.
 */
const STACK_GAP = 0.2;
const STACK_TEX = 4096;

/**
 * The column's widest letter, as a share of the screen's width. Narrower than
 * the line's block: at the line's fill the W alone came close to the screen's
 * height on a landscape tablet, and the column ran on for screens after it.
 */
const STACK_FILL = 0.7;

/**
 * {@link TOP} for the column: next to nothing past the curl, so the W starts
 * rising in on the frame the flight takes over. The margin `TOP` keeps is for
 * the pointer sway, and below `lg` there is little of it — none at all below
 * `md`, a tablet's from `md` up.
 */
const STACK_TOP = 20;

/**
 * The hero name's echoes, unchanged — see `ECHOES` in ../../Hero/scene/Name.
 * `gap` is the baseline offset under the title's own, `reveal` the share of the
 * caps left showing above the echo's baseline; both in cap heights.
 */
const ECHOES = [
  { gap: 0.97, reveal: 0.75 },
  { gap: 1.62, reveal: 0.44 },
  { gap: 2.04, reveal: 0.22 },
];

/**
 * The wake that carries on after them, down the bend and along the ceiling.
 *
 * Laid out in world units along the wall rather than in cap heights, because
 * what it has to do is a fact about the tunnel — reach the far end of the
 * throat — and a phone's caps are a quarter the size of a desktop's. So it ends
 * at {@link WAKE_END} on every screen, at {@link WAKE_PITCH} where that fits in
 * {@link WAKE_MAX} echoes and spaced out further where it doesn't.
 *
 * It carries on the progression the hero's three set up rather than repeating
 * the last of them: each slice a little thinner than the one before, starting
 * below the third's reveal, and dimmer — starting well under the hero's
 * brightness and going all the way out, so it dissolves into the grid rather
 * than stopping. At the third's brightness the whole wake read as a ladder of
 * that one echo, which is a pattern, not a wake.
 */
const WAKE_PITCH = 0.35;
const WAKE_MAX = 12;
/** crown arc length past the curl where the wake's last echo sits, world units */
const WAKE_END = 1500;
/** reveal from, to; brightness from, to */
const WAKE_TAPER: [number, number, number, number] = [0.12, 0.05, 0.55, 0];

/** echo outline width, in cap heights — the hero's */
const ECHO_STROKE = 0.015;

/** how far below an echo's baseline its cut reaches, in cap heights */
const CLIP_SLOP = 0.1;

/** clear border round the line, in cap heights, so mip levels don't bleed */
const PAD = 0.08;

/**
 * Where the caps' top edge sits, as arc length along the crown past the point
 * where the wall starts to curl, in world units.
 *
 * That point is the foot of the screen on the frame the flight takes over —
 * the opening wall is solved to put it there — so anything past it is still
 * below the fold when the tunnel first draws, and the title rises in rather
 * than popping on. A little past it, for the pointer sway's sake.
 */
const TOP = 160;

/** how the two layers are weighted — see the title shader */
const FILL = 0.1;
const STROKE = 0.1;

/** sheet resolution: rows enough to follow the bend, columns for the wrap */
const COLS = 64;
const ROWS = 192;

/** in off the surface, clear of the shell's chords — see `SheetOptions.inset` */
const INSET = 8;

type TitleArt = {
  texture: THREE.DataTexture;
  /** the ink's width, and the cap height, as shares of the texture's width */
  inkShare: number;
  capShare: number;
  /** texture v at the top of the caps, and texture v per cap height */
  line: [number, number];
  /**
   * Set as a column: "cap height" above is then the whole column's, top of
   * the first letter to the foot of the last, and the block has no echoes.
   */
  stacked: boolean;
  /** the clear border, in those same units */
  pad: number;
};

/**
 * Draw one line of the word into a two-channel texture: solid in red, outlined
 * in green. The title shader builds the caps and every echo from it.
 *
 * Drawn on an opaque black canvas and added with `lighter`, so each channel
 * holds its layer's coverage straight — on a transparent canvas the browser
 * stores the edge pixels premultiplied, and reading them back as colour would
 * throw the antialiasing away.
 */
async function drawTitle(text: string, anisotropy: number) {
  const font = `${FONT_WEIGHT} ${NOMINAL}px ${FONT_FAMILY}`;

  if (document.fonts && !document.fonts.check(font, text)) {
    await document.fonts.load(font, text).catch(() => undefined);
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.font = font;
  const m = ctx.measureText(text);

  // the ink, not the advance box — the block bleeds to its margins the way the
  // name's does, and the side bearings don't eat into them
  const left = m.actualBoundingBoxLeft;
  const inkW = left + m.actualBoundingBoxRight;
  const cap = m.actualBoundingBoxAscent;
  if (!(inkW > 0 && cap > 0)) return null;

  const pad = cap * PAD;
  const nomW = inkW + 2 * pad;
  const nomH = cap * (1 + ECHO_STROKE + CLIP_SLOP) + 2 * pad;

  const k = TEX_W / nomW;
  const w = TEX_W;
  const h = Math.ceil(nomH * k);

  canvas.width = w;
  canvas.height = h;

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  ctx.scale(k, k);
  ctx.font = font;
  ctx.globalCompositeOperation = "lighter";

  const x = pad + left;
  const baseline = pad + cap;

  ctx.fillStyle = "#f00";
  ctx.fillText(text, x, baseline);

  ctx.strokeStyle = "#0f0";
  ctx.lineWidth = cap * ECHO_STROKE;
  ctx.lineJoin = "round";
  ctx.strokeText(text, x, baseline);

  const rgba = ctx.getImageData(0, 0, w, h).data;
  const rg = new Uint8Array(w * h * 2);

  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 2) {
    rg[j] = rgba[i];
    rg[j + 1] = rgba[i + 1];
  }

  const texture = new THREE.DataTexture(
    rg,
    w,
    h,
    THREE.RGFormat,
    THREE.UnsignedByteType,
  );
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  // the type is read at a steep angle once it is on the ceiling
  texture.anisotropy = anisotropy;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;

  // the canvas's height is rounded up to whole texels, so the shares are
  // quoted against what was actually drawn
  const texH = h / k;

  return {
    texture,
    inkShare: inkW / nomW,
    capShare: cap / nomW,
    line: [pad / texH, cap / texH],
    stacked: false,
    pad: PAD,
  } satisfies TitleArt;
}

/**
 * The word as a column, solid only — the red channel; the green is left empty,
 * since there are no echoes to print from it. Same conventions as
 * {@link drawTitle} otherwise, with the column standing in for the line.
 */
async function drawStack(text: string, anisotropy: number, maxTex: number) {
  const font = `${FONT_WEIGHT} ${NOMINAL}px ${FONT_FAMILY}`;

  if (document.fonts && !document.fonts.check(font, text)) {
    await document.fonts.load(font, text).catch(() => undefined);
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.font = font;

  const letters = Array.from(text).map((ch) => {
    const m = ctx.measureText(ch);
    return {
      ch,
      left: m.actualBoundingBoxLeft,
      w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
    };
  });

  // one cap height for every line, off the whole word, so the pitch is even
  const cap = ctx.measureText(text).actualBoundingBoxAscent;
  const inkW = Math.max(...letters.map((l) => l.w));
  if (!(inkW > 0 && cap > 0)) return null;

  const pitch = cap * (1 + STACK_GAP);
  const colH = cap + pitch * (letters.length - 1);

  const pad = cap * PAD;
  const nomW = inkW + 2 * pad;
  const nomH = colH + 2 * pad;

  const k = Math.min(STACK_TEX, maxTex) / Math.max(nomW, nomH);
  const w = Math.ceil(nomW * k);
  const h = Math.ceil(nomH * k);

  canvas.width = w;
  canvas.height = h;

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  ctx.scale(k, k);
  ctx.font = font;
  ctx.fillStyle = "#f00";

  letters.forEach((l, i) => {
    const x = pad + (inkW - l.w) / 2 + l.left;
    ctx.fillText(l.ch, x, pad + cap + i * pitch);
  });

  const rgba = ctx.getImageData(0, 0, w, h).data;
  const rg = new Uint8Array(w * h * 2);

  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 2) rg[j] = rgba[i];

  const texture = new THREE.DataTexture(
    rg,
    w,
    h,
    THREE.RGFormat,
    THREE.UnsignedByteType,
  );
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;

  const texW = w / k;
  const texH = h / k;

  return {
    texture,
    inkShare: inkW / texW,
    capShare: colH / texW,
    line: [pad / texH, colH / texH],
    stacked: true,
    pad: pad / colH,
  } satisfies TitleArt;
}

/**
 * The crown's arc length against spine distance, from the top of the flight to
 * well past the throat — everything the sheet can reach. Built once per work
 * count, like the path it is read off.
 */
const tables = new Map<number, ReturnType<typeof crownTable>>();

function titleTable(count: number) {
  const hit = tables.get(count);
  if (hit) return hit;

  const path = tunnelPath(count);
  const curl = path.segs.find((seg) => seg.wrap1 > seg.wrap0);
  const origin = curl ? curl.s0 : path.travelA;

  const table = crownTable(
    path,
    path.travelA,
    Math.min(path.total, origin + 120 * path.scale),
    origin,
  );

  tables.set(count, table);
  return table;
}

/**
 * The block at a given width: the sheet, and the material that prints it.
 * Rebuilt together on a resize — the wake's spacing is a function of the cap
 * height — and cheap enough to be: a few thousand vertices and a handful of
 * uniforms, with the shader program shared.
 */
function buildSheet(art: TitleArt, width: number, works: number) {
  if (art.stacked) return buildStack(art, width, works);

  const sheetW = width / art.inkShare;
  const capW = sheetW * art.capShare;

  const last = ECHOES[ECHOES.length - 1];

  // the wake's first gap, and how much crown it has to cover from there, in
  // cap heights — measured to the last echo's baseline
  const first = last.gap + WAKE_PITCH;
  const reach = (WAKE_END - TOP) / capW - 1 - first;

  let count = 0;
  let pitch = WAKE_PITCH;

  if (reach >= 0) {
    count = Math.floor(reach / WAKE_PITCH) + 1;
    if (count > WAKE_MAX) {
      count = WAKE_MAX;
      pitch = reach / (WAKE_MAX - 1);
    }
  }

  const tail = count > 0 ? first + (count - 1) * pitch : last.gap;
  const top = -PAD;
  const bottom = 1 + tail + ECHO_STROKE + CLIP_SLOP + PAD;

  const geometry = wallSheet(tunnelPath(works), titleTable(works), {
    top: TOP + top * capW,
    width: sheetW,
    height: (bottom - top) * capW,
    cols: COLS,
    rows: ROWS,
    inset: INSET,
  });

  const material = makeTitleMaterial({
    map: art.texture,
    line: art.line,
    span: [top, bottom - top],
    fill: FILL,
    stroke: STROKE,
    slop: ECHO_STROKE + CLIP_SLOP,
    echoes: ECHOES.map((e) => [e.gap, e.reveal, 1]),
    wake: [first, pitch, count],
    taper: WAKE_TAPER,
  });

  return { geometry, material };
}

/**
 * The column: the widest letter {@link STACK_FILL} of the screen wide, unless
 * that makes the column longer than the wake used to reach — then narrower, so
 * it still ends in the throat rather than running on up the tube.
 */
function buildStack(art: TitleArt, width: number, works: number) {
  const colH = Math.min(
    (width / art.inkShare) * art.capShare,
    WAKE_END - STACK_TOP,
  );
  const sheetW = colH / art.capShare;

  const top = -art.pad;
  const bottom = 1 + art.pad;

  const geometry = wallSheet(tunnelPath(works), titleTable(works), {
    top: STACK_TOP + top * colH,
    width: sheetW,
    height: (bottom - top) * colH,
    cols: COLS,
    rows: ROWS,
    inset: INSET,
  });

  const material = makeTitleMaterial({
    map: art.texture,
    line: art.line,
    span: [top, bottom - top],
    fill: FILL,
    stroke: 0,
    slop: 0,
    echoes: ECHOES.map(() => [0, 0, 0]),
    wake: [0, 1, 0],
    taper: WAKE_TAPER,
  });

  return { geometry, material };
}

export default function WorksTitle({ count }: { count: number }) {
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const { up } = useBreakpoints(BREAKPOINTS, { clientOnly: true });

  const [art, setArt] = useState<TitleArt | null>(null);
  const anisotropy = gl.capabilities.getMaxAnisotropy();
  const maxTex = gl.capabilities.maxTextureSize;
  const stacked = !up.lg;

  useEffect(() => {
    let alive = true;
    let drawn: TitleArt | null = null;

    const draw = stacked
      ? drawStack(TEXT, anisotropy, maxTex)
      : drawTitle(TEXT, anisotropy);

    draw.then((next) => {
      if (!next) return;
      drawn = next;

      if (alive) setArt(next);
      else next.texture.dispose();
    });

    return () => {
      alive = false;
      drawn?.texture.dispose();
    };
  }, [anisotropy, maxTex, stacked]);

  /**
   * As wide as the other two sections' blocks: the same share of the viewport,
   * measured where the type sits. The wall is that depth from the pose the
   * About section is held at, and the throat keeps the camera the same
   * distance off the crown as it curls, so the frame at the wall is the frame
   * the title is read in.
   */
  const width = useMemo(() => {
    const frame = poseFrame(
      ABOUT_POSE,
      camera.fov,
      size.width / Math.max(1, size.height),
      WALL_Z,
    );
    if (stacked) return frame.width * STACK_FILL;
    const share = titleWidth(size.width, up.md) / Math.max(1, size.width);
    return frame.width * share * 0.97;
  }, [camera.fov, size.width, size.height, up.md, stacked]);

  const sheet = useMemo(
    () => (art ? buildSheet(art, width, count) : null),
    [art, width, count],
  );

  useEffect(
    () => () => {
      sheet?.geometry.dispose();
      sheet?.material.dispose();
    },
    [sheet],
  );

  if (!sheet) return null;

  return (
    <mesh
      geometry={sheet.geometry}
      material={sheet.material}
      // after the shell, which it is tested against, and before the grid, so
      // the wall's lines are ruled over the type rather than cut out by it
      renderOrder={0.5}
      frustumCulled={false}
    />
  );
}
