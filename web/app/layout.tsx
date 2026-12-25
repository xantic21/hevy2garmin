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
  icons: {
    icon: [
      { url: withBasePath("/icons/favicon.svg"), type: "image/svg+xml", sizes: "any" },
      { url: withBasePath("/icons/favicon-32.png"), type: "image/png", sizes: "32x32" },
    ],
    apple: [{ url: withBasePath("/icons/apple-touch-icon-180.png"), type: "image/png", sizes: "180x180" }],
  },
};

/**
 * The public demo's pages are stored at build time, and their sample dates count back from that
 * moment. Six hours, the time the CDN keeps them (next.config.ts), lets them be built again so the
 * dates follow the calendar between two deploys (#871). Off the demo every page with data calls
 * connection() and is built for each request, so this changes nothing there. Next.js reads the number
 * from the source, so it has to be written out.
 */
export const revalidate = 21600;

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
        {/*
          Static, same-origin installation metadata only. A browser fetches a manifest without
          cookies unless the link says use-credentials, so behind a sign-in in front of the whole
          site it would stay empty. Next's `manifest` metadata field cannot set that in production.
        */}
        <link rel="manifest" href={withBasePath("/manifest.webmanifest")} crossOrigin="use-credentials" />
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
