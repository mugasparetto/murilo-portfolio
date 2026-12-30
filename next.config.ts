import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    resolveAlias: {
      // <N8AO />, which @react-three/postprocessing exports and the page never
      // uses, brings 64KB (gzipped) of noise texture into the first load
      n8ao: "./src/app/stubs/n8ao.ts",
    },
  },
};

export default nextConfig;
