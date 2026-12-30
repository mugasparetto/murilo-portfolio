import * as THREE from "three";

import { defaultParams } from "./params";

/**
 * The door at rest: its size, where it stands, and the camera that first sees
 * it. <Door /> and <Scene /> place it from these, and the page's intro
 * (app/loading/IntroShell) draws its outline from them before the scene
 * exists, so that outline is the real door's from the first paint on.
 *
 * Plain math with no React, so it also runs on the server, which renders the
 * intro's outline.
 */

export const DOOR_WIDTH = 800;
export const DOOR_HEIGHT = 1600;

/**
 * Below md the door is bigger and stands lower, and so does the hero's whole
 * group (see <Scene />). From md up both come from the scene params.
 */
export const COMPACT_DOOR = {
  scaleX: 1.5,
  scaleY: 1.8,
  /** added to `params.doorY` */
  lift: -540,
  /** the hero group's y, in place of `params.groupY` */
  groupY: -250,
};

/**
 * The staircase <Steps /> builds in front of the door. It's here because below
 * md the door stands behind it with its foot sunk below the top step's edge,
 * which {@link doorRestRect} reports.
 *
 * Steps run up and back from the first, one `height` and one `depth` apart,
 * inside a pivot at the stairs' middle that tilts (`params.rotZ` about x,
 * `params.rotY` about y) and scales them.
 */
export const STEPS = {
  width: 800,
  height: 40,
  depth: 350,
  count: 12,
  /** each solid's depth scale, so neighbours don't z-fight */
  depthScale: 0.98,
  /** the pivot's uniform scale */
  scale: { compact: 1.4, md: 1.6 },
  /** added to `params.stepY` below md */
  compactDrop: -60,
};

/**
 * The resting pose as a camera, built on first use from the scene defaults, so
 * anything can ask where that pose put a world point. Aspect is arbitrary: the
 * fov is vertical, so NDC y doesn't depend on it.
 */
let restCam: THREE.PerspectiveCamera | null = null;

export function restCamera() {
  if (!restCam) {
    const p = defaultParams;
    restCam = new THREE.PerspectiveCamera(p.fov, 1, 50, 100000);
    restCam.position.set(p.cameraX, p.cameraY, p.cameraZ);
    restCam.lookAt(p.targetX, p.targetY, p.targetZ);
    restCam.updateMatrixWorld();
  }

  return restCam;
}

/**
 * Where the resting door sits on screen, in `vh` (hundredths of the canvas's
 * height): `top` and `height`, `width`, and `center`, its middle's offset from
 * the middle of the screen across.
 *
 * All four in `vh` because the fov is vertical. Everything the camera sees
 * scales with the screen's height and stays centred however wide the screen
 * is, so these are a pair of constants, below md and from md up, rather than
 * a measurement.
 *
 * The door faces the camera and turns about its foot, as <Door /> stands it:
 * its top is straight up the camera's own up from the foot.
 *
 * `height` is what shows above the stairs: below md the top step covers the
 * door's last ~1vh, and `height` stops at the step's edge. `foot` is the
 * door's own foot either way, which is where the intro's outline ends (see
 * app/loading/IntroShell). `width` comes from the whole door.
 */
export type DoorRect = {
  top: number;
  height: number;
  width: number;
  center: number;
  /** where the door's own foot is, under the step or not */
  foot: number;
};

export function doorRestRect(compact: boolean): DoorRect {
  const p = defaultParams;

  const scaleX = compact ? COMPACT_DOOR.scaleX : p.doorScaleX;
  const scaleY = compact ? COMPACT_DOOR.scaleY : p.doorScaleY;
  const x = compact ? 0 : p.doorX;
  const y = compact ? p.doorY + COMPACT_DOOR.lift : p.doorY;
  const groupY = compact ? COMPACT_DOOR.groupY : p.groupY;

  const half = (DOOR_HEIGHT * scaleY) / 2;
  const camera = restCamera();

  const foot = new THREE.Vector3(x, y - half + groupY, p.doorZ);
  const top = new THREE.Vector3(0, 2 * half, 0)
    .applyQuaternion(camera.quaternion)
    .add(foot);

  foot.project(camera);
  top.project(camera);

  // NDC y runs up from -1 to 1 across the height: 50vh a unit, from the top
  const topVh = (1 - top.y) * 50;
  const height = (top.y - foot.y) * 50;
  const bottomVh = Math.min(topVh + height, stepsTopVh(compact));

  return {
    top: topVh,
    height: bottomVh - topVh,
    // it faces the camera, so it keeps its own proportions on screen
    width: (height * DOOR_WIDTH * scaleX) / (DOOR_HEIGHT * scaleY),
    // at aspect 1 an NDC unit across is also half the height
    center: foot.x * 50,
    foot: topVh + height,
  };
}

/**
 * The highest the staircase reaches on screen at rest, in `vh` from the top:
 * the higher of the top step's two upper edges, as <Steps /> places them.
 * Both edges run straight across, so their middles are enough.
 */
function stepsTopVh(compact: boolean) {
  const p = defaultParams;
  const { height, depth, count, depthScale } = STEPS;
  const scale = compact ? STEPS.scale.compact : STEPS.scale.md;
  const last = count - 1;

  // the pivot sits at the middle of the stairs' box
  const center = new THREE.Vector3(0, (last * height) / 2, (-last * depth) / 2);
  const tilt = new THREE.Euler(p.rotZ, p.rotY, 0);
  const offset = new THREE.Vector3(
    p.stepX,
    (compact ? p.stepY + STEPS.compactDrop : p.stepY) +
      (compact ? COMPACT_DOOR.groupY : p.groupY),
    p.stepZ,
  );

  const camera = restCamera();
  let best = Infinity;

  for (const side of [1, -1]) {
    const edge = new THREE.Vector3(
      0,
      last * height + height / 2,
      -last * depth + (side * depth * depthScale) / 2,
    )
      .sub(center)
      .multiplyScalar(scale)
      .applyEuler(tilt)
      .add(center)
      .add(offset)
      .project(camera);

    best = Math.min(best, (1 - edge.y) * 50);
  }

  return best;
}
