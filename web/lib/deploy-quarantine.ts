/**
 * The deployment quarantine at RUNTIME (the build gate alone can be bypassed,
 * e.g. by `vercel build` without VERCEL_ENV followed by `vercel deploy
 * --prebuilt --prod`). Checked when the server starts (instrumentation.ts)
 * and on every request (proxy.ts). Edge-safe: one JSON import.
 *
 *  - A Vercel PRODUCTION deployment runs only after the owner's go-live
 *    approval (gate G): H2G_PRODUCTION_CUTOVER=approved-by-owner. The same
 *    value lets the build run (scripts/vercel-ignore.mjs, next.config.ts).
 *    And only as a build that found the owner's `GO Deploy <sha>` comment for its
 *    own commit (scripts/go-deploy.mjs stamps lib/go-deploy-stamp.json).
 *    Production is strict in-place only: with H2G_SYNC_MODE or
 *    H2G_LEGACY_UPSTREAM_ACK set at all (any non-empty value) it does not serve.
 *  - A Vercel PREVIEW runs only as synthetic staging (H2G_STAGING=synthetic).
 *  - Synthetic staging refuses to run with any real-credential variable set.
 */

import vercelMarkers from "./vercel-markers.json";
import goStamp from "./go-deploy-stamp.json";

type Env = Record<string, string | undefined>;

export const PRODUCTION_CUTOVER_ACK = "approved-by-owner";

/** Variables of the upstream (uploads and deletes) mode; production refuses them at any value. */
export const LEGACY_MODE_ENV = ["H2G_SYNC_MODE", "H2G_LEGACY_UPSTREAM_ACK"] as const;

export const STAGING_FORBIDDEN_ENV = [
  "HEVY_API_KEY",
  "GITHUB_PAT",
  "GARMIN_EMAIL",
  "GARMIN_PASSWORD",
  "GARMIN_LOGIN_WORKER_URL",
  "H2G_DIRECT_GARMIN_LOGIN",
  "H2G_CREDENTIALS_KEY",
  "H2G_CREDENTIALS_KEYS_PREVIOUS",
  "COLLECTOR_URL",
  "COLLECTOR_TOKEN",
  "INTERVALS_API_KEY",
  "INTERVALS_ATHLETE_ID",
  "H2G_STRICT_AUTOMATIC",
] as const;

/**
 * Secrets that belong to the dashboard itself (sign-in and session seed, cron
 * bearer). Staging sets its own, staging-only values; they unlock nothing
 * outside the deployment. Every other credential-like variable the dashboard
 * reads must be in STAGING_FORBIDDEN_ENV (deploy-quarantine.test.ts checks
 * the source for drift).
 */
export const STAGING_OWN_SECRETS = ["H2G_PASSWORD", "H2G_PASSWORD_HASH", "H2G_SECRET", "HEVY2GARMIN_SECRET", "CRON_SECRET"] as const;

/** Why this process must not serve, or null. */
export function quarantineViolation(env: Env = process.env, approved: string | null = goStamp.commit): string | null {
  const vercelEnv = (env.VERCEL_ENV ?? "").trim();
  const staging = (env.H2G_STAGING ?? "").trim() === "synthetic";
  // Audit H-12: anything that looks like Vercel must say which of the two it is.
  const onVercel = vercelMarkers.some((k) => (env[k] ?? "").trim() !== "");
  if (onVercel && vercelEnv !== "production" && vercelEnv !== "preview") {
    return "this deployment is quarantined: it runs on Vercel, but VERCEL_ENV is neither production nor preview";
  }
  if (vercelEnv === "production") {
    if (staging) return "synthetic staging must never run as a Vercel production deployment";
    const legacy = LEGACY_MODE_ENV.filter((k) => (env[k] ?? "").trim() !== "");
    if (legacy.length) return `a production deployment runs strict in-place only: unset ${legacy.join(", ")}`;
    if ((env.H2G_PRODUCTION_CUTOVER ?? "").trim() !== PRODUCTION_CUTOVER_ACK) {
      return "this deployment is quarantined: a production deployment needs the owner's go-live cutover (H2G_PRODUCTION_CUTOVER=approved-by-owner)";
    }
    if (!approved || (env.VERCEL_GIT_COMMIT_SHA ?? "") !== approved) {
      return "this deployment is quarantined: its build did not find the owner's GO Deploy comment for its commit";
    }
  }
  if (vercelEnv === "preview" && !staging) return "a preview of this migration candidate runs only as synthetic staging (H2G_STAGING=synthetic)";
  if (staging) {
    const present = STAGING_FORBIDDEN_ENV.filter((k) => (env[k] ?? "").trim() !== "");
    if (present.length) return `synthetic staging refuses to run with ${present.join(", ")} set`;
  }
  return null;
}
