import type { NextConfig } from "next";
import vercelMarkers from "./lib/vercel-markers.json";

// Deployment quarantine at build time: a Vercel build fails closed unless it is
//  - a PREVIEW in synthetic staging mode (gate E: H2G_STAGING=synthetic,
//    lib/staging-mode.ts), which can hold no credential and reaches no external
//    service, or
//  - a PRODUCTION build after the owner's go-live cutover
//    (H2G_PRODUCTION_CUTOVER=approved-by-owner, never with the staging flag, and
//    never with a legacy-mode variable set at all: production is strict only).
// scripts/vercel-ignore.mjs decides the same before the build, and
// lib/deploy-quarantine.ts again at runtime.
{
  const vercelEnv = (process.env.VERCEL_ENV ?? "").trim();
  const staging = (process.env.H2G_STAGING ?? "").trim() === "synthetic";
  const cutover = (process.env.H2G_PRODUCTION_CUTOVER ?? "").trim() === "approved-by-owner";
  const legacy = ["H2G_SYNC_MODE", "H2G_LEGACY_UPSTREAM_ACK"].some((k) => (process.env[k] ?? "").trim() !== "");
  const allowed = (vercelEnv === "preview" && staging) || (vercelEnv === "production" && cutover && !staging && !legacy);
  // Audit H-12: a build that looks like Vercel without saying production or preview is refused too.
  const onVercel = vercelMarkers.some((k) => (process.env[k] ?? "").trim() !== "");
  if (onVercel && !allowed) {
    throw new Error("This Vercel build is not approved: only a synthetic-staging preview, or production after the owner's go-live cutover (H2G_PRODUCTION_CUTOVER)");
  }
}

// Optional path prefix for a self-hosted dashboard behind a reverse proxy
// (e.g. "/tools/hevy2garmin"). Read at build time: Next.js bakes it into the
// bundle, so the image is built for the path it is served under.
const basePath = (process.env.H2G_BASE_PATH ?? "").replace(/\/+$/, "");

// Mirrors lib/demo.ts demoMode(). The public demo serves fixed sample data with
// no database, so Vercel's CDN can hold its pages for six hours. Off the demo
// this is empty, so a self-hosted deployment is unchanged.
const demo = ["1", "true", "yes", "on"].includes((process.env.DEMO_MODE ?? "").trim().toLowerCase());

const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  poweredByHeader: false,
  async headers() {
    const everywhere = {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    };
    if (!demo) return [everywhere];
    return [
      everywhere,
      {
        source: "/:path((?!api/|_next/).*)",
        headers: [
          { key: "Vercel-CDN-Cache-Control", value: "max-age=21600, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
  // `standalone` is for Docker self-hosting. On Vercel it corrupts the Edge
  // middleware bundle (pulls in Node-only `__dirname` → MIDDLEWARE_INVOCATION_FAILED),
  // so only enable it off-Vercel; Vercel uses its own optimized output.
  output: process.env.VERCEL ? undefined : "standalone",
  // Don't auto-generate AGENTS.md / CLAUDE.md on build (those are local-only).
  agentRules: false,
  // Parity with the Python dashboard's GET /sync → dashboard (#461).
  async redirects() {
    return [{ source: "/sync", destination: "/dashboard", permanent: false }];
  },
};

export default nextConfig;
