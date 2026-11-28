#!/usr/bin/env node
/**
 * Vercel "Ignored Build Step" (web/vercel.json → ignoreCommand).
 * Exit 0 = Vercel skips the build, exit 1 = the build runs.
 *
 * A build runs ONLY for
 *  - a preview deployment in synthetic staging mode (H2G_STAGING=synthetic, gate E), or
 *  - a production deployment after the owner's go-live cutover
 *    (H2G_PRODUCTION_CUTOVER=approved-by-owner, never together with the staging
 *    flag, and never with a legacy-mode variable set: production is strict only).
 * Everything else is skipped here, and next.config.ts refuses it again at build
 * time; the runtime quarantine (lib/deploy-quarantine.ts) checks once more.
 */
const env = (process.env.VERCEL_ENV ?? "").trim();
const staging = (process.env.H2G_STAGING ?? "").trim() === "synthetic";
const cutover = (process.env.H2G_PRODUCTION_CUTOVER ?? "").trim() === "approved-by-owner";
// Production is strict in-place only: any legacy-mode variable, whatever its value, refuses it.
const legacy = ["H2G_SYNC_MODE", "H2G_LEGACY_UPSTREAM_ACK"].filter((k) => (process.env[k] ?? "").trim() !== "");
if (env === "preview" && staging) {
  console.log("[quarantine] synthetic staging preview: building");
  process.exit(1);
}
if (env === "production" && cutover && !staging && legacy.length === 0) {
  console.log("[quarantine] production after the owner's go-live cutover: building");
  process.exit(1);
}
console.log(
  `[quarantine] build skipped: only a synthetic-staging preview or a production build after the go-live cutover may build (VERCEL_ENV=${env || "unset"}, H2G_STAGING=${staging ? "synthetic" : "unset"}, H2G_PRODUCTION_CUTOVER=${cutover ? "approved-by-owner" : "unset"}${legacy.length ? `, legacy-mode variables set: ${legacy.join(", ")}` : ""})`,
);
process.exit(0);
