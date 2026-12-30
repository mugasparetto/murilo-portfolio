import { introWaveChunk } from "./introWave";
import {
  doorReflectFunctions,
  doorReflectUniforms,
} from "./reflectionShader";
import { gridFunctions } from "./gridShader";
import { gridSpotChunk } from "@/app/helpers/gridSpotlight";
import { figureShadowChunk } from "./figureShadowShader";
import { terrainCutChunk, terrainField } from "./terrainField";

export const terrainVertex = /* glsl */ `
  varying vec2 vGridUv;
  varying float vWorldZ;
  varying vec3 vWorldPos;

${terrainField}
  void main() {
    vec3 pos = position;

    vec4 world = modelMatrix * vec4(pos, 1.0);
    vWorldZ = world.z;

    // Field space. The terrain is one infinite field sliding toward the camera;
    // a tile is only a window onto it. Height *and* grid are functions of this
    // coordinate and never of the tile's own uv, so a tile carries no identity:
    // drop it anywhere on the field's vertex lattice and it draws exactly what
    // was already there.
    vec2 field = vec2(world.x, world.z - uScroll);

    // Same cells as the old per-tile uv (uGrid across uWidth by uTileLength),
    // but anchored to the field instead of to the mesh, so the lines survive a
    // tile being repositioned.
    vGridUv = vec2(
      world.x / uWidth,
      -(world.z - uGridScroll) / uTileLength
    ) + 0.5;

    vec2 samplePos = field * uXYScale;

    float n = warpedFbm(samplePos);
    float nn = clamp(n * 0.5 + 0.5, 0.0, 1.0);

    float x01 = normX(pos.x);

    float bowl = bowlProfile(x01) * uBowlStrength;
    float ramp = noiseRamp(x01);
    ramp *= uEdgeStrength;

    float clusters = clusterMask(field);
    ramp *= mix(1.0, clusters, uClusterStrength);

    float depthScale = heightFalloff(world.z);

    pos.y += bowl * depthScale;
    pos.y += nn * uDiff * ramp * depthScale;

    // after displacement, so the door's light pool sits on the actual surface
    vWorldPos = (modelMatrix * vec4(pos, 1.0)).xyz;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

/**
 * The terrain's cut face, filled in.
 *
 * The terrain is discarded in front of `uClipZ`, so it can't draw over the
 * About backdrop just behind that depth. That leaves it cut open like a
 * slice of cake. Where the cut stands higher than the backdrop's top edge, a
 * ray passing under the cut goes underneath the ground and finds only sky.
 * That happens out at the sides, where the bowl and the edge ridges lift the
 * ground: on a wide, short window, a pocket of stars between the ground and the
 * backdrop during the hand-over to About.
 *
 * This is a strip hung from the cut down to `uCurtainDrop` below it. Its top
 * edge is the cut exactly, as the mesh draws it (see `terrainCutChunk`): two
 * straight pieces per cell, so a top vertex for each corner of that line.
 *
 * - `aKind` 0: on the column at `aCell`'s left edge
 * - `aKind` 1: where the cut crosses that cell's diagonal
 *
 * Both move with the scroll, along with the rows.
 *
 * Then the whole strip slides back along the eye rays to `uCurtainZ`, which
 * keeps its outline on screen but puts it behind the backdrop. The backdrop
 * still covers it wherever the backdrop is, and it fills only the pockets.
 */
export const terrainCurtainVertex = /* glsl */ `
${terrainCutChunk}
  attribute float aCell;
  attribute float aKind;
  attribute float aBottom;

  uniform float uCurtainZ;
  uniform float uCurtainDrop;

  void main() {
    float zFar;
    float zNear;
    float f;
    cutRows(zFar, zNear, f);

    float x0 = -uWidth * 0.5 + aCell * uColStep;
    vec2 p = aKind < 0.5
      ? vec2(x0, cutOnColumn(x0, zFar, zNear, f))
      : cutOnDiagonal(x0, zFar, zNear, f);

    vec4 world = modelMatrix * vec4(p.x, p.y - aBottom * uCurtainDrop, uClipZ, 1.0);

    // back along the eye ray, so it draws where the cut does, behind the backdrop
    float k = (cameraPosition.z - uCurtainZ) / max(cameraPosition.z - world.z, 1.0);
    world.xyz = cameraPosition + (world.xyz - cameraPosition) * k;

    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const terrainCurtainFragment = /* glsl */ `
  uniform vec3 uFillColor;

  void main() {
    gl_FragColor = vec4(uFillColor, 1.0);
  }
`;

export const terrainFragment = /* glsl */ `
  varying vec2 vGridUv;
  varying float vWorldZ;
  varying vec3 vWorldPos;
  uniform float uClipZ;

  uniform float uLineWidth;
  uniform vec3 uLineColor;
  uniform vec3 uFillColor;

  uniform float uMaskNearZ;
  uniform float uMaskFarZ;
  uniform float uMaskPower;
  uniform float uUseHardClip;

  // how the lines dim with distance from the camera
  uniform float uLineFadeNear;
  uniform float uLineFadeFar;
  uniform float uLineFadePower;
  uniform float uLineFadeMin;

  // ✅ new: grid density (cells per 1.0 UV)
  uniform float uGrid;

  // --- door light pool: the patch of ground just before the first step ---
  uniform vec2 uPoolCenter;   // world XZ
  uniform vec2 uPoolSize;     // world half extents
  uniform float uPoolStrength;

  // --- the hover spotlight (see app/helpers/gridSpotlight) ---
  uniform vec4 uSpotHit;   // world point under the cursor, w its share of light
  uniform float uSpotGain;
  uniform float uSpotWiden;
  uniform float uSpotWash;

  uniform float uFigureGround;   // the ground's share of the figure's shadow

${doorReflectUniforms}
${doorReflectFunctions}
${gridFunctions}
${gridSpotChunk}
${introWaveChunk}
${figureShadowChunk}

  void main() {
    if (vWorldZ > uClipZ) discard;

    // ---- HOVER SPOTLIGHT: where it lands ----
    // Everything within the radius of the point under the cursor, which
    // <Terrain /> finds on the CPU (see scene-core/groundSpot): a pool lying
    // on the floor, a patch following a hill, nothing behind either.
    float spot = gridSpotFalloff(distance(vWorldPos, uSpotHit.xyz)) * uSpotHit.w;

    // ---- LINE FADE ----
    // Brightest by the camera, sinking toward the horizon. It's the lines' color
    // that fades, not the surface's alpha: the ground has to stay opaque, or the
    // stars and the mountains would come through it as it dims.
    float away = clamp(
      (distance(cameraPosition, vWorldPos) - uLineFadeNear) /
        max(uLineFadeFar - uLineFadeNear, 1.0),
      0.0,
      1.0
    );
    float near = mix(uLineFadeMin, 1.0, pow(1.0 - away, uLineFadePower));
    vec3 lineColor = mix(uFillColor, uLineColor, near);

    // ---- THE FIGURE'S SHADOW ----
    // the end of it, where it runs on off the first step, until that step lifts
    float shade = uFigureGround > 0.0
      ? figureShade(vWorldPos) * uFigureGround
      : 0.0;
    lineColor *= figureLines(shade);

    // ---- HOVER SPOTLIGHT ----
    // The lines under the cursor go past white, for the bloom, and a little
    // wider. Both through the line fade: toward the horizon the cells shrink
    // below a pixel and the lines merge into a solid, which lit at full would
    // be a bright smear rather than a lit grid.
    float lit = spot * near;
    float grid = gridFactor(
      vGridUv,
      vec2(uGrid),
      uLineWidth * (1.0 + uSpotWiden * lit)
    );
    vec3 hot = mix(uFillColor, uSpotColor * uSpotGain, near);
    lineColor = mix(lineColor, hot, spot);
    vec3 cellColor = uFillColor + uSpotColor * (uSpotWash * lit);

    // On lines => grid~0 => lineColor. Inside => grid~1 => cellColor.
    vec3 color = mix(lineColor, cellColor, grid);

    // the page's intro, which draws the grid in (see introWave)
    if (uUnlit > 0.0) {
      color = color * waveLit(vWorldPos.xz)
            + waveHot(vWorldPos.xz) * ((1.0 - grid) * (0.25 + near));
    }

    // ---- DOOR LIGHT POOL ----
    // Soft blob in world XZ, so it stays put while the terrain tiles scroll
    // through it. Placed to cover the ground right in front of the first step.
    if (uPoolStrength > 0.001) {
      vec2 q = (vWorldPos.xz - uPoolCenter) / max(uPoolSize, vec2(1.0));
      float pool = 1.0 - smoothstep(0.35, 1.0, length(q));

      if (pool > 0.001) {
        // raw: the pool is placed and weighted by hand, so it skips the
        // distance falloff that would otherwise crush it this far from the door
        color += doorReflectionRaw(vWorldPos, vec3(0.0, 1.0, 0.0))
               * (pool * uPoolStrength * (1.0 - shade));
      }
    }

    float t = smoothstep(uMaskNearZ, uMaskFarZ, vWorldZ);
    float fade = pow(1.0 - t, uMaskPower);

    if (uUseHardClip > 0.5) {
      if (vWorldZ < uMaskFarZ) discard;
      fade = 1.0;
    }

    gl_FragColor = vec4(color, fade);
  }
`;
