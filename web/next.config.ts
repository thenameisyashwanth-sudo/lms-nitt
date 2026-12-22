import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen depends on the signed-in user, so pages render per request.
  // Cache Components stays off until there is shared, cacheable content.
  experimental: {
    authInterrupts: true,
    // Uploads go through a server action. Both limits sit just above the 25 MB cap in settings.
    serverActions: { bodySizeLimit: "26mb" },
    proxyClientMaxBodySize: "26mb",
  },
  serverExternalPackages: ["@react-pdf/renderer", "pg"],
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
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
