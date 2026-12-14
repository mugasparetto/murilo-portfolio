"use client";

import { RefObject, useEffect, useRef } from "react";
import { ReactLenis, useLenis } from "lenis/react";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import SceneManager from "./SceneManager";
import FrameCap from "./FrameCap";

import { ScrollYProvider } from "@/app/hooks/ScrollY";
import { SceneRegistryProvider } from "@/app/hooks/SceneRegistry";
import { FOV } from "./poses";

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
        lerp: 0.07,
        smoothWheel: true,
        autoRaf: false,
        syncTouch: true,
      }}
    >
      <SceneRegistryProvider>
        <Canvas
          dpr={[1, 1.5]}
          // <FrameCap /> below owns the loop; see there for why it's capped.
          frameloop="never"
          // Both buffers the composer makes redundant. The scene is drawn
          // into <Postprocessing />'s own render targets and only the final
          // fullscreen pass reaches the default framebuffer, so MSAA there
          // resolves two triangles and antialiases nothing — <SMAA /> is what
          // actually does it. The stencil went with the hero's mask: the name
          // hides behind the door through a `clip-path` cut-out now, and
          // nothing else has ever asked for one.
          gl={{ antialias: false, alpha: false, stencil: false }}
          eventSource={eventSourceRef}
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

        {/* Normal DOM scroller on top */}
        <main ref={eventSourceRef} style={{ position: "relative" }}>
          {children}
        </main>
        <LenisLimitWatch content={eventSourceRef} />
      </SceneRegistryProvider>
    </ReactLenis>
  );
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
