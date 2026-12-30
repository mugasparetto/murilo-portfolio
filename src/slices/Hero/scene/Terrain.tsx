"use client";

import { RefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import GpuHold from "@/app/loading/gpuHold";
import type { SceneParams } from "../scene-core/params";
import { introWaveUniforms } from "../scene-core/introWave";
import {
  terrainCurtainFragment,
  terrainCurtainVertex,
  terrainFragment,
  terrainVertex,
} from "../scene-core/terrainShader";
import { TERRAIN_GRID } from "../scene-core/gridShader";
import { CLIP_Z, terrainCutUniforms } from "../scene-core/terrainField";
import { sectionOnScreen } from "@/app/helpers/sectionVisibility";
import { SPOT, gridSpotUniforms } from "@/app/helpers/gridSpotlight";
import {
  groundSpotUniforms,
  updateGroundSpot,
  type GroundLattice,
} from "../scene-core/groundSpot";
import { figureShadowUniforms } from "../scene-core/figureShadowShader";
import type { DoorProjection } from "../scene-core/doorProjection";
import type { DoorImage } from "../scene-core/doorImage";

type Props = {
  params: SceneParams;
  /** the door's baked picture — the ground pool reflects it */
  doorImage: DoorImage;
  /** live door quad, written by <Door /> every frame */
  doorProjectionRef: RefObject<DoorProjection>;
  tiles?: number;
};

/** grid cells across one tile, on both axes — shared with <Steps /> */
const GRID = TERRAIN_GRID;

/**
 * How far behind the cut the cut face is drawn: clear of the About backdrop,
 * 10 units behind {@link CLIP_Z}, so the backdrop covers it wherever the two
 * overlap. See `terrainCurtainVertex`.
 */
const CURTAIN_BEHIND = 20;

/** no cursor: what the spotlight's hit search is handed off screen */
const HIDDEN = new THREE.Vector4(0, 0, -1, 0);

/** how far the cut face hangs below the cut, past the bottom of any screen */
const CURTAIN_DROP = 6000;

/**
 * The cut face's strip: for each of `cells` cells, a column point and a
 * diagonal point along the top, then one more column at the right end, each
 * with a twin below. The positions are all worked out in the shader, which
 * only needs to know which point is which.
 */
function curtainGeometry(cells: number) {
  const top = 2 * cells + 1;
  const aCell = new Float32Array(top * 2);
  const aKind = new Float32Array(top * 2);
  const aBottom = new Float32Array(top * 2);

  for (let j = 0; j < top; j++) {
    for (let b = 0; b < 2; b++) {
      const v = j * 2 + b;
      aCell[v] = Math.floor(j / 2);
      aKind[v] = j % 2;
      aBottom[v] = b;
    }
  }

  const index: number[] = [];
  for (let j = 0; j < top - 1; j++) {
    const a = j * 2;
    const c = (j + 1) * 2;
    index.push(a, a + 1, c, c, a + 1, c + 1);
  }

  const geo = new THREE.BufferGeometry();
  // unused by the shader, but three draws by its count
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(top * 2 * 3), 3),
  );
  geo.setAttribute("aCell", new THREE.BufferAttribute(aCell, 1));
  geo.setAttribute("aKind", new THREE.BufferAttribute(aKind, 1));
  geo.setAttribute("aBottom", new THREE.BufferAttribute(aBottom, 1));
  geo.setIndex(index);
  return geo;
}

export default function Terrain({
  params,
  doorImage,
  doorProjectionRef,
  tiles = 3,
}: Props) {
  const group = useRef<THREE.Group>(null);
  const { gl } = useThree();

  // geometry rebuild when w/h/scl changes
  const { geometry, rowStep, colStep, curtain } = useMemo(() => {
    const cols = Math.max(2, Math.floor(params.w / params.scl));
    const rows = Math.max(2, Math.floor(params.h / params.scl));

    const geo = new THREE.PlaneGeometry(params.w, params.h, cols - 1, rows - 1);
    geo.rotateX(-Math.PI / 2);

    // spacing between two vertex rows — the only distance the tile ring can be
    // shifted by and still land on its own lattice
    return {
      geometry: geo,
      rowStep: params.h / (rows - 1),
      colStep: params.w / (cols - 1),
      curtain: curtainGeometry(cols - 1),
    };
  }, [params.w, params.h, params.scl]);

  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  const curtainRef = useRef<THREE.Mesh>(null);
  const curtainMaterialRef = useRef<THREE.ShaderMaterial | null>(null);

  // before the first frame, which would otherwise draw (and have the GPU build)
  // three's default material in its place
  useLayoutEffect(() => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        // The height field's uniforms are shared objects: the About grid reads
        // them to run its columns up to this terrain's cut. Written below,
        // every frame, like the rest.
        ...terrainCutUniforms,

        // the page's intro: see scene-core/introWave
        ...introWaveUniforms(params),

        uGridScroll: { value: 0 },
        uTileLength: { value: params.h },
        uGrid: { value: GRID },

        uEdgePower: { value: params.edgePower },
        uEdgePad: { value: params.edgePad },

        uLineWidth: { value: params.lineWidth },
        uLineColor: { value: new THREE.Color(0xcecece) },
        uFillColor: { value: new THREE.Color(0x000000) },
        uLineFadeNear: { value: params.lineFadeNear },
        uLineFadeFar: { value: params.lineFadeFar },
        uLineFadePower: { value: params.lineFadePower },
        uLineFadeMin: { value: params.lineFadeMin },

        uMaskNearZ: { value: params.maskNearZ },
        uMaskFarZ: { value: params.maskFarZ },
        uMaskPower: { value: params.maskPower },
        uUseHardClip: { value: params.useHardClip },

        // ---- door light pool ----
        uPoolCenter: {
          value: new THREE.Vector2(params.reflectFloorX, params.reflectFloorZ),
        },
        uPoolSize: {
          value: new THREE.Vector2(
            params.reflectFloorWidth * 0.5,
            params.reflectFloorDepth * 0.5,
          ),
        },
        uPoolStrength: { value: params.reflectFloorStrength },

        // ---- hover spotlight: shared objects, driven by <GridSpotlight /> ----
        ...gridSpotUniforms,
        uSpotRadius: { value: SPOT.terrain.radius },
        ...groundSpotUniforms,
        uSpotGain: { value: SPOT.terrain.gain },
        uSpotWiden: { value: SPOT.terrain.widen },
        uSpotWash: { value: SPOT.terrain.wash },

        // the figure's shadow: shared objects, written by the figure
        ...figureShadowUniforms,

        // shared *objects* with the door's bake — see <Steps />
        uDoorImage: doorImage.uDoorImage,
        uDoorImageRect: doorImage.uDoorImageRect,

        // door quad in world space, published by <Door /> each frame
        uDoorPos: { value: new THREE.Vector3() },
        uDoorRight: { value: new THREE.Vector3(1, 0, 0) },
        uDoorUp: { value: new THREE.Vector3(0, 1, 0) },
        uDoorHalfSize: { value: new THREE.Vector2(400, 800) },
        uDoorStrength: { value: 0 },

        uIntensity: { value: params.reflectIntensity },
        uFalloff: { value: params.reflectFalloff },
        uRoughness: { value: params.reflectRoughness },
        uFacing: { value: params.reflectFacing },
        uTopBoost: { value: params.reflectTopBoost },
        uReach: { value: params.reflectReach },
        uSpread: { value: params.reflectSpread },
        uEdgeSoft: { value: params.reflectEdgeSoft },
        uTopStart: { value: 0.25 },
        uTopEnd: { value: 1 },
      },
      vertexShader: terrainVertex,
      fragmentShader: terrainFragment,
    });

    materialRef.current = mat;
    // here rather than left to the next render, which nothing says will come
    for (const tile of group.current?.children ?? []) {
      (tile as THREE.Mesh).material = mat;
    }

    // The cut face reads the very same uniform objects, so whatever moves the
    // ground this frame moves its cut with it.
    const curtainMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        ...terrainCutUniforms,
        uFillColor: mat.uniforms.uFillColor,
        uCurtainZ: { value: CLIP_Z - CURTAIN_BEHIND },
        uCurtainDrop: { value: CURTAIN_DROP },
      },
      vertexShader: terrainCurtainVertex,
      fragmentShader: terrainCurtainFragment,
    });

    curtainMaterialRef.current = curtainMat;
    if (curtainRef.current) curtainRef.current.material = curtainMat;

    return () => {
      materialRef.current = null;
      curtainMaterialRef.current = null;
      mat.dispose();
      curtainMat.dispose();
    };
    // create once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      curtain.dispose();
    };
  }, [geometry, curtain]);

  const tileLength = params.h;
  const scrollZ = useRef(0);
  const rowShift = useRef(0);
  const lattice = useRef<GroundLattice | null>(null);

  useFrame((_, delta) => {
    const material = materialRef.current;
    if (!material) return;

    // update uniforms
    material.uniforms.uDiff.value = params.diff;
    material.uniforms.uXYScale.value = params.xyScale;

    material.uniforms.uWidth.value = params.w;
    material.uniforms.uEdgePower.value = params.edgePower;
    material.uniforms.uEdgePad.value = params.edgePad;
    material.uniforms.uEdgeStrength.value = params.edgeStrength;

    const dpr = gl.getPixelRatio();
    material.uniforms.uLineWidth.value = params.lineWidth * dpr;
    material.uniforms.uLineFadeNear.value = params.lineFadeNear;
    material.uniforms.uLineFadeFar.value = params.lineFadeFar;
    material.uniforms.uLineFadePower.value = params.lineFadePower;
    material.uniforms.uLineFadeMin.value = params.lineFadeMin;

    material.uniforms.uBowlStrength.value = params.bowlStrength;
    material.uniforms.uBowlPower.value = params.bowlPower;
    material.uniforms.uNoiseEdgeStart.value = params.noiseEdgeStart;
    material.uniforms.uNoiseEdgePower.value = params.noiseEdgePower;

    material.uniforms.uLacunarity.value = params.noiseLacunarity;
    material.uniforms.uGain.value = params.noiseGain;
    material.uniforms.uWarpStrength.value = params.noiseWarpStrength;

    material.uniforms.uClusterScale.value = params.clusterScale;
    material.uniforms.uClusterThreshold.value = params.clusterThreshold;
    material.uniforms.uClusterSoftness.value = params.clusterSoftness;
    material.uniforms.uClusterStrength.value = params.clusterStrength;

    material.uniforms.uHeightFalloffNearZ.value = params.heightFalloffNearZ;
    material.uniforms.uHeightFalloffFarZ.value = params.heightFalloffFarZ;
    material.uniforms.uHeightFalloffPower.value = params.heightFalloffPower;
    material.uniforms.uHeightFalloffMin.value = params.heightFalloffMin;

    material.uniforms.uMaskNearZ.value = params.maskNearZ;
    material.uniforms.uMaskFarZ.value = params.maskFarZ;
    material.uniforms.uMaskPower.value = params.maskPower;
    material.uniforms.uUseHardClip.value = params.useHardClip;

    // ---- door light pool ----
    const u = material.uniforms;
    const door = doorProjectionRef.current;

    if (door) {
      // upright, whichever way the door is turned: uDoorRight and uDoorUp stay
      // the world's own axes
      (u.uDoorPos.value as THREE.Vector3).copy(door.upright);
      (u.uDoorHalfSize.value as THREE.Vector2).copy(door.halfSize);
      u.uDoorStrength.value = door.strength;
    }

    (u.uPoolCenter.value as THREE.Vector2).set(
      params.reflectFloorX,
      params.reflectFloorZ,
    );
    (u.uPoolSize.value as THREE.Vector2).set(
      params.reflectFloorWidth * 0.5,
      params.reflectFloorDepth * 0.5,
    );
    u.uPoolStrength.value = params.reflectFloorStrength;

    u.uIntensity.value = params.reflectIntensity;
    u.uFalloff.value = params.reflectFalloff;
    u.uRoughness.value = params.reflectRoughness;
    u.uFacing.value = params.reflectFacing;
    u.uTopBoost.value = params.reflectTopBoost;
    u.uReach.value = params.reflectReach;
    u.uSpread.value = params.reflectSpread;
    u.uEdgeSoft.value = params.reflectEdgeSoft;

    // ---- scroll ----
    // One accumulator drives both the field in the shader and the tiles here,
    // so changing scrollSpeed / speedMul at runtime can never make them disagree.
    const v = params.scrollSpeed * params.speedMul;
    scrollZ.current += v * delta;

    u.uScroll.value = scrollZ.current;
    u.uGridScroll.value = scrollZ.current % (tileLength / GRID);
    u.uTileLength.value = tileLength;

    if (!group.current) return;
    const children = group.current.children;

    // Recycle a vertex row at a time, not a tile at a time. The ring still
    // travels a whole tile before it repeats, but every wrap lands the lattice
    // exactly on top of where it already was — the visible surface is
    // unchanged and only a single row enters at the far end, instead of a
    // whole tile of terrain appearing in one frame.
    const shift = scrollZ.current % rowStep;
    rowShift.current = shift;

    for (let i = 0; i < children.length; i++) {
      const m = children[i] as THREE.Mesh;
      m.position.z = -i * tileLength + shift;
    }

    const cut = terrainCutUniforms;
    cut.uRowShift.value = shift;
    cut.uRowStep.value = rowStep;
    cut.uColStep.value = colStep;
    // the hero group's drop, which phones take further than desktops
    cut.uCutOrigin.value = group.current.parent?.matrixWorld.elements[13] ?? 0;
    cut.uCutLive.value = sectionOnScreen("scene-hero") ? 1 : 0;
  });

  // ---- hover spotlight: the point under the cursor ----
  // After every camera writer (the rigs, and the tunnel at 0.5) and before the
  // composer renders at 1, so the ray is cast from the pose this frame is
  // drawn with. Above, at 0, this frame's rows and heights are already set.
  useFrame((state, delta) => {
    const frame = group.current;
    if (!frame) return;

    const ray = gridSpotUniforms.uSpotRay.value;
    const live = ray.w > 0.001 && sectionOnScreen("scene-hero");

    const nearRow = rowShift.current + tileLength * 0.5;
    const L = (lattice.current ??= {
      frame,
      width: 0,
      colStep: 0,
      rowStep: 0,
      nearRow: 0,
      farZ: 0,
      clipZ: CLIP_Z,
    });
    L.frame = frame;
    L.width = params.w;
    L.colStep = colStep;
    L.rowStep = rowStep;
    L.nearRow = nearRow;
    L.farZ = Math.max(
      nearRow - tiles * tileLength,
      params.useHardClip > 0.5 ? params.maskFarZ : -Infinity,
    );

    updateGroundSpot(
      state.camera,
      live ? ray : HIDDEN,
      L,
      Math.min(delta, 0.1),
    );
  }, 0.9);

  return (
    <>
      <group ref={group}>
        {Array.from({ length: tiles }).map((_, i) => (
          <mesh
            key={i}
            geometry={geometry}
            material={materialRef.current ?? undefined}
            position={[0, 0, -i * params.h]}
          />
        ))}
      </group>

      {/* the cut face — see terrainCurtainVertex. Its vertices are all placed
          in the shader, so the bounds three would cull by mean nothing. */}
      <GpuHold name="curtain">
        <mesh
          ref={curtainRef}
          geometry={curtain}
          material={curtainMaterialRef.current ?? undefined}
          frustumCulled={false}
        />
      </GpuHold>
    </>
  );
}
