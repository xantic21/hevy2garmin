"use client";

import { Identifier } from "@/components/identifiers";
import { FoldArrow } from "@/components/fold-arrow";
import { withIdentifiers } from "@/components/identifiers";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { useLanguage } from "@/components/language-provider";
import { settings } from "@/lib/i18n/settings";
import { convertWeightEntry, weightFromKg, weightToKg, type WeightUnit } from "@/lib/weight-units";
import { serverMessage } from "@/lib/i18n/server-messages";

interface Props {
  /** Strict in-place mode: the strategy is fixed and GitHub Actions sync is off. */
  strict?: boolean;
  /** Strict mode: what the server observes about automatic sync, as one sentence. */
  automaticSentence?: string;
  /** A GitHub token is saved (platform_credentials 'github'); the value itself is never sent to the browser. */
  githubTokenSet?: boolean;
  /** A self-hosted server's own sync schedule (lib/server-schedule.ts). When set, the
      GitHub token and the auto-sync controls, which only drive GitHub Actions, are hidden. */
  serverSchedule?: string | null;
  autoSyncEnabled: boolean;
  autoSyncInterval: number;
  hrFusionEnabled: boolean;
  mergeWatchStrategy: string;
  weightKg: number | null;
  weightUnit?: WeightUnit;
  // Profile
  birthYear: number | null;
  sex: string | null;
  vo2max: number | null;
  timezone: string | null;
  // Enhance-watch + description
  mergeMode: boolean;
  descriptionEnabled: boolean;
  mergeOverlapPct: number | null;
  mergeMaxDriftMin: number | null;
  mergeActivityTypes: string[];
  // FIT timing
  workingSetSeconds: number | null;
  warmupSetSeconds: number | null;
  restBetweenSetsSeconds: number | null;
  restBetweenExercisesSeconds: number | null;
  /** Workouts that finished before this are never sync candidates (#647). */
  syncStartDate: string | null;
}

const INTERVALS = [30, 60, 120, 240, 360, 720, 1440];
const STRATEGIES = [
  { value: "replace", label: "strategyReplace" },
  { value: "merge", label: "strategyMerge" },
  { value: "describe", label: "strategyDescribe" },
] as const;

const cardCls = "rounded-xl border border-border bg-surface-elevated p-4";
const labelCls = "mb-1 block text-xs text-text-muted";
const controlCls =
  "w-full rounded-lg border border-border-input bg-surface px-3 py-2 text-sm text-text focus:border-teal focus:outline-none";

function Toggle({ label, checked, onChange, hint, disabled = false }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <div className={cardCls}>
      <label className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-text">{label}</span>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-teal" />
      </label>
      {hint && <p className="mt-0.5 text-xs text-text-muted">{hint}</p>}
    </div>
  );
}

/**
 * Editable configuration form for the settings page. Posts the changed config
 * keys to /api/settings (which upserts them into app_cache, matching the Python
 * config schema in settings_save) and refreshes the server-rendered view.
 * Covers every field the Python POST /settings edits except credentials, which
 * are managed on /setup (connect-hevy / connect-garmin).
 */
export function SettingsForm(p: Props) {
  const router = useRouter();
  const language = useLanguage();
  const t = settings[language];
  const [autoSync, setAutoSync] = useState(p.autoSyncEnabled);
  const [githubPat, setGithubPat] = useState("");
  const [pulling, setPulling] = useState(false);
  const [pullMsg, setPullMsg] = useState<string | null>(null);
  async function pullFromGarmin() {
    setPulling(true); setPullMsg(null);
    try {
      const res = await fetch(withBasePath("/api/pull-garmin-profile"), { method: "POST" });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; profile?: { weight_kg?: number | null; birth_year?: number | null; sex?: string | null; vo2max?: number | null } };
      if (!res.ok || !j.ok || !j.profile) { setPullMsg(j.error ? serverMessage(j.error, language) : t.requestFailed(res.status)); return; }
      if (j.profile.weight_kg != null) setWeightEntry({ value: String(j.profile.weight_kg), unit: "kg" });
      if (j.profile.birth_year != null) setBirthYear(String(j.profile.birth_year));
      if (j.profile.sex) setSex(j.profile.sex);
      if (j.profile.vo2max != null) setVo2max(String(j.profile.vo2max));
      setPullMsg(t.pulled);
    } catch (err) { setPullMsg(serverMessage(err instanceof Error ? err.message : String(err), language)); }
    finally { setPulling(false); }
  }
  const [interval, setIntervalMin] = useState(p.autoSyncInterval);
  const [hrFusion, setHrFusion] = useState(p.hrFusionEnabled);
  const [strategy, setStrategy] = useState(p.mergeWatchStrategy);
  const [unit, setUnit] = useState<WeightUnit>(p.weightUnit ?? "kg");
  const [weightEntry, setWeightEntry] = useState<{ value: string; unit: WeightUnit }>({ value: p.weightKg != null ? String(p.weightKg) : "", unit: "kg" });
  const weight = convertWeightEntry(weightEntry, unit);
  const [birthYear, setBirthYear] = useState(p.birthYear != null ? String(p.birthYear) : "");
  const [sex, setSex] = useState(p.sex ?? "male");
  const [vo2max, setVo2max] = useState(p.vo2max != null ? String(p.vo2max) : "");
  const [timezone, setTimezone] = useState(p.timezone ?? "");
  const [syncStartDate, setSyncStartDate] = useState(p.syncStartDate ?? "");
  const [mergeMode, setMergeMode] = useState(p.mergeMode);
  const [descEnabled, setDescEnabled] = useState(p.descriptionEnabled);
  const [overlap, setOverlap] = useState(p.mergeOverlapPct != null ? String(p.mergeOverlapPct) : "70");
  const [drift, setDrift] = useState(p.mergeMaxDriftMin != null ? String(p.mergeMaxDriftMin) : "20");
  const [extraTypes, setExtraTypes] = useState(
    p.mergeActivityTypes.filter((type) => type && type !== "strength_training").join(", "),
  );
  const [workingSet, setWorkingSet] = useState(p.workingSetSeconds != null ? String(p.workingSetSeconds) : "40");
  const [warmupSet, setWarmupSet] = useState(p.warmupSetSeconds != null ? String(p.warmupSetSeconds) : "25");
  const [restSets, setRestSets] = useState(p.restBetweenSetsSeconds != null ? String(p.restBetweenSetsSeconds) : "75");
  const [restEx, setRestEx] = useState(p.restBetweenExercisesSeconds != null ? String(p.restBetweenExercisesSeconds) : "120");
  const [showCalc, setShowCalc] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function numOrUndef(s: string): number | undefined {
    const t = s.trim();
    if (!t) return undefined;
    const n = Number(t);
    return Number.isFinite(n) ? n : undefined;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const profile: Record<string, unknown> = {};
      const w = numOrUndef(weightEntry.value); if (w !== undefined) profile.weight_kg = weightToKg(w, weightEntry.unit);
      const by = numOrUndef(birthYear); if (by !== undefined) profile.birth_year = by;
      profile.sex = sex;
      const vo = numOrUndef(vo2max); if (vo !== undefined) profile.vo2max = vo;
      if (timezone.trim()) profile.timezone = timezone.trim();

      const extras = extraTypes.split(",").map((type) => type.trim()).filter(Boolean);
      const body = {
        display_units: { weight: unit },
        auto_sync: { enabled: autoSync, interval_minutes: interval },
        hr_fusion: { enabled: hrFusion },
        merge_settings: {
          merge_watch_strategy: strategy,
          merge_mode: mergeMode,
          description_enabled: descEnabled,
          merge_overlap_pct: numOrUndef(overlap) ?? 70,
          merge_max_drift_min: numOrUndef(drift) ?? 20,
          merge_activity_types: ["strength_training", ...extras],
        },
        user_profile: profile,
        // Sent even when blank: clearing it is how the older workouts come back
        // as candidates, so an empty string has to reach the server.
        sync_window: { start_date: syncStartDate.trim() },
        timing: {
          working_set_seconds: numOrUndef(workingSet) ?? 40,
          warmup_set_seconds: numOrUndef(warmupSet) ?? 25,
          rest_between_sets_seconds: numOrUndef(restSets) ?? 75,
          rest_between_exercises_seconds: numOrUndef(restEx) ?? 120,
        },
      };
      if (githubPat.trim()) (body as Record<string, unknown>).github_pat = githubPat.trim();
      const res = await fetch(withBasePath("/api/settings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ? serverMessage(data.error, language) : t.requestFailed(res.status));
        return;
      }
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(serverMessage(err instanceof Error ? err.message : String(err), language));
    } finally {
      setBusy(false);
    }
  }

  // Audit H-26: a locked field looks locked, like the matching rules.
  const lockedCls = p.strict ? `${cardCls} opacity-60` : cardCls;

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className={cardCls}>
        <h3 className="text-sm font-semibold text-text">{t.weightUnits}</h3>
        <label className={`${labelCls} mt-3`} htmlFor="sf-weight-unit">{t.preferredUnit}</label>
        <select id="sf-weight-unit" value={unit} onChange={(e) => setUnit(e.target.value as WeightUnit)} className={controlCls}>
          <option value="kg">{t.kilograms}</option>
          <option value="lb">{t.pounds}</option>
        </select>
        <p className="mt-2 text-xs text-text-muted">{p.strict ? t.unitStrictHint : t.unitHint}</p>
      </div>
      {!p.serverSchedule && !p.strict && <div className={cardCls}>
        <label className={labelCls} htmlFor="github_pat">{t.githubToken}</label>
        <input id="github_pat" aria-describedby="github_pat-hint" type="password" autoComplete="off" value={githubPat} onChange={(e) => setGithubPat(e.target.value)}
          className={controlCls} />
        <p id="github_pat-hint" className="mt-0.5 text-xs text-text-muted">{p.githubTokenSet ? t.tokenSaved : t.tokenNeeded}{t.tokenStored}</p>
      </div>}
      {/* Sync */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {p.strict ? (
          <div className={cardCls}>
            <span className="text-sm font-semibold text-text">{t.autoSync}</span>
            <p className="mt-0.5 text-xs text-text-muted">
              {withIdentifiers(p.automaticSentence ?? "")}
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {t.strictAutoBefore}
              {withIdentifiers("H2G_STRICT_AUTOMATIC")}
              {t.strictAutoAfter}
            </p>
          </div>
        ) : p.serverSchedule ? (
          <div className={cardCls}>
            <span className="text-sm font-semibold text-text">{t.autoSync}</span>
            <p className="mt-0.5 text-xs text-text-muted">
              {t.serverSchedule(p.serverSchedule)}
            </p>
          </div>
        ) : (
        <div className={cardCls}>
          <label className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-text">{t.autoSync}</span>
            <input type="checkbox" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} className="h-4 w-4 accent-teal" />
          </label>
          <p className="mb-2 mt-0.5 text-xs text-text-muted">{t.autoSyncHint}</p>
          <label className={labelCls} htmlFor="sf-interval">{t.interval}</label>
          <select id="sf-interval" value={interval} onChange={(e) => setIntervalMin(Number.parseInt(e.target.value, 10))} disabled={!autoSync} className={`${controlCls} disabled:opacity-50`}>
            {INTERVALS.map((m) => (<option key={m} value={m}>{t.intervalValue(m)}</option>))}
          </select>
        </div>
        )}
        <Toggle label={t.hrFusion} checked={hrFusion} onChange={setHrFusion} disabled={p.strict} hint={p.strict ? t.hrFusionStrictHint : t.hrFusionHint} />
      </div>

      {/* Profile */}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-text">{t.profile}</h3>
        {/* Why the fields below are locked, said before them. */}
        {p.strict && <p className="mb-3 text-xs text-text-muted">{t.strictCalories}</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(11rem,100%),1fr))] gap-4">
          {/* Audit H-26: what strict mode does not use cannot be edited there. */}
          <fieldset disabled={p.strict} className="contents">
          <div className={lockedCls}>
            <label className={labelCls} htmlFor="sf-weight">{t.bodyWeight(unit === "lb" ? "lbs" : "kg")}</label>
            <input id="sf-weight" type="number" min={weightFromKg(1, unit)} max={weightFromKg(499, unit)} step="any" value={weight} onChange={(e) => setWeightEntry({ value: e.target.value, unit })} placeholder={unit === "lb" ? "180" : "80"} className={controlCls} />
          </div>
          <div className={lockedCls}>
            <label className={labelCls} htmlFor="sf-birthyear">{t.birthYear}</label>
            <input id="sf-birthyear" type="number" min={1900} max={2025} step={1} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} placeholder="1990" className={controlCls} />
          </div>
          <div className={lockedCls}>
            <label className={labelCls} htmlFor="sf-sex">{t.sex}</label>
            <select id="sf-sex" value={sex} onChange={(e) => setSex(e.target.value)} className={controlCls}>
              <option value="male">{t.male}</option>
              <option value="female">{t.female}</option>
            </select>
          </div>
          <div className={lockedCls}>
            <label className={labelCls} htmlFor="sf-vo2max">VO₂max</label>
            <input id="sf-vo2max" type="number" min={1} max={99} step={0.1} value={vo2max} onChange={(e) => setVo2max(e.target.value)} placeholder="45" className={controlCls} />
          </div>
          </fieldset>
          {!p.strict && <div className="col-span-full flex flex-wrap items-center gap-3">
            <button type="button" onClick={pullFromGarmin} disabled={pulling} className="oui-button oui-button-tonal">{pulling ? t.pulling : t.pull}</button>
            {pullMsg && <span className="text-xs text-text-muted">{pullMsg}</span>}
          </div>}
        </div>
        <div className={`${cardCls} mt-4`}>
          <label className={labelCls} htmlFor="sf-timezone">{t.timezone}</label>
          <input id="sf-timezone" aria-describedby="sf-timezone-hint" type="text" value={timezone} onChange={(e) => setTimezone(e.target.value)} className={controlCls} list="sf-tz-list" />
          <datalist id="sf-tz-list">
            {["UTC", "Europe/Athens", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"].map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <p id="sf-timezone-hint" className="mt-1.5 text-xs text-text-muted">{p.strict ? t.timezoneStrictHint : t.timezoneHint}</p>
        </div>
        <div className={`${cardCls} mt-4`}>
          <label className={labelCls} htmlFor="sf-start-date">{t.syncFrom}</label>
          <input id="sf-start-date" type="date" value={syncStartDate} onChange={(e) => setSyncStartDate(e.target.value)} className={controlCls} />
          <p className="mt-1.5 text-xs text-text-muted">
            {t.syncFromHint}
          </p>
        </div>
        {!p.strict && (
          <button type="button" onClick={() => setShowCalc((v) => !v)} className="oui-button oui-button-text mt-3">
            {showCalc ? t.hide : t.howCalories}
          </button>
        )}
        {showCalc && (
          <div className="mt-2 rounded-lg border border-border bg-surface p-3 text-xs text-text-secondary">
            <p>{t.caloriesIntro}</p>
            <p className="my-1 text-xs break-words text-text">
              {t.caloriesMale}
            </p>
            <p className="text-xs break-words text-text">
              {t.caloriesFemale}
            </p>
            <p className="mt-1">{t.caloriesInputs}</p>
          </div>
        )}
      </div>

      {/* Enhance watch / description */}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-text">{t.watchActivities}</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {p.strict ? (
            <div className={cardCls}>
              <span className="text-sm font-semibold text-text">{t.strictMerge}</span>
              <p className="mt-0.5 text-xs text-text-muted">
                {t.strictMergeHint}
              </p>
            </div>
          ) : (
            <Toggle label={t.enhance} checked={mergeMode} onChange={setMergeMode} hint={t.enhanceHint} />
          )}
          <Toggle label={t.description} checked={descEnabled} onChange={setDescEnabled} hint={p.strict ? t.descriptionStrictHint : t.descriptionHint} />
        </div>
        {!p.strict && <div className={`${cardCls} mt-4`}>
          <label className={labelCls} htmlFor="sf-strategy">{t.strategy}</label>
          <select id="sf-strategy" value={strategy} onChange={(e) => setStrategy(e.target.value)} className={controlCls}>
            {STRATEGIES.map((s) => (<option key={s.value} value={s.value}>{t[s.label]}</option>))}
          </select>
          <p className="mt-1.5 text-xs text-text-muted">{t.strategyHint}</p>
        </div>}
      </div>

      {/* Advanced */}
      <div>
        <button type="button" aria-expanded={showAdvanced} onClick={() => setShowAdvanced((v) => !v)} className="oui-button oui-button-text gap-1">
          <FoldArrow className={showAdvanced ? "rotate-90" : ""} />
          {t.advanced}
        </button>
        {showAdvanced && (
          <div className="mt-3 space-y-4">
            <div>
              <p className="mb-2 text-xs font-medium text-text-muted">{t.matching}</p>
              {p.strict && <p className="mb-2 text-xs text-text-muted">{t.strictMatching}</p>}
              <fieldset disabled={p.strict} className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] gap-4 border-0 p-0 disabled:opacity-60">
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-overlap">{t.minOverlap}</label>
                  <input id="sf-overlap" type="number" min={50} max={95} step={1} value={overlap} onChange={(e) => setOverlap(e.target.value)} className={controlCls} />
                </div>
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-drift">{t.maxDrift}</label>
                  <input id="sf-drift" type="number" min={5} max={60} step={1} value={drift} onChange={(e) => setDrift(e.target.value)} className={controlCls} />
                </div>
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-extratypes">{t.extraTypes}</label>
                  <input id="sf-extratypes" aria-describedby="sf-extratypes-hint" type="text" value={extraTypes} onChange={(e) => setExtraTypes(e.target.value)} className={controlCls} />
                  <p id="sf-extratypes-hint" className="mt-1 text-xs text-text-muted">{t.extraTypesBefore}<Identifier value="indoor_cardio" />{t.extraTypesAfter}</p>
                </div>
              </fieldset>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium text-text-muted">{p.strict ? t.strictTiming : t.fitTiming}</p>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-4">
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-working">{t.workingSet}</label>
                  <input id="sf-working" type="number" min={1} max={3600} step={1} value={workingSet} onChange={(e) => setWorkingSet(e.target.value)} className={controlCls} />
                </div>
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-warmup">{t.warmupSet}</label>
                  <input id="sf-warmup" type="number" min={1} max={3600} step={1} value={warmupSet} onChange={(e) => setWarmupSet(e.target.value)} className={controlCls} />
                </div>
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-restsets">{t.restSets}</label>
                  <input id="sf-restsets" type="number" min={0} max={3600} step={1} value={restSets} onChange={(e) => setRestSets(e.target.value)} className={controlCls} />
                </div>
                <div className={cardCls}>
                  <label className={labelCls} htmlFor="sf-restex">{t.restExercises}</label>
                  <input id="sf-restex" type="number" min={0} max={3600} step={1} value={restEx} onChange={(e) => setRestEx(e.target.value)} className={controlCls} />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="oui-button oui-button-primary">
          {busy ? t.saving : t.save}
        </button>
        <span role="status" className="text-xs text-success">{saved ? t.saved : ""}</span>
        {error && <span className="text-xs text-danger" role="alert">{error}</span>}
      </div>
    </form>
  );
}
