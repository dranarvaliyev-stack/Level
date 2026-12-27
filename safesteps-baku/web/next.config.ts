import type { NextConfig } from "next";

/**
 * The site is a static export: any host can serve it, and it keeps working without the API.
 * BASE_PATH is for hosting under a folder, for example /safesteps on GitHub Pages.
 */
const base = process.env.BASE_PATH ?? "";

const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: base || undefined,
  images: { unoptimized: true },
  reactStrictMode: false, // the map is a single long-lived WebGL object, double mounting would build it twice
  env: { NEXT_PUBLIC_BASE_PATH: base },
  turbopack: { root: new URL("..", import.meta.url).pathname },
};

export default config;
