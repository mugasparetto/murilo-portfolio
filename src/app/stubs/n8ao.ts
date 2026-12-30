/**
 * Stands in for the `n8ao` package: see `turbopack.resolveAlias` in
 * next.config.ts. @react-three/postprocessing imports it for its <N8AO />
 * effect. To use that effect, take the alias out.
 */
export class N8AOPostPass {
  constructor() {
    throw new Error(
      "n8ao is stubbed out: see turbopack.resolveAlias in next.config.ts",
    );
  }
}
