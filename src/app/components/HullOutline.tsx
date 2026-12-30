"use client";

import * as THREE from "three";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type Ref,
} from "react";
import { useThree } from "@react-three/fiber";

import { SMOOTH_NORMAL, bakeSmoothNormals } from "@/app/helpers/smoothNormals";

/**
 * Inverted hull: draw the parent's geometry a second time with back faces only,
 * pushed outwards by a fixed number of pixels. Everything the hull covers is
 * behind the fill and gets rejected by the depth test, so all that survives is a
 * hard-edged rim around the silhouette — no blur, no edge detection, no extra
 * scene pass. Just one draw call sharing the parent's geometry.
 *
 * The offset happens in clip space and is scaled by w, so it survives the
 * perspective divide: the rim stays exactly `thickness` pixels wide whether the
 * model is near or far.
 */
const vertexShader = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>

  uniform float thickness;
  uniform vec2 resolution;

  attribute vec3 ${SMOOTH_NORMAL};

  void main() {
    vec3 objectNormal = ${SMOOTH_NORMAL};

    #include <begin_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <skinning_vertex>

    vec4 clipPosition = projectionMatrix * modelViewMatrix * vec4( transformed, 1.0 );
    vec4 clipNormal = projectionMatrix * vec4( normalMatrix * objectNormal, 0.0 );

    float normalLength = length( clipNormal.xy );
    vec2 direction = normalLength > 1e-6 ? clipNormal.xy / normalLength : vec2( 0.0 );

    // 2.0 / resolution is one device pixel in NDC
    clipPosition.xy += direction * thickness * 2.0 / resolution * clipPosition.w;

    gl_Position = clipPosition;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  uniform float cutY;
  uniform float cutBand;

  void main() {
    // gone below cutY, in device pixels up from the bottom, over cutBand of
    // them: see the cut prop. Far below the screen unless it is set.
    float keep = smoothstep( 0.0, 1.0, ( gl_FragCoord.y - cutY ) / cutBand );

    gl_FragColor = vec4( color, opacity * keep );

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

type Look = {
  color: THREE.ColorRepresentation;
  thickness: number;
  opacity: number;
  transparent: boolean;
  recede: number;
};

function createOutlineMaterial({
  color,
  thickness,
  opacity,
  transparent,
  recede,
}: Look) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    transparent,
    polygonOffset: recede !== 0,
    polygonOffsetUnits: recede,
    uniforms: {
      color: { value: new THREE.Color(color) },
      opacity: { value: opacity },
      thickness: { value: thickness },
      resolution: { value: new THREE.Vector2(1, 1) },
      cutY: { value: -1e6 },
      cutBand: { value: 1 },
    },
  });
}

/**
 * One material per distinct look, shared by every outlined mesh. This is the
 * whole point of the component: 68 outlines that look the same compile a single
 * shader program instead of 68 of them (three keys its program cache per
 * material, and skinned/non-skinned meshes each get their own variant of it).
 */
const materials = new Map<string, THREE.ShaderMaterial>();

function getOutlineMaterial(look: Look) {
  const key = `${new THREE.Color(look.color).getHexString()}|${look.thickness}|${look.opacity}|${look.transparent}|${look.recede}`;

  let material = materials.get(key);

  if (!material) {
    material = createOutlineMaterial(look);
    materials.set(key, material);
  }

  return material;
}

/** the rim's width unless it is given one, in device pixels */
export const RIM_THICKNESS = 1.5;

type Props = {
  color?: THREE.ColorRepresentation;
  /** rim width in device pixels — constant at any distance */
  thickness?: number;
  opacity?: number;
  renderOrder?: number;
  /**
   * Draw in three's transparent pass even at full opacity. `renderOrder` only
   * sorts within a pass, and the opaque pass is drawn first whatever it says,
   * so a rim that has to come after something transparent (the Works wash, at
   * 20, which tests no depth and covers the screen) has to be in that pass.
   */
  overlay?: boolean;
  /**
   * Pushes the hull back in depth, in `polygonOffset` units, so a shallow fold
   * in the mesh hides the piece of hull that would otherwise poke out under it
   * as a stray line across the body. The same units reach further the further
   * away the mesh is, and too many sink the rim into whatever the mesh stands
   * on, so keep it as small as does the job.
   */
  recede?: number;
  /**
   * A 0..1 the owner writes every frame, multiplied into `opacity` as the rim
   * is drawn: for a rim that fades in and out with its mesh. Such a rim gets a
   * material of its own rather than the shared one, since the value is written
   * onto it, and draws in the transparent pass.
   */
  fade?: { readonly current: number };
  /**
   * A line across the screen the rim fades out below, which the owner writes
   * every frame: `y` in device pixels up from the bottom of the frame, `band`
   * how many pixels above it the fade starts. For a mesh cut off under a line
   * the way a CSS mask would cut it, as the contact's figure is below `lg`.
   * Like `fade`, it gets the rim a material of its own and the transparent
   * pass.
   */
  cut?: { readonly current: { readonly y: number; readonly band: number } };
  /** the group the hull hangs in, its only child */
  ref?: Ref<THREE.Group>;
};

/**
 * Drop-in replacement for drei's <Outlines>: render it as a child of the mesh
 * you want outlined.
 */
export default function HullOutline({
  color = "white",
  thickness = RIM_THICKNESS,
  opacity = 1,
  renderOrder = 10,
  overlay = false,
  recede = 0,
  fade,
  cut,
  ref: groupRef,
}: Props) {
  const ref = useRef<THREE.Group>(null);
  useImperativeHandle(groupRef, () => ref.current!, []);

  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const dpr = useThree((s) => s.viewport.dpr);

  // a rim whose uniforms are written per frame needs a material of its own
  const faded = fade !== undefined || cut !== undefined;

  const material = useMemo(() => {
    const look = {
      color,
      thickness,
      opacity,
      transparent: overlay || faded || opacity < 1,
      recede,
    };
    return faded ? createOutlineMaterial(look) : getOutlineMaterial(look);
  }, [color, thickness, opacity, overlay, recede, faded]);

  // only a faded rim's material is this instance's to dispose
  useEffect(() => {
    if (!faded) return;
    return () => material.dispose();
  }, [material, faded]);

  useLayoutEffect(() => {
    material.uniforms.resolution.value.set(width * dpr, height * dpr);
  }, [material, width, height, dpr]);

  useLayoutEffect(() => {
    const group = ref.current;
    const parent = group?.parent as THREE.Mesh | null | undefined;

    if (!group || !parent?.geometry) return;

    bakeSmoothNormals(parent.geometry);

    let hull: THREE.Mesh;

    if ((parent as THREE.SkinnedMesh).isSkinnedMesh) {
      const source = parent as THREE.SkinnedMesh;
      const skinned = new THREE.SkinnedMesh(source.geometry, material);

      // same skeleton and bind matrix as the parent, and — since the hull is a
      // child of it — the same world matrix, so it deforms identically
      skinned.bind(source.skeleton, source.bindMatrix);
      hull = skinned;
    } else {
      hull = new THREE.Mesh(parent.geometry, material);
    }

    // drawn after the fill so the fill's depth is already there to clip it
    hull.renderOrder = renderOrder;

    // Written as it is drawn, so it is this frame's value whatever priority
    // the owner wrote it at. `uniformsNeedUpdate` makes three upload it even
    // when nothing else about the material changed since its last draw.
    if (fade || cut) {
      hull.onBeforeRender = () => {
        const u = material.uniforms;
        if (fade) u.opacity.value = opacity * fade.current;
        if (cut) {
          u.cutY.value = cut.current.y;
          u.cutBand.value = Math.max(1, cut.current.band);
        }
        material.uniformsNeedUpdate = true;
      };
    }

    // R3F raycasts the entire subtree of any object that has pointer handlers,
    // so without this the hull would double the cost of every pointer move over
    // the model — and, being BackSide, answer with the far side of the mesh.
    hull.raycast = () => {};

    group.add(hull);

    return () => {
      group.remove(hull);
    };
  }, [material, renderOrder, fade, cut, opacity]);

  return <group ref={ref} />;
}
