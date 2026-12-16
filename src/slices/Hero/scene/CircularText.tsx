import { useRef, useCallback, useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { useTexture } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";

import { claimPress } from "@/app/helpers/press";

interface CircularTextProps {
  text: string;
  radius?: number;
  fontSize?: number;
  font?: string;
  color?: THREE.ColorRepresentation;
  spinDuration?: number;
  onHover?: "slowDown" | "speedUp" | "pause" | "goBonkers";
  position?: [number, number, number];
  centerImage?: string;
  centerImageSize?: number;
  /** Square canvas size the ring is baked into. Power of two. */
  resolution?: number;
  /** How far outside the ring, in world units, the pointer still pulls it. */
  magnetPadding?: number;
  /** Pointer offset is divided by this — higher means a weaker pull. */
  magnetStrength?: number;
  magnetDisabled?: boolean;
  /**
   * Draw order for the ring and its centre, for a ring that has to come after
   * something transparent — the contact's badge, over the Works wash (20).
   */
  renderOrder?: number;
  /**
   * Frame priority the spin, hover scale and magnet run at. A ring hung off a
   * camera something else poses partway through the frame has to run after
   * that, or the pointer is cast from the wrong place: the contact's badge
   * runs after the tunnel takes the camera (0.5) and the badge is placed
   * (0.55). Above 0, so before the composer draws at 1.
   */
  framePriority?: number;
  /**
   * Hover from the frame loop's own pointer test instead of R3F's pointer
   * events. Those raycast with whatever pose the camera holds between frames,
   * which for a ring drawn under a camera posed mid-frame is not the one it
   * was drawn with.
   */
  frameHover?: boolean;
}

/** How each hover mode maps onto the base spin. */
const HOVER_STATES: Record<
  NonNullable<CircularTextProps["onHover"]>,
  { timeScale: number; scale: number }
> = {
  slowDown: { timeScale: 0.5, scale: 1 },
  speedUp: { timeScale: 5, scale: 1 },
  pause: { timeScale: 0, scale: 1 },
  goBonkers: { timeScale: 20, scale: 0.8 },
};

/** Critically-underdamped spring approximating GSAP's elastic.out(1, 0.75) bounce. */
const SCALE_SPRING = { stiffness: 170, damping: 12 };
/** Exponential decay rate for the timeScale ramp — ~95% of the way there in 0.6s, like power2.out. */
const RAMP_LAMBDA = 5;

/** Magnet follow/release rates, standing in for the DOM version's 0.3s ease-out / 0.5s ease-in-out. */
const MAGNET_ATTRACT_LAMBDA = 10;
const MAGNET_RELEASE_LAMBDA = 6;

const FALLBACK_FAMILY = "sans-serif";

/** One FontFace per URL, shared across every instance and remount. */
const fontFamilyCache = new Map<string, Promise<string>>();

export function loadFontFamily(src: string): Promise<string> {
  // Already a family name rather than a URL — hand it straight to the canvas.
  if (!/[/.]/.test(src)) return Promise.resolve(src);

  let pending = fontFamilyCache.get(src);
  if (!pending) {
    const family = `CircularText-${src.replace(/[^\w-]/g, "_")}`;
    pending = new FontFace(family, `url(${JSON.stringify(src)})`)
      .load()
      .then((face) => {
        document.fonts.add(face);
        return family;
      })
      .catch((error) => {
        console.warn(`CircularText: could not load font "${src}"`, error);
        return FALLBACK_FAMILY;
      });
    fontFamilyCache.set(src, pending);
  }
  return pending;
}

/**
 * Draws the ring of glyphs into a canvas using the same polar layout the
 * per-letter meshes used to: letter `i` sits `i/len` of a turn clockwise from
 * the top, with its top edge on the circle and the glyph growing inward.
 */
function drawRing(
  canvas: HTMLCanvasElement,
  {
    text,
    radius,
    fontSize,
    family,
    extent,
  }: {
    text: string;
    radius: number;
    fontSize: number;
    family: string;
    extent: number;
  },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const letters = Array.from(text);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  // Work in world units from here on, origin at the ring's centre. Canvas Y
  // points down, which flips handedness — so a positive rotation here reads
  // clockwise on screen, matching Three's negative-Z rotation.
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(canvas.width / (2 * extent), canvas.height / (2 * extent));

  ctx.font = `${fontSize}px "${family}"`;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  letters.forEach((letter, i) => {
    ctx.save();
    ctx.rotate((i / letters.length) * Math.PI * 2);
    ctx.fillText(letter, 0, -radius);
    ctx.restore();
  });

  ctx.restore();
}

const CircularText: React.FC<CircularTextProps> = ({
  text,
  radius = 100,
  fontSize = 24,
  font = "/fonts/PPMonumentNormal-Regular.woff2",
  color = "white",
  spinDuration = 20,
  onHover = "speedUp",
  position = [0, 0, 0],
  centerImage = "/textures/star.webp",
  centerImageSize = fontSize * 2,
  resolution = 1024,
  magnetPadding = 20,
  magnetStrength = 5,
  magnetDisabled = false,
  renderOrder = 0,
  framePriority = 0,
  frameHover = false,
}) => {
  const { gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const centerTexture = useTexture(centerImage);

  // Half-width of the baked quad — the outermost glyph edge sits on `radius`,
  // the extra `fontSize` is the same padding the hit area always used.
  const extent = radius + fontSize;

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

  // The whole ring is one texture, so the 31 troika text meshes this used to
  // spawn collapse into a single draw call — which matters double here, since
  // NameLayerOverlay renders the scene more than once per frame.
  const ringTexture = useMemo(() => {
    if (!family) return null;

    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = resolution;
    drawRing(canvas, { text, radius, fontSize, family, extent });

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = gl.capabilities.getMaxAnisotropy();
    return texture;
  }, [family, text, radius, fontSize, extent, resolution, gl]);

  useEffect(() => () => ringTexture?.dispose(), [ringTexture]);

  // Current + target values driven by useFrame, so hover just retargets them.
  const timeScaleRef = useRef(1);
  const targetTimeScaleRef = useRef(1);
  const scaleRef = useRef(1);
  const targetScaleRef = useRef(1);
  const scaleVelocityRef = useRef(0);

  // Magnet: the group's untouched home in parent space, plus the live offset
  // the pointer has pulled it by.
  const basePosition = useMemo(
    () => new THREE.Vector3(...position),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [position[0], position[1], position[2]],
  );
  const magnetOffsetRef = useRef(new THREE.Vector3());
  // Scratch objects, so the pointer test allocates nothing per frame.
  const magnet = useMemo(
    () => ({
      raycaster: new THREE.Raycaster(),
      plane: new THREE.Plane(),
      normal: new THREE.Vector3(),
      hit: new THREE.Vector3(),
      home: new THREE.Vector3(),
      target: new THREE.Vector3(),
    }),
    [],
  );

  /** whether the frame loop last saw the pointer over the ring (`frameHover`) */
  const frameOverRef = useRef(false);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;

    timeScaleRef.current = THREE.MathUtils.damp(
      timeScaleRef.current,
      targetTimeScaleRef.current,
      RAMP_LAMBDA,
      delta,
    );

    // Three's +Z rotation reads counter-clockwise on screen, the opposite of
    // CSS's clockwise spin, so go negative to keep the same spin direction.
    group.rotation.z -=
      ((Math.PI * 2) / spinDuration) * timeScaleRef.current * delta;

    // Semi-implicit Euler spring integration for the elastic hover scale.
    const displacement = scaleRef.current - targetScaleRef.current;
    const acceleration =
      -SCALE_SPRING.stiffness * displacement -
      SCALE_SPRING.damping * scaleVelocityRef.current;
    scaleVelocityRef.current += acceleration * delta;
    scaleRef.current += scaleVelocityRef.current * delta;
    group.scale.setScalar(scaleRef.current);

    // --- magnet ---------------------------------------------------------
    // Same rule as the DOM version, just measured in world units instead of
    // pixels: while the pointer sits inside the ring's box grown by `padding`,
    // the group chases a fraction of the pointer's offset from its home.
    const parent = group.parent;
    const { raycaster, plane, normal, hit, home, target } = magnet;
    target.set(0, 0, 0);
    let over = false;

    // Shown at all? Only asked for a frame-driven hover: R3F's events already
    // skip what isn't drawn, and the magnet of a hidden ring is never seen.
    let shown = true;
    if (frameHover) {
      for (let o: THREE.Object3D | null = group; o; o = o.parent) {
        if (!o.visible) {
          shown = false;
          break;
        }
      }
    }

    if ((!magnetDisabled || frameHover) && parent && shown) {
      // The parent may have been moved earlier this frame (see
      // `framePriority`), after three last refreshed its matrices.
      parent.updateWorldMatrix(true, false);

      // Cast the pointer at the plane the ring lives in, expressed in world
      // space so any transform on the parent is accounted for.
      home.copy(basePosition).applyMatrix4(parent.matrixWorld);
      normal.set(0, 0, 1).transformDirection(parent.matrixWorld).normalize();
      plane.setFromNormalAndCoplanarPoint(normal, home);

      raycaster.setFromCamera(state.pointer, state.camera);

      if (raycaster.ray.intersectPlane(plane, hit)) {
        // Back into parent space, where `extent` and `position` are measured.
        parent.worldToLocal(hit).sub(basePosition);

        const reach = extent + magnetPadding;
        if (
          !magnetDisabled &&
          Math.abs(hit.x) < reach &&
          Math.abs(hit.y) < reach
        ) {
          target.copy(hit).divideScalar(magnetStrength);
        }

        // the hit circle, where it is drawn: pulled and scaled
        const r = extent * scaleRef.current;
        const dx = hit.x - magnetOffsetRef.current.x;
        const dy = hit.y - magnetOffsetRef.current.y;
        over = dx * dx + dy * dy < r * r;
      }
    }

    if (frameHover && over !== frameOverRef.current) {
      frameOverRef.current = over;
      if (over) handlePointerOver();
      else handlePointerOut();
    }

    // Snapping back is deliberately lazier than being pulled in.
    const lambda = target.lengthSq()
      ? MAGNET_ATTRACT_LAMBDA
      : MAGNET_RELEASE_LAMBDA;
    const offset = magnetOffsetRef.current;
    offset.x = THREE.MathUtils.damp(offset.x, target.x, lambda, delta);
    offset.y = THREE.MathUtils.damp(offset.y, target.y, lambda, delta);
    offset.z = THREE.MathUtils.damp(offset.z, target.z, lambda, delta);

    group.position.copy(basePosition).add(offset);
  }, framePriority);

  const applyState = useCallback((timeScale: number, scale: number) => {
    targetTimeScaleRef.current = timeScale;
    targetScaleRef.current = scale;
  }, []);

  const handlePointerOver = useCallback(() => {
    if (!onHover) return;
    const { timeScale, scale } = HOVER_STATES[onHover] ?? {
      timeScale: 1,
      scale: 1,
    };
    applyState(timeScale, scale);
  }, [onHover, applyState]);

  const handlePointerOut = useCallback(() => applyState(1, 1), [applyState]);

  return (
    <group ref={groupRef} position={position}>
      {/* Hit area for the whole circle, not just the glyphs. The handlers live
          here rather than on the group because R3F raycasts an interactive
          object's descendants too — keeping them off the group means the ring
          and the sprite are never tested on pointermove. `material.visible`
          skips the draw while leaving the mesh raycastable. */}
      <mesh
        onPointerOver={frameHover ? undefined : handlePointerOver}
        onPointerOut={frameHover ? undefined : handlePointerOut}
        onPointerDown={
          frameHover ? undefined : (e) => claimPress(e.nativeEvent)
        }
      >
        <circleGeometry args={[extent, 32]} />
        <meshBasicMaterial visible={false} />
      </mesh>

      {ringTexture && (
        <mesh renderOrder={renderOrder}>
          <planeGeometry args={[extent * 2, extent * 2]} />
          <meshBasicMaterial
            map={ringTexture}
            color={color}
            transparent
            depthWrite={false}
          />
        </mesh>
      )}

      {/* tinted with the ring, so a black ring has a black centre */}
      <sprite
        scale={[centerImageSize, centerImageSize, 1]}
        renderOrder={renderOrder}
      >
        <spriteMaterial
          map={centerTexture}
          color={color}
          transparent
          depthWrite={false}
        />
      </sprite>
    </group>
  );
};

export default CircularText;
