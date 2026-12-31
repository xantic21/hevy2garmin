#!/usr/bin/env node
/**
 * Gate E rehearsal over HTTP, against a running SYNTHETIC STAGING deployment:
 * a local production build in CI, or the Vercel staging preview. It includes
 * the go-live (commissioning) path the owner follows in production, on
 * synthetic data: "Sync all" and cron locked before a first verified manual
 * sync, the first manual sync, its evidence, the restore of the original and
 * its evidence, the start-date requirement, and cron still locked without the
 * owner's flag.
 *
 *   H2G_REHEARSAL_URL=https://<staging-preview> H2G_REHEARSAL_PASSWORD=<staging password> \
 *   H2G_REHEARSAL_CRON_SECRET=<staging CRON_SECRET> node scripts/staging-rehearsal.mjs
 *
 * Optional: H2G_REHEARSAL_BYPASS (Vercel deployment-protection bypass token,
 * sent as x-vercel-protection-bypass), H2G_REHEARSAL_REPORT (write the JSON
 * report to this path), H2G_REHEARSAL_SKIP_WAIT=1 (skip the 60 s outage wait).
 *
 * Safety: the script first asks the target whether it is a synthetic staging
 * deployment (GET /api/staging/status, which exists only there) and stops
 * before any write if it is not. It never sends a real credential: the only
 * secrets it uses are the staging deployment's own dashboard password and
 * cron bearer.
 */
const base = (process.env.H2G_REHEARSAL_URL ?? "").replace(/\/+$/, "");
const password = process.env.H2G_REHEARSAL_PASSWORD ?? "";
const cronSecret = process.env.H2G_REHEARSAL_CRON_SECRET ?? "";
if (!base || !password || !cronSecret) {
  console.error("usage: H2G_REHEARSAL_URL=… H2G_REHEARSAL_PASSWORD=… H2G_REHEARSAL_CRON_SECRET=… node scripts/staging-rehearsal.mjs");
  process.exit(2);
}

const results = [];
let cookie = "";
const headers = (extra = {}) => ({
  ...(cookie ? { cookie } : {}),
  ...(process.env.H2G_REHEARSAL_BYPASS ? { "x-vercel-protection-bypass": process.env.H2G_REHEARSAL_BYPASS } : {}),
  ...extra,
});

async function call(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: headers(body === undefined ? {} : { "content-type": "application/json" }),
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie && /h2g_session=/.test(setCookie)) cookie = setCookie.split(";")[0];
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 200);
  }
  return { status: res.status, data };
}

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  → ${JSON.stringify(detail).slice(0, 400)}`}`);
  return Boolean(ok);
}

const strictOf = (r) => r.data?.strict ?? {};
const preview = async (hevyId) => strictOf(await call("POST", `/api/sync/${hevyId}`, {}));
// As the dashboard does it: a live sync confirms the plan its preview showed (no plan, no hash).
async function sync(hevyId, live) {
  const p = await preview(hevyId);
  if (!live) return p;
  return strictOf(await call("POST", `/api/sync/${hevyId}`, { live: true, ...(p.plan?.planSha256 ? { planSha256: p.plan.planSha256 } : {}) }));
}
const MANUAL_PLAN = "a live manual sync needs the plan from its preview: preview the workout, then confirm it";

// The go-live path (the reasons are the dashboard's own, lib/strict-sync.ts and the engine).
const FIRST_SYNC = "automatic and batch syncs start only after a first verified manual sync";
const START_DATE = "set a sync start date in Settings first: automatic and batch syncs never sweep the whole history";
const BATCH_FLAG = "batch sync stays off until the owner enables automatic sync (H2G_STRICT_AUTOMATIC)";
const syncAll = () => call("POST", "/api/sync", { live: true });
const syncAllReason = (r) => r.data?.runs?.[0]?.strict?.reason ?? null;
const startDate = (d) => call("POST", "/api/settings", { sync_window: { start_date: d } });
const evidence = async (journalId) => (await call("POST", "/api/strict/evidence", { journalId })).data ?? {};
async function cron(path = "/api/cron/sync", method = "GET") {
  const res = await fetch(`${base}${path}`, { method, headers: headers({ authorization: `Bearer ${cronSecret}` }), redirect: "manual" });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 200);
  }
  return { status: res.status, data };
}

async function main() {
  // 0. Is this a synthetic staging deployment? (unauthenticated: the proxy answers 401 everywhere but login)
  // The header as a browser gets it, after the framework has merged everything (audit H-23).
  const page = await fetch(`${base}/login`, { headers: headers(), redirect: "manual" });
  const csp = page.headers.get("content-security-policy") ?? "";
  check("sign-in page forbids foreign frames, in one policy header", page.status === 200 && /^frame-ancestors 'self'(;|$)/.test(csp) && !csp.includes("default-src 'none',") && csp.split("frame-ancestors").length === 2, { status: page.status, csp });
  const login = await call("POST", "/api/login", { password });
  if (!check("sign in to the staging dashboard", login.status === 200 && cookie, { status: login.status })) return;
  const staging = await call("GET", "/api/staging/status");
  if (!check("target is a synthetic staging deployment", staging.status === 200 && staging.data?.staging?.marker?.synthetic === true, staging)) {
    console.error("STOP: not a synthetic staging deployment. Nothing was written.");
    return;
  }

  // 1. Credentials can never reach it.
  for (const p of ["/api/garmin-login", "/api/garmin-login-mfa", "/api/garmin-ticket", "/api/garmin-ticket-exchange", "/api/connect-hevy", "/api/setup-actions", "/api/strict/credentials"]) {
    const r = await call("POST", p, { placeholder: "not-a-credential" });
    // 423 from the staging lock, or from the strict lock that some of these routes meet first.
    check(`credential route POST ${p} → 423`, r.status === 423 && (r.data?.staging === true || r.data?.strict === true), r);
  }
  // validate-hevy takes the key in a GET query: refused before the route runs.
  const v = await call("GET", "/api/validate-hevy?key=not-a-credential");
  check("credential route GET /api/validate-hevy → 423", v.status === 423 && v.data?.staging === true, v);
  for (const p of ["/api/unsync/syn-legs", "/api/unsync-all", "/api/routines/sync"]) {
    const r = await call("POST", p, { confirm: "UNSYNC ALL" });
    check(`destructive route ${p} → 423`, r.status === 423, r);
  }

  // 2. Fresh synthetic data.
  const seed = await call("POST", "/api/staging/seed", { confirm: "SEED" });
  check("seed synthetic scenarios", seed.status === 200 && seed.data?.seeded === true, seed);
  const st = (await call("GET", "/api/strict/status")).data?.status ?? {};
  check("firewall installed (network-free self-test)", st.firewall?.installed === true, st.firewall);
  check("ledger schema ready", st.schema?.ready === true, st.schema);
  check("automatic sync off", st.automaticEnabled === false, st.automaticEnabled);
  const dash = await fetch(`${base}/dashboard`, { headers: headers({ "accept-language": "en" }), redirect: "manual" });
  const dashHtml = await dash.text();
  check("simulated accounts read as connected", dash.status === 200 && dashHtml.includes("Batch sync") && !dashHtml.includes("Connect Hevy and Garmin first"), { status: dash.status });
  check("no stored credential", st.credentials?.rows === 0, st.credentials);
  check("go-live: no verified merge yet", st.firstSyncVerified === false, st.firstSyncVerified);

  // Go-live 1: before a first verified manual sync, "Sync all" and cron stay locked.
  const all0 = await syncAll();
  check("go-live 1: live \"Sync all\" before a verified manual sync → refused, nothing written", all0.status === 200 && syncAllReason(all0) === FIRST_SYNC && all0.data?.totalSynced === 0, all0);
  const cron0 = await cron();
  check("go-live 1: cron with the correct bearer → 423 locked (owner's flag)", cron0.status === 423 && cron0.data?.mode === "strict_locked" && /owner activates/.test(cron0.data?.reason ?? ""), cron0);
  const hook0 = await cron("/api/cron/webhook", "POST");
  check("go-live 1: webhook with the correct bearer → 423 locked (owner's flag)", hook0.status === 423 && hook0.data?.mode === "strict_locked" && /owner activates/.test(hook0.data?.reason ?? ""), hook0);
  const one0 = await call("POST", "/api/sync-one?live=1&batch=1", { live: true, batch: true });
  check("go-live 1: live sync-one?batch=1 before a verified manual sync → refused, nothing written", one0.status === 200 && one0.data?.strict?.reason === FIRST_SYNC && one0.data?.strict?.writes === 0, one0);
  const one1 = await call("POST", "/api/sync-one?live=1", { live: true });
  check("go-live 1: live sync-one without a workout id → refused, nothing written", one1.status === 200 && /names its workout/.test(one1.data?.strict?.reason ?? "") && one1.data?.strict?.writes === 0, one1);

  // 3. Scenarios (go-live 2: the first manual sync is the clean scenario, preview first).
  const prev = await sync("syn-legs", false);
  check("preview plans the merge into 9100001, no write", prev.status === "dry_run" && prev.plan?.activityId === 9100001 && prev.writes === 0, prev);
  const legs = await sync("syn-legs", true);
  check("clean scenario synced", legs.status === "synced", legs);

  // Go-live 3: the verified merge is listed and evidenced.
  const st1 = (await call("GET", "/api/strict/status")).data?.status ?? {};
  const merge = (st1.recentMerges ?? []).find((m) => m.hevyId === "syn-legs");
  check("go-live 3: first verified manual sync recorded", st1.firstSyncVerified === true, st1.firstSyncVerified);
  check("go-live 3: recent merges list syn-legs → 9100001", merge?.activityId === 9100001 && merge?.restoredToOriginal === false, st1.recentMerges);
  const ev1 = await evidence(merge?.journalId);
  check(
    "go-live 3: evidence verdict OK (merged)",
    ev1.bundle?.verdict?.ok === true && ev1.bundle?.verdict?.expected === "merged" && /^[0-9a-f]{64}$/.test(ev1.bundleSha256 ?? ""),
    ev1.bundle?.verdict ?? ev1,
  );

  // Go-live 4: undo it from the dashboard, then the evidence of the original.
  const undo = await call("POST", "/api/strict/restore", { journalId: merge?.journalId, source: "original", confirm: `RESTORE ${merge?.journalId}` });
  check("go-live 4: restore original with the typed confirmation → restored", undo.data?.result?.status === "restored", undo);
  const ev2 = await evidence(merge?.journalId);
  check("go-live 4: evidence verdict OK (original)", ev2.bundle?.verdict?.ok === true && ev2.bundle?.verdict?.expected === "original", ev2.bundle?.verdict ?? ev2);
  // No plan to confirm: the preview classifies them, a live call without a plan is refused.
  const amb = await preview("syn-ambiguous");
  const ambLive = await sync("syn-ambiguous", true);
  check("ambiguous → needs review, nothing written", amb.status === "needs_review" && ambLive.reason === MANUAL_PLAN && ambLive.writes === 0, { amb, ambLive });
  const missing = await preview("syn-missing");
  const missingLive = await sync("syn-missing", true);
  check("missing recording → waits, nothing written", missing.status === "pending" && missingLive.reason === MANUAL_PLAN && missingLive.writes === 0, { missing, missingLive });
  const legacy = await preview("syn-legacy");
  const legacyLive = await sync("syn-legacy", true);
  check("legacy workout → needs review, nothing written", legacy.status === "needs_review" && legacyLive.reason === MANUAL_PLAN && legacyLive.writes === 0, { legacy, legacyLive });
  const reject = await sync("syn-reject", true);
  check("rejected write → not synced", reject.status !== "synced", reject);
  const pull = await sync("syn-pull", true);
  check("lost response → read-back verifies, synced", pull.status === "synced", pull);

  // Go-live 5: with a verified merge in place, "Sync all" still needs a start date.
  await startDate("");
  const all5 = await syncAll();
  check("go-live 5: no sync start date → live \"Sync all\" refused, nothing written", syncAllReason(all5) === START_DATE && all5.data?.totalSynced === 0, all5);
  // With a start date set, "Sync all" still waits for the owner's automatic enable
  // (staging forbids that flag): single manual syncs only, nothing written.
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const set = await startDate(tomorrow);
  const all5b = await syncAll();
  const runs5b = all5b.data?.runs ?? [];
  check(
    "go-live 5: start date set in Settings → \"Sync all\" still refused until the owner enables automatic sync, nothing written",
    set.status === 200 &&
      all5b.status === 200 &&
      syncAllReason(all5b) === BATCH_FLAG &&
      runs5b.every((r) => r.strict?.writes === 0) &&
      all5b.data?.totalSynced === 0,
    { set: set.status, all5b },
  );
  await startDate("");

  // Go-live 6: automatic runs stay locked without the owner's flag.
  const cron6 = await cron();
  check("go-live 6: cron still 423 without H2G_STRICT_AUTOMATIC", cron6.status === 423 && cron6.data?.mode === "strict_locked" && /owner activates/.test(cron6.data?.reason ?? ""), cron6);
  const hinge = await sync("syn-hinge", true);
  check("lost response + outage → uncertain", hinge.status === "uncertain" && hinge.journalIds?.length === 1, hinge);
  const blocked = await sync("syn-core", true);
  check("live writes blocked while uncertain", blocked.status === "blocked", blocked);
  if (process.env.H2G_REHEARSAL_SKIP_WAIT !== "1") {
    console.log("…waiting 62 s for the simulated outage to end");
    await new Promise((r) => setTimeout(r, 62_000));
    const rec = await call("POST", "/api/strict/reconcile", { journalId: hinge.journalIds?.[0] });
    check("reconcile by read-back → verified, no write", rec.data?.result?.status === "verified" && rec.data?.result?.writes === 0, rec);
    const lift = await call("POST", "/api/strict/freeze", { frozen: false, confirm: "UNFREEZE" });
    check("stop lifted after reconcile", lift.data?.frozen === false, lift);
    const core = await sync("syn-core", true);
    check("timed scenario synced with synthesized timing", core.status === "synced" && core.plan?.timingSource === "synthesized", core);
    const push = await sync("syn-push", true);
    check("read-back mismatch → needs review", push.status === "needs_review", push);
    const frozen = (await call("GET", "/api/strict/status")).data?.status?.control?.frozen;
    check("writes frozen after the mismatch", frozen === true, frozen);
    const journalId = push.journalIds?.[0];
    const restore = await call("POST", "/api/strict/restore", { journalId, source: "original", confirm: `RESTORE ${journalId}` });
    check("restore of the original → restored", restore.data?.result?.status === "restored", restore);
  }

  // 4. Read-only audit and the network evidence.
  const audit = await call("GET", "/api/strict/duplicate-audit?days=30");
  check("duplicate audit reports the legacy upload 9100009", audit.status === 200 && JSON.stringify(audit.data).includes("9100009"), audit.status);
  // Evidence over EVERY simulated request of the run (aggregated by the server), not a recent sample.
  const after = (await call("GET", "/api/staging/status")).data?.staging ?? {};
  const hosts = after.hosts ?? [];
  check("requests were logged", after.totalRequests > 0, after.totalRequests);
  check("only the simulated hosts were contacted", hosts.length > 0 && hosts.every((h) => h === "api.hevyapp.com" || h === "connectapi.garmin.com"), hosts);
  check("no request to any other host", after.refusedRequests === 0, after.refusedRequests);
  const writes = after.writes ?? [];
  check(
    "every simulated write is a sets or name/description PUT",
    writes.length > 0 && writes.every((w) => w.method === "PUT" && /^\/activity-service\/activity\/\d+(\/exerciseSets)?$/.test(w.path)),
    writes,
  );
}

main()
  .catch((e) => check("rehearsal ran to the end", false, String(e?.stack ?? e)))
  .finally(async () => {
    const failed = results.filter((r) => !r.ok);
    const report = { target: base, at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results };
    if (process.env.H2G_REHEARSAL_REPORT) (await import("node:fs")).writeFileSync(process.env.H2G_REHEARSAL_REPORT, JSON.stringify(report, null, 2));
    console.log(`\n${report.passed} passed, ${report.failed} failed`);
    process.exit(failed.length || !results.length ? 1 : 0);
  });
