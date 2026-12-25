import type { Metadata, Viewport } from "next";
import { NavBar } from "@/components/nav-bar";
import { authEnabled } from "@/lib/auth";
import { strictModeActive } from "@/lib/strict-mode";
import { stagingMode } from "@/lib/staging-mode";
import { withBasePath } from "@/lib/base-path";
import { clientErrorScript } from "@/lib/visit-counter";
import { THEME_COLOR, themeScript } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  // Each page sets its own title ("Workouts · hevy2garmin"), so a tab, a
  // bookmark and a screen reader's page announcement say which page it is.
  title: { default: "hevy2garmin", template: "%s · hevy2garmin" },
  description: "Sync your Hevy workouts to Garmin Connect",
  // Static, same-origin installation metadata only. The app remains online and
  // its start page goes through the unchanged authentication gate.
  manifest: withBasePath("/manifest.webmanifest"),
  icons: {
    icon: [
      { url: withBasePath("/icons/favicon.svg"), type: "image/svg+xml", sizes: "any" },
      { url: withBasePath("/icons/favicon-32.png"), type: "image/png", sizes: "32x32" },
    ],
    apple: [{ url: withBasePath("/icons/apple-touch-icon-180.png"), type: "image/png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is set by the script below before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        {/* Optional error reports: forwarded only when a collector is configured. */}
        <script dangerouslySetInnerHTML={{ __html: clientErrorScript(withBasePath("/api/client-error")) }} />
      </head>
      <body className="bg-canvas text-text min-h-screen antialiased">
        {stagingMode() && (
          <div role="status" className="bg-warm-bg px-4 py-2 text-center text-sm font-semibold text-text">
            Synthetic staging: every workout and activity here is simulated. No real account is connected and nothing leaves this deployment.
          </div>
        )}
        <NavBar authEnabled={authEnabled()} strictMode={strictModeActive()} />
        <div className="pb-[var(--nav-space,6rem)] md:pb-0">{children}</div>
      </body>
    </html>
  );
}
