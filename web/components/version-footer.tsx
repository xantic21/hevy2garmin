import { dashboard } from "@/lib/i18n/dashboard";
import type { Language } from "@/lib/language";

export type VersionInfo = {
  commit?: string | null;
  short?: string | null;
  ref?: string | null;
};

export function VersionFooterView({
  version,
  language = "en",
}: {
  version: VersionInfo | null;
  language?: Language;
}) {
  const t = dashboard[language];
  const commit = version?.short || version?.commit?.slice(0, 7);
  const ref = version?.ref;
  const label = [commit, ref].filter(Boolean).join("\u00a0· ") || t.unknownVersion;

  return (
    <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-text-muted">
      {t.version(label)}
    </footer>
  );
}
