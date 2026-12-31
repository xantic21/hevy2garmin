"use client";

import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import { IntentLink } from "@/components/intent-link";
import { useEffect, useRef, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { keepThemeColor } from "@/lib/theme";
import { useFitsAsBar } from "@/components/use-fits-as-bar";
import { useMessages } from "@/components/language-provider";

const NAV_ITEMS = [
  { href: "/dashboard", label: "dashboard", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { href: "/workouts", label: "workouts", icon: "M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12" },
  { href: "/routines", label: "routines", icon: "M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" },
  { href: "/mappings", label: "mappings", icon: "M4 8h13l-3-3M20 16H7l3 3" },
  { href: "/history", label: "history", icon: "M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16M12 8v4l3 2" },
  { href: "/settings", label: "settings", icon: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6" },
  { href: "/setup", label: "setup", icon: "M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0zM12 16v5" },
] as const;

/** A phone holds five destinations; Mappings and Setup are reached through Settings. */
const IN_SETTINGS: readonly string[] = ["/mappings", "/setup"];
const PHONE_ITEMS = NAV_ITEMS.filter((item) => !IN_SETTINGS.includes(item.href));

/** The active entry's container stands behind its icon; where a low or narrow bar hides the icon, behind the whole entry. */
const WHOLE_ENTRY =
  "low:max-[479px]:rounded-full low:max-[479px]:bg-teal-bg low:max-[479px]:text-on-teal-bg group-data-compact:max-[479px]:rounded-full group-data-compact:max-[479px]:bg-teal-bg group-data-compact:max-[479px]:text-on-teal-bg";

/**
 * The room of each label in em: what it needs in Inter and in the fonts that stand in for it until its
 * file is there, whichever is widest, in its own weight. The bars then wrap in the same places before and after;
 * a label that grew by one pixel pushed "Log out" into a second row, and the whole page down.
 */
export const LABEL_ROOM: Record<string, number> = {
  hevy2garmin: 6.1,
  Dashboard: 5.25, "Übersicht": 4.7,
  Workouts: 4.6, Training: 3.9,
  Routines: 4.2, Routinen: 4.3,
  Mappings: 4.75, Zuordnungen: 6.45,
  History: 3.5, Verlauf: 3.4,
  Settings: 4, Optionen: 4.4, Mehr: 2.5,
  Setup: 2.85, Einrichtung: 5.45,
  Strict: 2.6, Strikt: 2.6,
  "Strict in-place": 6.8, "Strikter Modus": 7.1,
  "Log out": 3.75, Abmelden: 4.95,
};

function Label({ text, className = "", hidden }: { text: string; className?: string; hidden?: true }) {
  return (
    <span data-room="" aria-hidden={hidden} className={`text-center ${className}`.trim()} style={{ minWidth: `${LABEL_ROOM[text]}em` }}>
      {text}
    </span>
  );
}

function NavIcon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function NavBar({ authEnabled = false, strictMode = true }: { authEnabled?: boolean; strictMode?: boolean }) {
  const pathname = usePathname();
  const t = useMessages().common;
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const top = useRef<HTMLElement>(null);
  const bottom = useRef<HTMLElement>(null);
  const topStays = useFitsAsBar(top, pathname, "--top-space");
  const bottomStays = useFitsAsBar(bottom, pathname, "--nav-space");
  useEffect(() => keepThemeColor(), []);

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(href + "/");
  const isActiveOnPhone = (href: string) => isActive(href) || (href === "/settings" && IN_SETTINGS.some(isActive));

  // Hide the whole bar on the login screen.
  if (pathname === "/login") return null;

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch(withBasePath("/api/logout"), { method: "POST" });
    } catch {
      // ignore — navigate to login regardless
    }
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Desktop: top bar (One UI: quiet white bar, pill for the current page) */}
      <nav
        ref={top}
        aria-label={t.navMain}
        className={`hidden tall-md:flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-2 lg:gap-4 lg:px-6 bg-surface border-b border-border-subtle ${topStays ? "sticky top-0 z-40" : ""}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <IntentLink href="/dashboard" className="inline-flex min-h-12 items-center gap-2 text-lg font-semibold tracking-tight text-text">
            <Image src={withBasePath("/icons/pwa-192.png")} alt="" width={40} height={40} unoptimized className="shrink-0 rounded-xl" />
            <Label text="hevy2garmin" />
          </IntentLink>
          {strictMode && (
            <span
              className="oui-pill whitespace-nowrap bg-teal-bg text-on-teal-bg"
              title={t.strictTitle}
            >
              <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full bg-teal" />
              <Label text={t.strictPill} />
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center lg:gap-1">
          {NAV_ITEMS.map(({ href, label }) => (
            <IntentLink
              key={href}
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={`inline-flex min-h-12 items-center rounded-full px-2 lg:px-3 text-sm font-medium transition-colors duration-feedback ${
                isActive(href)
                  ? "bg-teal-bg text-on-teal-bg"
                  : "text-text-secondary hover:text-text hover:bg-surface-hover"
              }`}
            >
              <Label text={t[label]} />
            </IntentLink>
          ))}
          {authEnabled && (
            <button
              type="button"
              onClick={logout}
              disabled={loggingOut}
              className="oui-button oui-button-text lg:ml-2"
            >
              {loggingOut ? t.loggingOut : <Label text={t.logOut} />}
            </button>
          )}
        </div>
      </nav>

      {/* Mobile: a slim top bar with the app name, the mode and Log out. Log out
          lives here, not in the bottom bar: an eighth 44 px item does not fit a
          320 px phone, and the bar clipped it off the right edge. */}
      <header className="tall-md:hidden flex flex-wrap items-center justify-between gap-x-1 gap-y-2 border-b border-border-subtle bg-surface px-4 py-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <IntentLink href="/dashboard" className="inline-flex min-h-12 items-center gap-2 text-base font-semibold tracking-tight text-text">
            <Image src={withBasePath("/icons/pwa-192.png")} alt="" width={40} height={40} unoptimized className="shrink-0 rounded-xl" />
            <Label text="hevy2garmin" />
          </IntentLink>
          {strictMode && (
            <span
              className="oui-pill bg-teal-bg text-on-teal-bg"
              title={t.strictTitle}
            >
              <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 rounded-full bg-teal" />
              <Label hidden text={t.strictShort} />
              {/* Audit H-22: a screen reader gets the whole words, never a split one. */}
              <span className="sr-only">{t.strictPill}</span>
            </span>
          )}
        </div>
        {authEnabled && (
          <button
            type="button"
            onClick={logout}
            disabled={loggingOut}
            className="oui-button oui-button-text"
          >
            {loggingOut ? t.loggingOut : <Label text={t.logOut} />}
          </button>
        )}
      </header>

      {/* Mobile: bottom tab bar within thumb reach (One UI), five destinations,
          the active one on a tonal pill. Labels are in rem and grow with the
          text size; the bar wraps before it cuts a word, and stops being fixed
          when that makes it too tall to leave the page readable. */}
      <nav
        ref={bottom}
        aria-label={t.navMain}
        className={`group tall-md:hidden ${bottomStays ? "fixed bottom-0 left-0 right-0 z-50" : ""} flex flex-wrap items-stretch justify-around gap-x-1.5 bg-surface border-t border-border-subtle px-0.5 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] low:pt-[1px] low:pb-[max(1px,env(safe-area-inset-bottom))]`}
      >
        {PHONE_ITEMS.map(({ href, label, icon }) => (
          <IntentLink
            key={href}
            href={href}
            aria-current={isActiveOnPhone(href) ? "page" : undefined}
            // A short label that differs from the page's name ("Mehr") keeps the name for screen readers.
            aria-label={label === "settings" && t.settingsPhone !== t.settings ? `${t.settingsPhone}: ${t.settings}` : undefined}
            // The entries reach the edges of the screen: the focus ring stands inside them.
            className={`focus-visible:-outline-offset-2! flex min-h-12 min-w-12 flex-auto flex-col items-center gap-0.5 py-1 low:min-h-[48px] low:justify-center low:py-0 low:min-[480px]:flex-row low:min-[480px]:gap-1 low:min-[480px]:px-1 group-data-compact:min-h-[48px] group-data-compact:justify-center group-data-compact:py-0 group-data-compact:min-[480px]:flex-row group-data-compact:min-[480px]:gap-1 group-data-compact:min-[480px]:px-1 ${
              isActiveOnPhone(href) ? `text-teal ${WHOLE_ENTRY}` : "text-text-muted"
            }`}
          >
            <span className={`flex h-8 w-12 min-[340px]:w-14 items-center justify-center rounded-full low:h-[32px] low:w-[32px] low:max-[479px]:hidden group-data-compact:h-[32px] group-data-compact:w-[32px] group-data-compact:max-[479px]:hidden ${isActiveOnPhone(href) ? "bg-teal-bg text-on-teal-bg" : ""}`}>
              <NavIcon d={icon} />
            </span>
            <Label text={t[label === "settings" ? "settingsPhone" : label]} className="whitespace-nowrap text-[0.8125rem] font-medium leading-tight" />
          </IntentLink>
        ))}
      </nav>
    </>
  );
}
