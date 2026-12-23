import type { NextConfig } from "next";

// The end-to-end tests run their own dev server beside yours, so they need their own build folder.
const e2e = process.env.LMS_E2E === "1";

const nextConfig: NextConfig = {
  ...(e2e && { distDir: ".next/e2e", typescript: { tsconfigPath: "tests/e2e/tsconfig.next.json" } }),
  // Every screen depends on the signed-in user, so pages render per request.
  // Cache Components stays off until there is shared, cacheable content.
  experimental: {
    authInterrupts: true,
    // Uploads go through a server action. Both limits sit just above the 25 MB cap in settings.
    serverActions: { bodySizeLimit: "26mb" },
    proxyClientMaxBodySize: "26mb",
  },
  serverExternalPackages: ["@react-pdf/renderer", "pg"],
  // 90 is for the campus photographs, which are small originals.
  images: { qualities: [75, 90] },
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  turbopack: {
    // The repository root has its own lock file, so say which folder is the app.
    root: __dirname,
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
