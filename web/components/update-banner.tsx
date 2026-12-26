"use client";

import { useEffect, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import type { UpdateBanner as Banner } from "@/lib/update-check";
import { dashboard } from "@/lib/i18n/dashboard";
import { useLanguage } from "@/components/language-provider";
import { formatDisplayNumber } from "@/lib/language";

/**
 * The dashboard's "update available" banner for a fork (#749).
 *
 * Loads after the page renders, from /api/update-check, so the dashboard
 * never waits on GitHub; any failure there means no banner. Dismissing it
 * hides it until upstream has a newer commit. The dismissed commit is kept in
 * this browser's localStorage: it is a display preference, so it needs no
 * route, no database write and nothing more to protect.
 *
 * **Update now** (Vercel forks with a saved token) posts to /api/update-fork.
 * Once GitHub has taken the update, the banner waits for the new deployment
 * to answer /api/version and reloads the page.
 */
const DISMISSED_KEY = "h2g-update-dismissed";

/** True when the banner was dismissed at this same upstream commit. */
export function isDismissed(banner: Banner, dismissedSha: string | null): boolean {
  return dismissedSha === banner.upstreamSha;
}

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(DISMISSED_KEY);
  } catch {
    return null;
  }
}

function writeDismissed(sha: string) {
  try {
    window.localStorage.setItem(DISMISSED_KEY, sha);
  } catch {
    // Without storage the dismissal lasts until the next page load.
  }
}

/** Where Update now is: not asked, asked, taken by GitHub, already in sync, or why it was not. */
export type UpdatePhase = "idle" | "requesting" | "started" | "up-to-date" | "cannot-merge" | "token" | "failed";

/**
 * Wait until the deployed commit differs from the first one read, reading
 * every `intervalMs` up to `timeoutMs`. A failed read (null) is waited past.
 * True when a new version is serving, false at the timeout.
 */
export async function waitForNewVersion(
  readCommit: () => Promise<string | null>,
  { intervalMs, timeoutMs, sleep }: { intervalMs: number; timeoutMs: number; sleep: (ms: number) => Promise<void> },
): Promise<boolean> {
  let first: string | null = null;
  for (let waited = 0; waited <= timeoutMs; waited += intervalMs) {
    if (waited > 0) await sleep(intervalMs);
    const commit = await readCommit();
    if (!commit) continue;
    if (first === null) first = commit;
    else if (commit !== first) return true;
  }
  return false;
}

async function readDeployedCommit(): Promise<string | null> {
  try {
    const r = await fetch(withBasePath("/api/version"), { cache: "no-store" });
    const d = (await r.json()) as { commit?: unknown };
    return typeof d.commit === "string" ? d.commit : null;
  } catch {
    return null;
  }
}

const link = "font-medium text-teal underline";
const button = "oui-button oui-button-primary";

export function UpdateBannerView({
  banner,
  phase = "idle",
  onUpdate,
  onDismiss,
}: {
  banner: Banner;
  phase?: UpdatePhase;
  onUpdate?: () => void;
  onDismiss: () => void;
}) {
  const language = useLanguage();
  const t = dashboard[language];
  const n = banner.behindBy ?? 0;
  const offerUpdate = banner.canUpdate && (phase === "idle" || phase === "requesting" || phase === "failed");
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-teal/40 bg-teal/10 p-4">
      <p className="min-w-0 flex-1 basis-full text-sm text-text sm:basis-60">
        {/* Already in sync, "Update available" and See what's new would contradict the line below. */}
        {phase === "up-to-date" ? null : banner.kind === "behind" ? (
          <>{t.updateAvailable(n, formatDisplayNumber(n, language))}</>
        ) : (
          <>
            {t.rewrittenIntro}
            <a href={banner.forkUrl} className={link}>{t.rewrittenOpenFork}</a>
            {t.andFollow}
            <a href={banner.docsUrl} className={link}>{t.updateSteps}</a>.
          </>
        )}
        {phase === "started" && (
          <span className="mt-1 block text-text-secondary" role="status">
            {t.updatingReload}
          </span>
        )}
        {phase === "up-to-date" && (
          <span className="block text-text-secondary" role="status">
            {t.upToDate}
          </span>
        )}
        {phase === "cannot-merge" && (
          <span className="mt-1 block text-warm" role="alert">
            {t.cannotMerge}
            <a href={banner.forkUrl} className={link}>{t.cannotMergeOpenFork}</a>
            {t.andFollow}
            <a href={banner.docsUrl} className={link}>{t.updateSteps}</a>.
          </span>
        )}
        {phase === "token" && (
          <span className="mt-1 block text-warm" role="alert">
            {t.tokenBeforeRepo}
            <code>repo</code>
            {t.tokenBeforeWorkflow}
            <code>workflow</code>
            {t.tokenBeforePath}
            <code>.github/workflows/</code>
            {t.tokenBeforeSettings}
            <a href={withBasePath("/settings")} className={link}>{t.settings}</a>.
          </span>
        )}
        {phase === "failed" && (
          <span className="mt-1 block text-warm" role="alert">
            {t.updateFailed}
            <a href={banner.forkUrl} className={link}>{t.yourFork}</a>.
          </span>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {offerUpdate && (
          <button type="button" onClick={onUpdate} disabled={phase === "requesting"} className={button}>
            {phase === "requesting" ? t.updating : t.updateNow}
          </button>
        )}
        {banner.kind === "behind" && banner.compareUrl && phase !== "up-to-date" && (
          <a href={banner.compareUrl} className={`text-xs ${link}`}>
            {t.whatsNew}
          </a>
        )}
        <button type="button" onClick={onDismiss} className="oui-button oui-button-text">
          {t.dismiss}
        </button>
      </div>
    </div>
  );
}

export function UpdateBanner() {
  const [banner, setBanner] = useState<Banner | null>(null);
  const [phase, setPhase] = useState<UpdatePhase>("idle");

  useEffect(() => {
    let cancelled = false;
    fetch(withBasePath("/api/update-check"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { banner?: Banner | null } | null) => {
        const b = d?.banner ?? null;
        if (!cancelled && b && !isDismissed(b, readDismissed())) setBanner(b);
      })
      .catch(() => {
        // No banner. The dashboard is complete without it.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function update() {
    setPhase("requesting");
    try {
      const res = await fetch(withBasePath("/api/update-fork"), { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; upToDate?: boolean; reason?: string };
      if (res.ok && d.ok && d.upToDate) {
        // Nothing was merged, so there is no deployment of ours to wait for.
        setPhase("up-to-date");
        return;
      }
      if (res.ok && d.ok) {
        setPhase("started");
        const arrived = await waitForNewVersion(readDeployedCommit, {
          intervalMs: 15_000,
          timeoutMs: 10 * 60_000,
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        });
        if (arrived) window.location.reload();
        return;
      }
      setPhase(d.reason === "cannot-merge" ? "cannot-merge" : d.reason === "token" ? "token" : "failed");
    } catch {
      setPhase("failed");
    }
  }

  if (!banner) return null;
  return (
    <UpdateBannerView
      banner={banner}
      phase={phase}
      onUpdate={update}
      onDismiss={() => {
        writeDismissed(banner.upstreamSha);
        setBanner(null);
      }}
    />
  );
}
