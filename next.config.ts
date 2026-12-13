import type { NextConfig } from "next";

/**
 * Sent with every page and API response. The content policy stops the app being framed, having its
 * forms pointed elsewhere or loading plugins. It does not yet restrict scripts (that needs per-request
 * nonces), which is listed as open work in docs/DEPLOYMENT.md.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  // Browsers ignore this over plain HTTP, so it is harmless in development.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Native and connection-holding packages stay outside the bundle.
  serverExternalPackages: ["@node-rs/argon2", "pg", "ioredis", "bullmq"],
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
