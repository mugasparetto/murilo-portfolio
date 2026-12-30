"use client";

import { OrbitControls, Stats } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  Suspense,
  RefObject,
} from "react";

import { defaultParams, type SceneParams } from "../scene-core/params";
import { useLilGui } from "../scene-core/useLilGui";
import {
  createDoorProjection,
  type DoorProjection,
} from "../scene-core/doorProjection";

import Terrain from "./Terrain";
import Mountains from "./Mountains";
import Steps from "./Steps";
import Door from "./Door";
import { COMPACT_DOOR, DOOR_HEIGHT, DOOR_WIDTH } from "../scene-core/doorRest";
import Sky from "./Sky";
import HumanDestruction from "./HumanModelDestruction";
import { useFluidMaterials } from "@/app/components/FluidMaterial";
import { useSectionOnScreenRef } from "@/app/helpers/sectionVisibility";
import { useCoarsePointer } from "@/app/hooks/pointer";
import { useDoorImage } from "../scene-core/doorImage";

import { NameDriver } from "./Name";
import { HeadlineDriver } from "./Headline";
import { doorStretch } from "./doorStretch";
import { BREAKPOINTS, useBreakpoints } from "@/app/hooks/breakpoints";
import CircularText from "./CircularText";
import { FOV, HERO_POSE } from "@/app/components/poses";
import GpuHold, { failHold } from "@/app/loading/gpuHold";
import { intro, introParts, introUniforms } from "@/app/loading/intro";
import AfterIntro from "@/app/loading/AfterIntro";
import Pending from "@/app/loading/Pending";
import SceneErrorBoundary from "@/app/components/SceneErrorBoundary";

/** Where the "available for new projects" ring hangs when there is room for it. */
const RING_POSITION = [1050, 840, -1500] as const;

/** Distance from the hero's camera to a point, along the way it looks. */
const heroDepth = (() => {
  const eye = new THREE.Vector3(...HERO_POSE.position);
  const forward = new THREE.Vector3(...HERO_POSE.lookAt).sub(eye).normalize();
  const point = new THREE.Vector3();
  return (x: number, y: number, z: number) =>
    point.set(x, y, z).sub(eye).dot(forward);
})();

/**
 * The ring's x. The fov is vertical, so a narrower window brings the screen's
 * edge in towards a ring that stays put: on a portrait tablet it ended up
 * against the edge, or past it. There it hangs midway between the door and the
 * edge instead, and anything wider keeps {@link RING_POSITION}.
 */
function ringX(aspect: number, p: SceneParams) {
  const depth = heroDepth(...RING_POSITION);
  const screenEdge = Math.tan((FOV * Math.PI) / 360) * depth * aspect;
  // the door is further back, so bring its edge up to the ring's depth. It faces
  // the camera, so all of it is as deep as its foot
  const doorFoot = p.doorY + p.groupY - (DOOR_HEIGHT * p.doorScaleY) / 2;
  const doorEdge =
    (p.doorX + (DOOR_WIDTH * p.doorScaleX) / 2) *
    (depth / heroDepth(p.doorX, doorFoot, p.doorZ));

  return Math.min(RING_POSITION[0], (doorEdge + screenEdge) / 2);
}

export default function Scene() {
  const { camera, size } = useThree();
  const controlsRef = useRef<any>(null);
  const { up } = useBreakpoints(BREAKPOINTS, { clientOnly: true });

  // ✅ single stable params object that GUI mutates
  const paramsRef = useRef<SceneParams>({ ...defaultParams });

  // ✅ just forces rerender when GUI changes values
  const [, bump] = useState(0);
  const forceRender = useCallback(() => bump((n) => n + 1), []);

  useEffect(() => {
    camera.layers.enable(2);
    camera.layers.enable(1);
    camera.layers.enable(0);
  }, [camera]);

  const basePos = useMemo(
    () =>
      new THREE.Vector3(
        paramsRef.current.cameraX,
        paramsRef.current.cameraY,
        paramsRef.current.cameraZ,
      ),
    [],
  );

  const baseTarget = useMemo(
    () =>
      new THREE.Vector3(
        paramsRef.current.targetX,
        paramsRef.current.targetY,
        paramsRef.current.targetZ,
      ),
    [],
  );

  const applyCameraFromParams = useCallback(() => {
    const p = paramsRef.current;

    if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      const perspective = camera as THREE.PerspectiveCamera;
      // set camera
      camera.position.copy(basePos);
      perspective.fov = p.fov;
      perspective.updateProjectionMatrix();

      const controls = controlsRef.current;
      if (controls) {
        controls.target.copy(baseTarget);
      } else {
        camera.lookAt(baseTarget);
      }
    }
  }, [camera, basePos]);

  // apply on mount
  useEffect(() => {
    applyCameraFromParams();
  }, [applyCameraFromParams]);

  // GUI wiring
  useLilGui(paramsRef.current, {
    onCameraChange: () => {
      applyCameraFromParams();
      forceRender();
    },
    onRebuildTerrain: () => {
      forceRender();
    },
    onStepsChange: () => {
      forceRender();
    },
    onDoorChange: () => {
      forceRender();
    },
    onGroupChange: () => {
      forceRender();
    },
    onFluidChange: () => {
      forceRender();
    },
    onRebuildMountain: () => {
      forceRender();
    },
  });

  const p = paramsRef.current;

  // Hiding this scene's group stops it being drawn but not the work inside it,
  // and the sim below is the expensive half — see {@link useSectionOnScreenRef}.
  const heroOnScreen = useSectionOnScreenRef("scene-hero");

  // <Door /> writes into this every frame rather than replacing it, so the
  // fluid sim reads a stable object and nothing allocates per pointer event
  const pointerUvRef = useRef<THREE.Vector2 | null>(new THREE.Vector2());
  const pointerActiveRef = useRef(false);
  const doorHoveredRef = useRef(false);

  // <Door /> fills this in every frame, <Steps /> reflects it
  const doorProjectionRef = useRef<DoorProjection>(createDoorProjection());

  // No stirring the door on touch. A finger on it is nearly always the start of
  // a scroll, so the fluid would only be painted by people trying to leave.
  // And with nothing to stir it, the sim has nothing to do: see `interactive`.
  const coarsePointer = useCoarsePointer();

  const { displayMat } = useFluidMaterials({
    config: {
      brushSize: p.brushSize,
      brushStrength: p.brushStrength,
      distortionAmount: p.distortionAmount,
      fluidDecay: p.fluidDecay,
      trailLength: p.trailLength,
      stopDecay: p.stopDecay,
      color1: p.color1,
      color2: p.color2,
      color3: p.color3,
      color4: p.color4,
      colorIntensity: p.colorIntensity,
      softness: p.softness,
    },
    simWidth: 512,
    simHeight: 1024,
    pointerUvRef,
    pointerActiveRef,
    enabledRef: heroOnScreen,
    interactive: !coarsePointer,
    // the door is the page's loader: see app/loading/intro
    extraUniforms: {
      uDrain: introUniforms.uDrain,
      uSlosh: introUniforms.uSlosh,
    },
  });

  // the door's picture for the surfaces that reflect it. After the sim, so it
  // bakes this frame's clock and field rather than last frame's
  const doorImage = useDoorImage({
    doorMat: displayMat,
    doorProjectionRef,
    enabledRef: heroOnScreen,
  });

  const groupPosition = useMemo<[number, number, number]>(
    () => [0, !up.md ? COMPACT_DOOR.groupY : p.groupY, 0],
    [p.groupY, up.md],
  );

  const sceneRef = useRef<THREE.Object3D | null>(null);

  // The ring hangs in front of the door, right where it stretches to: it
  // shrinks out of the way, gone by the time the edge would reach it.
  const ringRef = useRef<THREE.Group>(null);
  useFrame(() => {
    const ring = ringRef.current;
    if (!ring) return;
    const left = 1 - THREE.MathUtils.smoothstep(doorStretch(), 0, 0.4);
    ring.visible = left > 0.001 && introParts.ring.value > 0;
    ring.scale.setScalar(Math.max(left * intro.ringScale, 0.001));
  });

  // and it fades in with the page's reveal
  useEffect(
    () =>
      introParts.ring.follow((k) => {
        ringRef.current?.traverse((o) => {
          const { material } = o as THREE.Mesh;
          if (material) (material as THREE.Material).opacity = k;
        });
      }),
    [],
  );

  return (
    <>
      <color attach="background" args={[0x000000]} />

      {/* <OrbitControls ref={controlsRef} /> */}
      <group ref={sceneRef}>
        <group position={groupPosition}>
          {/* While the page loads, only the door is drawn from the start. The
              rest joins it as the GPU gets to it: see <GpuHold />. */}
          <GpuHold name="ground">
            <Terrain
              params={p}
              doorImage={doorImage}
              doorProjectionRef={doorProjectionRef}
              tiles={8}
            />
            <Mountains params={p} />
            <Steps
              params={p}
              doorImage={doorImage}
              doorProjectionRef={doorProjectionRef}
              scrollWindow={{ startVh: 0, endVh: 75 }}
            >
              {/* Its own boundary: the figure is the hero's biggest download,
                  and without one the whole canvas (every section in it) waited
                  for him. Now the door and the rest stand while he arrives. */}
              <SceneErrorBoundary
                name="The hero's figure"
                onError={() => failHold("figure")}
              >
                <AfterIntro now={intro.mode !== "tunnel"}>
                  <Suspense fallback={<Pending hero />}>
                    <GpuHold name="figure">
                      <HumanDestruction
                        scale={90}
                        position={[0, 25, -50]}
                        rotation={[0, Math.PI, 0]}
                        doorProjectionRef={doorProjectionRef}
                      />
                    </GpuHold>
                  </Suspense>
                </AfterIntro>
              </SceneErrorBoundary>
            </Steps>
          </GpuHold>
          <Door
            params={p}
            displayMat={displayMat}
            pointerUvRef={pointerUvRef}
            pointerActiveRef={pointerActiveRef}
            hoveredRef={doorHoveredRef}
            doorProjectionRef={doorProjectionRef}
            scrollWindow={{ startVh: 75, endVh: 125 }}
          />
        </group>

        <GpuHold name="sky">
          <Sky doorHoveredRef={doorHoveredRef} />
        </GpuHold>

        {/* the name, headline and cta are DOM overlays in <Hero />; these only
            drive them */}
        <NameDriver doorProjectionRef={doorProjectionRef} />
        <HeadlineDriver />

        {up.md && (
          <SceneErrorBoundary
            name="The hero's ring"
            onError={() => failHold("ring")}
          >
            <Suspense fallback={<Pending hero />}>
              <GpuHold name="ring">
                <group
                  ref={ringRef}
                  position={[
                    ringX(size.width / size.height, p),
                    RING_POSITION[1],
                    RING_POSITION[2],
                  ]}
                >
                  <CircularText
                    fontSize={55}
                    radius={270}
                    text="AVAILABLE FOR * NEW PROJECTS * "
                  />
                </group>
              </GpuHold>
            </Suspense>
          </SceneErrorBoundary>
        )}
      </group>
    </>
  );
}
