import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local admin console testing: Next.js blocks cross-origin dev assets
  // (/_next/hmr) for hosts it does not recognise, which stops React from
  // hydrating and leaves the page inert. Both loopback spellings are used
  // locally, so both are allowed in development only.
  allowedDevOrigins: ["127.0.0.1", "localhost"]
};

export default nextConfig;
