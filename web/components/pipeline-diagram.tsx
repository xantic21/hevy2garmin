/**
 * The sync pipeline "how it works" diagram on the dashboard — a modern data-flow
 * visualization (flat nodes, connectors with an arrow, the HR-enrichment loop;
 * nothing moves) whose colours all come from the shared soma-style
 * tokens (var(--color-*) / currentColor), so restyling soma-style centrally
 * restyles this too. No hardcoded brand hex, no external fonts.
 *
 * Content is faithful to the real pipeline and MUST stay accurate:
 *   Hevy (fetch) → Map exercises (N built-in mappings) → Generate FIT
 *   (+ HR + calories) → Garmin (upload). HR loop: Garmin's daily heart-rate is
 *   matched to the workout, its calories computed, and fed back into the FIT.
 */
import { withBasePath } from "@/lib/base-path";
import { dashboard } from "@/lib/i18n/dashboard";
import { formatDisplayNumber, type Language } from "@/lib/language";

interface Stage {
  key: string;
  x: number;
  w: number;
  title: string;
  sub: string;
  dynamic?: boolean;
  cls: string; // sets `color` (currentColor) to a soma-style token
  titleVar: string; // fill for the title text
}

const stages = (t: (typeof dashboard)[Language]): Stage[] => [
  { key: "hevy", x: 8, w: 188, title: "Hevy", sub: t.stageFetch, cls: "pl-teal", titleVar: "var(--color-teal-light)" },
  { key: "map", x: 224, w: 188, title: t.stageMap, sub: "", dynamic: true, cls: "pl-warm", titleVar: "var(--color-warm-light)" },
  { key: "fit", x: 440, w: 188, title: t.stageFit, sub: t.stageFitSub, cls: "pl-success", titleVar: "var(--color-success)" },
  { key: "garmin", x: 656, w: 188, title: "Garmin", sub: t.stageUpload, cls: "pl-tealL", titleVar: "var(--color-teal-light)" },
];

export function PipelineDiagram({ mappingCount, language = "en" }: { mappingCount?: number; language?: Language }) {
  const t = dashboard[language];
  const mapSub = t.mappings(formatDisplayNumber(mappingCount ?? 433, language));

  return (
    <section className="mb-8 rounded-xl border border-border bg-surface-elevated p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted" aria-hidden="true">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
        <h3 className="text-sm font-semibold text-text">{t.pipeline}</h3>
        <span className="text-xs text-text-muted">{t.pipelineSubtitle}</span>
      </div>

      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t.pipelineRegion}>
        <svg
          viewBox="0 0 852 352"
          role="img"
          aria-label={t.pipelineDescription}
          className="block h-auto w-full min-w-[800px]"
          style={{ fontFamily: "inherit" }}
        >
          <defs>
            <style>{`
              .pl-teal { color: var(--color-teal); }
              .pl-tealL { color: var(--color-teal-light); }
              .pl-warm { color: var(--color-warm); }
              .pl-success { color: var(--color-success); }
              .pl-danger { color: var(--color-danger); }
              .pl-canvas { fill: var(--color-canvas); }
              .pl-sub { fill: var(--color-text-muted); }
              .pl-amb { stroke: var(--color-border-subtle); }
            `}</style>
          </defs>

          {/* ambient guide lines */}
          <g className="pl-amb" strokeWidth="1">
            <line x1="0" y1="118" x2="852" y2="118" /><line x1="0" y1="330" x2="852" y2="330" />
          </g>

          {/* connector paths */}
          <path id="pl-c1" d="M196,120 L224,120" fill="none" />
          <path id="pl-c2" d="M412,120 L440,120" fill="none" />
          <path id="pl-c3" d="M628,120 L656,120" fill="none" />
          <path id="pl-h1" d="M750,168 C750,208 750,220 750,262" fill="none" />
          <path id="pl-h2" d="M656,300 C628,300 620,300 592,300" fill="none" />
          <path id="pl-h3" d="M534,262 C534,222 534,208 534,168" fill="none" />

          {/* the connectors, each with an arrow where it ends */}
          <g fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <g className="pl-teal"><use href="#pl-c1" /><path d="M217,113 L224,120 L217,127" /></g>
            <g className="pl-warm"><use href="#pl-c2" /><path d="M433,113 L440,120 L433,127" /></g>
            <g className="pl-success"><use href="#pl-c3" /><path d="M649,113 L656,120 L649,127" /></g>
            <g className="pl-danger">
              <use href="#pl-h1" /><path d="M743,255 L750,262 L757,255" />
              <use href="#pl-h2" /><path d="M599,293 L592,300 L599,307" />
              <use href="#pl-h3" /><path d="M527,175 L534,168 L541,175" />
            </g>
          </g>

          {/* top-row stage cards */}
          {stages(t).map((s) => (
            <g key={s.key} className={s.cls}>
              <rect x={s.x} y="76" width={s.w} height="88" rx="16" className="pl-canvas" stroke="currentColor" strokeOpacity="0.55" />
              <rect x={s.x} y="76" width={s.w} height="88" rx="16" fill="currentColor" opacity="0.07" />
              <rect x={s.x} y="76" width={s.w} height="3.5" rx="1.75" fill="currentColor" />
              <text x={s.x + s.w / 2} y="118" textAnchor="middle" fontSize="17" fontWeight="600" fill={s.titleVar}>{s.title}</text>
              <text x={s.x + s.w / 2} y="140" textAnchor="middle" fontSize="13" className="pl-sub">
                {s.dynamic ? mapSub : s.sub}
              </text>
            </g>
          ))}

          {/* Fetch HR data (teal-light, dashed, under Garmin) */}
          <g className="pl-tealL">
            <rect x="656" y="262" width="188" height="76" rx="16" className="pl-canvas" stroke="currentColor" strokeOpacity="0.4" strokeDasharray="7 4" />
            <text x="750" y="296" textAnchor="middle" fontSize="14.5" fontWeight="600" fill="var(--color-teal-light)">{t.fetchHr}</text>
            <text x="750" y="316" textAnchor="middle" fontSize="13" className="pl-sub">{t.dailyMonitoring}</text>
          </g>

          {/* Match HR & calories (danger, under Generate FIT) */}
          <g className="pl-danger">
            <rect x="440" y="262" width="188" height="76" rx="16" className="pl-canvas" stroke="currentColor" strokeOpacity="0.5" />
            <rect x="440" y="262" width="188" height="76" rx="16" fill="currentColor" opacity="0.06" />
            <text x="534" y="296" textAnchor="middle" fontSize="14" fontWeight="600" fill="var(--color-danger)">{t.matchHr}</text>
            <text x="534" y="316" textAnchor="middle" fontSize="13" className="pl-sub">{t.fallback}</text>
          </g>
        </svg>
      </div>

      {/* legend */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-teal" /> {t.legendData}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-danger" /> {t.legendHr}
        </span>
        <span>
          {t.runsWhen}
          <a href={withBasePath("/settings")} className="text-teal underline">
            {t.settings}
          </a>
          .
        </span>
      </div>
    </section>
  );
}
