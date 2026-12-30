"use client";

import { RefObject, useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useFBO } from "@react-three/drei";

import { RIM_THICKNESS } from "@/app/components/HullOutline";
import { SMOOTH_NORMAL } from "@/app/helpers/smoothNormals";
import { addSideScene } from "@/app/loading/gpuHold";
import type { DoorProjection } from "./doorProjection";
import { STEPS } from "./doorRest";
import {
  FIGURE_SHADOW,
  FOOT_VIEW,
  VIEW,
  figureShadowUniforms,
} from "./figureShadowShader";

/**
 * The figure, flat: 1 all over, or fading out by `uReach` from the camera.
 *
 * Swollen by `uGrow` across the picture, along the same normals <HullOutline />
 * pushes his rim out by, so it is the outline he has on screen.
 */
const maskVertex = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>

  uniform float uGrow;
  attribute vec3 ${SMOOTH_NORMAL};
  varying float vAway;

  void main() {
    vec3 objectNormal = ${SMOOTH_NORMAL};

    #include <begin_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>

    vec4 at = modelViewMatrix * vec4( transformed, 1.0 );
    vec2 outward = ( normalMatrix * objectNormal ).xy;
    float slant = length( outward );
    if ( slant > 1e-6 ) at.xy += outward / slant * uGrow;

    vAway = -at.z;
    gl_Position = projectionMatrix * at;
  }
`;

const maskFragment = /* glsl */ `
  uniform float uReach;
  varying float vAway;

  void main() {
    float near = uReach > 0.0 ? 1.0 - clamp( vAway / uReach, 0.0, 1.0 ) : 1.0;
    gl_FragColor = vec4( vec3( near ), 1.0 );
  }
`;

const maskTarget = (depthBuffer: boolean) => ({
  format: THREE.RedFormat,
  type: THREE.UnsignedByteType,
  depthBuffer,
  stencilBuffer: false,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
});

/** A camera this file places by hand, in the figure's frame. */
function handHeld(camera: THREE.OrthographicCamera) {
  camera.matrixAutoUpdate = false;
  camera.matrixWorldAutoUpdate = false;
  return camera;
}

/** The figure's stand-ins, and the two cameras that look at them. */
function createBake() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uReach: { value: 0 }, uGrow: { value: 0 } },
    vertexShader: maskVertex,
    fragmentShader: maskFragment,
    side: THREE.DoubleSide,
  });

  // The stand-ins below borrow the real meshes' matrices, so there is nothing
  // in here to update.
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  // the composer turns the renderer's own clearing off; with a background of
  // its own a scene is cleared all the same, colour and depth
  scene.background = new THREE.Color(0x000000);
  const wholeSet = new THREE.Group();
  const piecesSet = new THREE.Group();
  scene.add(wholeSet, piecesSet);

  // from the door's side, straight on: x across and y up, as in his frame
  const door = handHeld(
    new THREE.OrthographicCamera(
      -VIEW.half,
      VIEW.half,
      VIEW.bottom + VIEW.height,
      VIEW.bottom,
      0,
      10,
    ),
  );
  door.matrix.makeTranslation(0, 0, 5);

  // from the tread, straight up: x across and z up the picture
  const below = handHeld(
    new THREE.OrthographicCamera(
      -FOOT_VIEW.half,
      FOOT_VIEW.half,
      FOOT_VIEW.half,
      -FOOT_VIEW.half,
      -0.2,
      FIGURE_SHADOW.contactReach,
    ),
  );

  return { material, scene, wholeSet, piecesSet, door, below };
}

type Pictures = {
  root: THREE.Object3D;
  floor: number;
  /** how far out his rim stands, in metres */
  rim: number;
  inPieces: boolean;
  thrown: THREE.WebGLRenderTarget;
  contact: THREE.WebGLRenderTarget;
};

/** Draws him into both targets, from cameras that go where he goes. */
function takePictures(
  gl: THREE.WebGLRenderer,
  bake: ReturnType<typeof createBake>,
  { root, floor, rim, inPieces, thrown, contact }: Pictures,
) {
  const { scene, material, door, below } = bake;

  bake.wholeSet.visible = !inPieces;
  bake.piecesSet.visible = inPieces;

  // looking up: its right is his x, its up is his z, and its back is down
  below.matrix.set(1, 0, 0, 0, 0, 0, -1, floor, 0, 1, 0, 0, 0, 0, 0, 1);

  for (const camera of [door, below]) {
    camera.matrixWorld.multiplyMatrices(root.matrixWorld, camera.matrix);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  }

  material.uniforms.uGrow.value = rim;
  material.uniforms.uReach.value = 0;
  gl.setRenderTarget(thrown);
  gl.render(scene, door);

  material.uniforms.uReach.value = FIGURE_SHADOW.contactReach;
  gl.setRenderTarget(contact);
  gl.render(scene, below);

  gl.setRenderTarget(null);
}

type Options = {
  /** the figure's outermost group: its frame is the one described above */
  figure: RefObject<THREE.Group | null>;
  /** the figure whole, and the skin that draws him */
  whole: RefObject<THREE.Group | null>;
  skin: RefObject<THREE.SkinnedMesh | null>;
  /** the figure in pieces */
  pieces: RefObject<THREE.Group | null>;
  /** the pieces' inner faces, which add nothing to an outline */
  innerMaterial: THREE.Material;
  /** live door quad, written by <Door /> every frame */
  doorProjectionRef?: RefObject<DoorProjection>;
};

/** Whether `object` is actually drawn: itself and every ancestor visible. */
export function isShown(object: THREE.Object3D | null) {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const eye = new THREE.Vector3();
const stretch = new THREE.Vector3();

/**
 * How far out his rim stands, in metres. It is a set number of pixels wide, so
 * it is worth more of him the further off and the smaller he is.
 */
function rimWidth(
  root: THREE.Object3D,
  camera: THREE.Camera,
  screenHeight: number,
) {
  const { fov } = camera as THREE.PerspectiveCamera;
  if (!fov) return 0;

  const depth = -eye
    .setFromMatrixPosition(root.matrixWorld)
    .applyMatrix4(camera.matrixWorldInverse).z;
  const perPixel =
    (2 * Math.tan((fov * Math.PI) / 360) * Math.max(depth, 0)) / screenHeight;

  return (
    (RIM_THICKNESS * FIGURE_SHADOW.rim * perPixel) /
    stretch.setFromMatrixScale(root.matrixWorld).x
  );
}

/**
 * Takes the two pictures and writes {@link figureShadowUniforms}. For the
 * figure's own component: they stop with it, and so does the shadow.
 */
export function useFigureShadow({
  figure,
  whole,
  skin,
  pieces,
  innerMaterial,
  doorProjectionRef,
}: Options) {
  const gl = useThree((s) => s.gl);

  const thrown = useFBO(VIEW.texels, VIEW.texels, maskTarget(false));
  // with depth: seen from below, the lowest thing over a spot is what counts
  const contact = useFBO(FOOT_VIEW.texels, FOOT_VIEW.texels, maskTarget(true));

  const bake = useMemo(() => createBake(), []);

  useEffect(() => () => bake.material.dispose(), [bake]);

  // Stand-ins for his meshes, sharing their geometry, bones and world matrices.
  // Before the first frame, so <Warmup /> finds them with the rest of him.
  useLayoutEffect(() => {
    const body = skin.current;
    if (!body) return;

    const { material, wholeSet, piecesSet } = bake;

    const double = new THREE.SkinnedMesh(body.geometry, material);
    double.bind(body.skeleton, body.bindMatrix);
    double.bindMatrixInverse = body.bindMatrixInverse;
    double.matrixWorld = body.matrixWorld;
    double.frustumCulled = false;
    wholeSet.add(double);

    pieces.current?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const own = mesh.material as THREE.Material | undefined;
      // neither the inner faces nor the rims round the outer ones
      if (!own || own === innerMaterial) return;
      if ((own as THREE.ShaderMaterial).isShaderMaterial) return;

      const piece = new THREE.Mesh(mesh.geometry, material);
      piece.matrixWorld = mesh.matrixWorld;
      piece.frustumCulled = false;
      piecesSet.add(piece);
    });

    const forget = addSideScene({
      scene: bake.scene,
      camera: bake.door,
      hold: "figure",
    });

    const u = figureShadowUniforms;
    u.uFigureShadow.value = thrown.texture;
    u.uFigureContact.value = contact.texture;

    return () => {
      forget();
      wholeSet.clear();
      piecesSet.clear();
      u.uFigureShade.value.set(0, 0);
      u.uFigureShadow.value = null;
      u.uFigureContact.value = null;
    };
  }, [bake, skin, pieces, innerMaterial, thrown, contact]);

  // Once everything has moved for this frame, and before the composer draws it
  // at 1: he rides the stairs, and a frame's difference would slide the shadow
  // off his feet on every scroll.
  useFrame(({ camera, size, viewport }) => {
    const u = figureShadowUniforms;
    const shade = u.uFigureShade.value;
    const root = figure.current;
    const door = doorProjectionRef?.current;

    if (!root || !door || !isShown(root)) {
      shade.set(0, 0);
      return;
    }

    root.updateWorldMatrix(true, false);
    u.uFigureFrom.value.copy(root.matrixWorld).invert();

    // the door's light, from a point part of the way up it
    const light = u.uFigureLight.value.copy(door.upright);
    light.y += door.halfSize.y * (FIGURE_SHADOW.lightHeight * 2 - 1);
    light.applyMatrix4(u.uFigureFrom.value);

    // Gone as he reaches the door and the light is all round him. Beyond it
    // there is nothing in front of him to fall on.
    const before = THREE.MathUtils.smoothstep(light.z, 0, 2);
    shade.set(
      FIGURE_SHADOW.strength * door.strength * before,
      FIGURE_SHADOW.contactStrength * before,
    );
    if (before <= 0) return;

    // his parent's origin is the middle of the step he stands on
    const floor = (STEPS.height / 2 - root.position.y) / root.scale.y;
    u.uFigureFloor.value = floor;

    const inPieces = !!pieces.current?.visible;
    (inPieces ? pieces : whole).current?.updateMatrixWorld(true);
    const rim = rimWidth(root, camera, size.height * viewport.dpr);
    takePictures(gl, bake, { root, floor, rim, inPieces, thrown, contact });
  }, 0.9);
}
