"use client";

// first, so it is counting three's loads before any model starts one
import "@/app/loading/loadProgress";

import { RefObject, useEffect, useRef } from "react";
import { ReactLenis, useLenis } from "lenis/react";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import SceneManager from "./SceneManager";
import FrameCap from "./FrameCap";
import IntroController from "@/app/loading/IntroController";
import { canvasFailed, canvasMade, onNoCanvas } from "@/app/loading/intro";

import { drawnInSoftware } from "@/app/helpers/softwareGl";
import { useNoCanvas } from "@/app/hooks/noCanvas";
import { ScrollYProvider } from "@/app/hooks/ScrollY";
import { SceneRegistryProvider } from "@/app/hooks/SceneRegistry";
import { FOV } from "./poses";

/**
 * The canvas's renderer, made here rather than by R3F only to hear about it
 * when the browser won't give a WebGL context, or gives one with no graphics
 * card behind it: the page then goes on without a canvas (see `canvasFailed`).
 *
 * Both buffers the composer makes redundant are off. The scene is drawn into
 * <Postprocessing />'s own render targets and only the final fullscreen pass
 * reaches the default framebuffer, so MSAA there resolves two triangles and
 * antialiases nothing — <SMAA /> is what actually does it. The stencil went
 * with the hero's mask: the name hides behind the door through a `clip-path`
 * cut-out now, and nothing else has ever asked for one.
 *
 * The shader error checks are for development. They ask the driver for three
 * logs at every program's first use, and each one is waited for.
 */
const makeRenderer = (
  defaults: ConstructorParameters<typeof THREE.WebGLRenderer>[0],
) => {
  try {
    const renderer = new THREE.WebGLRenderer({
      ...defaults,
      antialias: false,
      alpha: false,
      stencil: false,
    });
    if (drawnInSoftware(renderer.getContext())) {
      renderer.dispose();
      renderer.forceContextLoss();
      throw new Error("No graphics card to draw the scene with");
    }
    renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    canvasMade();
    return renderer;
  } catch (error) {
    canvasFailed();
    throw error;
  }
};

/**
 * The page's one canvas, behind everything. Taken out once there turns out to be
 * nothing to draw it with: R3F would go on asking for a renderer, and a context
 * that was given back leaves the browser's own broken picture on the page.
 */
function SceneCanvas({
  eventSource,
}: {
  eventSource: RefObject<HTMLElement | null>;
}) {
  if (useNoCanvas()) return null;

  return (
    <Canvas
      dpr={[1, 1.5]}
      // <FrameCap /> below owns the loop; see there for why it's capped.
      frameloop="never"
      gl={makeRenderer}
      // R3F's types leave out the null a ref starts at
      eventSource={eventSource as RefObject<HTMLElement>}
      eventPrefix="client"
      camera={{
        fov: FOV,
        near: 50,
        far: 100000,
        position: [0, 200, 3380],
      }}
      onCreated={({ gl }) => {
        // Make colors match the classic "raw" look more closely
        gl.toneMapping = THREE.NoToneMapping; // ✅ prevents whites/yellows being compressed
        gl.toneMappingExposure = 1.0;

        // Ensure output transform is correct & consistent
        // (In modern three, this is preferred over outputEncoding)
        gl.outputColorSpace = THREE.SRGBColorSpace;
      }}
      style={{
        width: "100%",
        height: "100vh",
        position: "fixed",
        inset: 0,
      }}
    >
      <FrameCap fps={82} />

      <ScrollYProvider>
        <SceneManager />
      </ScrollYProvider>
    </Canvas>
  );
}

export default function ClientProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const eventSourceRef = useRef<HTMLDivElement>(null);

  return (
    // TODO: Decide about syncTouch and lerp values.
    <ReactLenis
      root
      options={{
        lerp: 0.08,
        smoothWheel: true,
        autoRaf: false,
        syncTouch: true,
        touchInertiaExponent: 1.9,
      }}
    >
      <SceneRegistryProvider>
        <SceneCanvas eventSource={eventSourceRef} />

        {/* Normal DOM scroller on top */}
        <main ref={eventSourceRef} style={{ position: "relative" }}>
          {children}
        </main>
        <LenisLimitWatch content={eventSourceRef} />
        <LenisWithoutCanvas />

        {/* the hero's door is the page's loader: see app/loading/intro */}
        <IntroController />
      </SceneRegistryProvider>
    </ReactLenis>
  );
}

/**
 * Runs Lenis when there is no canvas to do it. It moves the page from the
 * canvas's frame loop (see ../hooks/ScrollY) and takes the wheel and the finger
 * from the browser, so without one the page would not scroll at all.
 */
function LenisWithoutCanvas() {
  const lenis = useLenis();

  useEffect(() => {
    if (!lenis) return;
    let raf = 0;
    const off = onNoCanvas(() => {
      const tick = (now: number) => {
        lenis.raf(now);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });

    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [lenis]);

  return null;
}

/**
 * Keeps Lenis's scroll limit in step with the page's height.
 *
 * Lenis measures the page again only when its content box, `<html>`, changes
 * size. `html` and `body` are `height: 100%` (globals.css), so that box is the
 * viewport and does not change when the content grows or shrinks. A page that
 * got shorter (the contact form giving way to its thank-you, for one) left
 * Lenis aiming at the old bottom. Chrome clamps that `scrollTo`. iOS Safari
 * reports the overshoot in `window.scrollY`, which the canvas is placed from
 * (see ../hooks/ScrollY), so the scene carried on scrolling after the copy
 * had stopped.
 *
 * Only the dimensions are re-read, as Lenis's own observer does. A full
 * `lenis.resize()` would also reset the scroll to where it is, cutting short a
 * glide that is still going.
 */
function LenisLimitWatch({
  content,
}: {
  content: RefObject<HTMLElement | null>;
}) {
  const lenis = useLenis();

  useEffect(() => {
    const el = content.current;
    if (!lenis || !el) return;

    const ro = new ResizeObserver(() => lenis.dimensions.resize());
    ro.observe(el, { box: "border-box" });
    return () => ro.disconnect();
  }, [lenis, content]);

  return null;
}
