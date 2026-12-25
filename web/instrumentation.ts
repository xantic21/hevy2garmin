/**
 * Runs once when the Node.js server starts (Next.js instrumentation hook).
 *
 * In strict in-place mode it installs the Garmin network firewall on the
 * process-wide fetch BEFORE any request is served, so every code path,
 * including ones added later, meets the same default-deny policy.
 *
 * Before that, in every runtime, it installs the Worker block while
 * H2G_DIRECT_GARMIN_LOGIN is on (lib/worker-block.ts).
 */
export async function register(): Promise<void> {
  const { installWorkerBlock } = await import("./lib/worker-block");
  if (installWorkerBlock()) {
    console.log(`[h2g] worker block active (${process.env.NEXT_RUNTIME ?? "nodejs"}): no request to *.workers.dev leaves this server`);
  }
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // The quarantine at runtime: a production or non-staging preview deployment does not start.
  const { quarantineViolation } = await import("./lib/deploy-quarantine");
  const violation = quarantineViolation();
  if (violation) throw new Error(`[quarantine] ${violation}`);
  const { assertStagingEnvironment, stagingMode } = await import("./lib/staging-mode");
  // Synthetic staging refuses to start as a production deployment or outside strict mode.
  assertStagingEnvironment();
  const { ensureStrictFirewall } = await import("./lib/strict-sync");
  if (ensureStrictFirewall()) {
    console.log("[strict] Garmin network firewall installed: uploads, deletes and non-merge writes are refused");
  }
  if (stagingMode()) {
    console.log("[staging] synthetic staging: Hevy and Garmin are simulated in-process; no external network, no credentials");
  }
}
