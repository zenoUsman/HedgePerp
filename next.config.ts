import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@pm-amm/sdk", "@anchor-lang/core"],
  turbopack: {},
};

export default nextConfig;
