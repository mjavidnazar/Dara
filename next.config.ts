import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // The app is a single prerendered page. Keep its HTML revalidated so previews and proxies never
  // keep serving an old build after a deploy (hashed /_next/static assets stay cacheable).
  async headers() {
    return [{ source: "/", headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }] }];
  },
  allowedDevOrigins: [
    "ais-dev-ksv6hknjvecsiddgvt5qmp-849891169209.europe-west2.run.app",
    "*.europe-west2.run.app",
    "*.run.app",
    "*.aistudio.google.com",
    "*.e2b.app",
    "localhost:3000",
  ],
};

export default nextConfig;
