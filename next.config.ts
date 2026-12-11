import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// package.json is the one place the version lives; the footer shows it.
const { version } = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { version: string };

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  env: { APP_VERSION: version },
  // the floating dev badge sits on the ride screen's End button
  devIndicators: false,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
