import type { NextConfig } from "next";

// 個人データだけを扱うため、キャッシュ前提の機能（cacheComponents 等）は使わない。
const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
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
