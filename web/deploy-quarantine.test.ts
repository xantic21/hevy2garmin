/**
 * The deployment quarantine (gates E and G): Vercel may build a PREVIEW only in
 * synthetic staging mode, and PRODUCTION only after the owner's go-live cutover
 * (H2G_PRODUCTION_CUTOVER=approved-by-owner). Both decided twice at build time
 * (ignored build step, next.config.ts) and again at runtime. Automatic Git
 * deployments stay off; the one Vercel cron answers 423 until the owner enables
 * automatic sync.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const ignore = (env: Record<string, string>) => {
  try {
    execFileSync(process.execPath, [join(__dirname, "scripts", "vercel-ignore.mjs")], { env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv, stdio: "pipe" });
    return 0;
  } catch (e) {
    return (e as { status: number }).status;
  }
};

describe("Vercel ignored build step (exit 1 = build)", () => {
  it.each([
    [{ VERCEL_ENV: "preview", H2G_STAGING: "synthetic" }, 1],
    [{ VERCEL_ENV: "production", H2G_STAGING: "synthetic" }, 0],
    [{ VERCEL_ENV: "production" }, 0],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "yes" }, 0],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner" }, 1],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", H2G_STAGING: "synthetic" }, 0],
    [{ VERCEL_ENV: "preview", H2G_PRODUCTION_CUTOVER: "approved-by-owner" }, 0],
    [{ VERCEL_ENV: "development", H2G_PRODUCTION_CUTOVER: "approved-by-owner" }, 0],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", H2G_SYNC_MODE: "legacy_upstream" }, 0],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", H2G_SYNC_MODE: "strict_inplace" }, 0],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", H2G_LEGACY_UPSTREAM_ACK: "x" }, 0],
    [{ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", H2G_SYNC_MODE: "   " }, 1],
    [{ VERCEL_ENV: "preview" }, 0],
    [{ VERCEL_ENV: "preview", H2G_STAGING: "Synthetic" }, 0],
    [{ VERCEL_ENV: "development", H2G_STAGING: "synthetic" }, 0],
    [{}, 0],
  ])("%o → %i", (env, code) => {
    expect(ignore(env as Record<string, string>)).toBe(code);
  });
});

describe("next.config.ts refuses every Vercel build but a synthetic-staging preview or a production after the cutover", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const load = async (env: Record<string, string>) => {
    for (const [k, v] of Object.entries({ VERCEL_ENV: "", H2G_STAGING: "", H2G_PRODUCTION_CUTOVER: "", H2G_SYNC_MODE: "", H2G_LEGACY_UPSTREAM_ACK: "", ...env })) vi.stubEnv(k, v);
    vi.resetModules();
    return import("./next.config");
  };
  it("production, even with the staging flag: refused", async () => {
    await expect(load({ VERCEL_ENV: "production", H2G_STAGING: "synthetic" })).rejects.toThrow(/not approved/);
  });
  it("production without the exact cutover value: refused", async () => {
    await expect(load({ VERCEL_ENV: "production" })).rejects.toThrow(/not approved/);
    await expect(load({ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "yes" })).rejects.toThrow(/not approved/);
  });
  it("production after the cutover: allowed; with the staging flag as well: refused", async () => {
    await expect(load({ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner" })).resolves.toBeTruthy();
    await expect(load({ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", H2G_STAGING: "synthetic" })).rejects.toThrow(/not approved/);
  });
  it("production with any legacy-mode variable set: refused, whatever its value", async () => {
    const extras: Array<Record<string, string>> = [
      { H2G_SYNC_MODE: "legacy_upstream", H2G_LEGACY_UPSTREAM_ACK: "uploads-and-deletes-allowed" },
      { H2G_SYNC_MODE: "strict_inplace" },
      { H2G_LEGACY_UPSTREAM_ACK: "no" },
    ];
    for (const extra of extras) {
      await expect(load({ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", ...extra }), JSON.stringify(extra)).rejects.toThrow(/not approved/);
    }
  });
  it("the cutover value never lets a non-staging preview build", async () => {
    await expect(load({ VERCEL_ENV: "preview", H2G_PRODUCTION_CUTOVER: "approved-by-owner" })).rejects.toThrow(/not approved/);
  });
  it("a preview without the staging flag: refused", async () => {
    await expect(load({ VERCEL_ENV: "preview" })).rejects.toThrow(/not approved/);
  });
  it("a synthetic-staging preview: allowed", async () => {
    await expect(load({ VERCEL_ENV: "preview", H2G_STAGING: "synthetic" })).resolves.toBeTruthy();
  });
  it("off Vercel (Docker, local): unchanged", async () => {
    await expect(load({})).resolves.toBeTruthy();
  });
});

describe("vercel.json files", () => {
  it("the build command runs the owner's GO gate before Next.js, and the stamp is committed empty", () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, "package.json"), "utf8"));
    expect(pkg.scripts.build).toBe("node scripts/go-deploy.mjs build && next build");
    expect(JSON.parse(readFileSync(join(__dirname, "lib", "go-deploy-stamp.json"), "utf8"))).toEqual({ commit: null });
  });
  const web = JSON.parse(readFileSync(join(__dirname, "vercel.json"), "utf8"));
  const root = JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8"));
  it("no automatic Git deployments in both roots; no cron at the root, exactly one daily strict cron for the web project", () => {
    for (const c of [web, root]) expect(c.git.deploymentEnabled).toBe(false);
    expect(root.crons).toEqual([]);
    expect(web.crons).toEqual([{ path: "/api/cron/sync", schedule: "17 4 * * *" }]);
  });
  it("the web project builds only through the staging gate; the repository root never builds", () => {
    expect(web.ignoreCommand).toBe("node scripts/vercel-ignore.mjs");
    expect(root.ignoreCommand).toBe("exit 0");
    expect(web.installCommand).toMatch(/^cd \.\.\/typescript && npm ci .*npm run build && cd \.\.\/web && npm ci/);
  });
});

describe("runtime quarantine (re-audit #2: the build gate alone can be bypassed by a prebuilt deploy)", () => {
  it("quarantineViolation decides exactly as documented", async () => {
    const { quarantineViolation } = await import("./lib/deploy-quarantine");
    expect(quarantineViolation({})).toBeNull();
    expect(quarantineViolation({ VERCEL_ENV: "production" })).toMatch(/cutover/);
    expect(quarantineViolation({ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "yes" })).toMatch(/cutover/);
    const sha = "c".repeat(40);
    const live = { VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", VERCEL_GIT_COMMIT_SHA: sha };
    expect(quarantineViolation(live, sha)).toBeNull();
    // Only a build that found the owner's GO for this very commit serves.
    expect(quarantineViolation(live)).toMatch(/GO Deploy/); // the committed stamp is empty
    expect(quarantineViolation(live, null)).toMatch(/GO Deploy/);
    expect(quarantineViolation(live, "d".repeat(40))).toMatch(/GO Deploy/);
    expect(quarantineViolation({ ...live, VERCEL_GIT_COMMIT_SHA: "" }, "")).toMatch(/GO Deploy/);
    // Production is strict only: a legacy-mode variable at any value stops it, the full legacy pair too.
    for (const extra of [{ H2G_SYNC_MODE: "legacy_upstream", H2G_LEGACY_UPSTREAM_ACK: "uploads-and-deletes-allowed" }, { H2G_SYNC_MODE: "x" }, { H2G_LEGACY_UPSTREAM_ACK: "x" }]) {
      expect(quarantineViolation({ VERCEL_ENV: "production", H2G_PRODUCTION_CUTOVER: "approved-by-owner", ...extra }), JSON.stringify(extra)).toMatch(/strict in-place only/);
    }
    expect(quarantineViolation({ ...live, H2G_SYNC_MODE: " " }, sha)).toBeNull();
    expect(quarantineViolation({ VERCEL_ENV: "production", H2G_STAGING: "synthetic", H2G_PRODUCTION_CUTOVER: "approved-by-owner" })).toMatch(/never run as a Vercel production/);
    expect(quarantineViolation({ VERCEL_ENV: "preview" })).toMatch(/synthetic staging/);
    expect(quarantineViolation({ VERCEL_ENV: "preview", H2G_STAGING: "synthetic" })).toBeNull();
    const { STAGING_FORBIDDEN_ENV } = await import("./lib/deploy-quarantine");
    for (const k of STAGING_FORBIDDEN_ENV) {
      expect(quarantineViolation({ H2G_STAGING: "synthetic", [k]: "x" }), k).toMatch(new RegExp(k));
    }
  });

  it("every credential the dashboard reads is refused in staging (gate E audit: INTERVALS_API_KEY was missing)", async () => {
    const { STAGING_FORBIDDEN_ENV, STAGING_OWN_SECRETS } = await import("./lib/deploy-quarantine");
    for (const k of ["HEVY_API_KEY", "GITHUB_PAT", "GARMIN_EMAIL", "GARMIN_PASSWORD", "GARMIN_LOGIN_WORKER_URL", "H2G_CREDENTIALS_KEY", "INTERVALS_API_KEY", "INTERVALS_ATHLETE_ID"]) {
      expect(STAGING_FORBIDDEN_ENV as readonly string[], k).toContain(k);
    }
    // Drift guard: any credential-like variable read anywhere in the dashboard's source.
    const credentialLike = /(KEY|TOKEN|SECRET|PASSWORD|(^|_)PAT$|EMAIL|ATHLETE_ID|WORKER_URL|COLLECTOR)/;
    const reads = new Set<string>();
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|mjs)$/.test(e.name) && !/\.test\.(ts|tsx)$/.test(e.name)) {
          for (const m of readFileSync(p, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) reads.add(m[1]);
        }
      }
    };
    for (const d of ["app", "lib", "components"]) walk(join(__dirname, d));
    for (const f of ["proxy.ts", "instrumentation.ts", "next.config.ts"]) {
      for (const m of readFileSync(join(__dirname, f), "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) reads.add(m[1]);
    }
    expect(reads.has("INTERVALS_API_KEY")).toBe(true); // the scan itself works
    const allowed = new Set<string>([...STAGING_FORBIDDEN_ENV, ...STAGING_OWN_SECRETS]);
    const unguarded = [...reads].filter((k) => credentialLike.test(k) && !allowed.has(k));
    expect(unguarded).toEqual([]);
  });

  it("the server does not start (instrumentation) in a quarantined environment", async () => {
    for (const [k, v] of Object.entries({ NEXT_RUNTIME: "nodejs", VERCEL_ENV: "production", H2G_STAGING: "", H2G_PRODUCTION_CUTOVER: "" })) vi.stubEnv(k, v);
    vi.resetModules();
    const { register } = await import("./instrumentation");
    await expect(register()).rejects.toThrow(/quarantine/);
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("H2G_STAGING", "synthetic");
    vi.stubEnv("HEVY_API_KEY", "looks-real");
    vi.resetModules();
    const again = await import("./instrumentation");
    await expect(again.register()).rejects.toThrow(/HEVY_API_KEY/);
  });
});

describe("on Vercel without a clear VERCEL_ENV (audit H-12)", () => {
  const unclear: Array<Record<string, string>> = [
    { VERCEL: "1" },
    { VERCEL_GIT_COMMIT_SHA: "a".repeat(40) },
    { VERCEL: "1", VERCEL_ENV: "Production" },
    { VERCEL: "1", VERCEL_ENV: "staging" },
    { VERCEL_ENV: "development" },
  ];

  it.each(unclear)("does not serve: %j", async (env) => {
    const { quarantineViolation } = await import("./lib/deploy-quarantine");
    expect(quarantineViolation({ ...env, H2G_PRODUCTION_CUTOVER: "approved-by-owner" })).toMatch(/VERCEL_ENV/);
  });

  it.each(unclear)("does not build: %j", async (env) => {
    vi.resetModules();
    for (const [k, v] of Object.entries({ VERCEL: "", VERCEL_ENV: "", H2G_STAGING: "", H2G_PRODUCTION_CUTOVER: "approved-by-owner", ...env })) vi.stubEnv(k, v);
    await expect(import("./next.config")).rejects.toThrow(/not approved/);
    vi.unstubAllEnvs();
  });

  it("serves outside Vercel as before", async () => {
    const { quarantineViolation } = await import("./lib/deploy-quarantine");
    expect(quarantineViolation({})).toBeNull();
    expect(quarantineViolation({ VERCEL: "" })).toBeNull();
  });
});

describe("what counts as running on Vercel", () => {
  it("is what Vercel sets, not any variable with that prefix (a self-hosted server may hold a token)", async () => {
    const { quarantineViolation } = await import("./lib/deploy-quarantine");
    expect(quarantineViolation({ VERCEL_TOKEN: "x" }, null)).toBeNull();
    expect(quarantineViolation({ VERCEL_PROJECT_ID: "x", VERCEL_ORG_ID: "y" }, null)).toBeNull();
    for (const marker of ["VERCEL", "VERCEL_URL", "VERCEL_REGION", "VERCEL_DEPLOYMENT_ID", "VERCEL_GIT_COMMIT_SHA"]) {
      expect(quarantineViolation({ [marker]: "1" }, null), marker).toMatch(/neither production nor preview/);
    }
  });
});
