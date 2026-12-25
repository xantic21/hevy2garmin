# hevy2garmin portfolio icon · design and attribution

The graphic in [icon.svg](icon.svg) is an **original xantform portfolio icon** (formerly the xantic21 portfolio illustration), originally intended only for GitHub documentation. It is deliberately distinct from the application's original upstream icon.

- **Canvas:** 108 × 108 SVG, 26-unit corner radius, consistent with the xantform portfolio icon family.
- **Palette (xantform Design System 2.0, 25 November 2026):** light tile `#E6F3EE`, dumbbell in ink `#1F5A4D` (7.01 : 1), synchronization arrow in `#608E7A` (3.26 : 1); tonal dark variant on `#253F38` with the arrow in medium `#A4C7B7` (6.19 : 1). Until 25 December 2026 the light arrow used the medium tone too; it reached only 1.61 : 1 and was hard to see, so the owner approved the darker tone that day. Geometry unchanged from the earlier portfolio illustration; the arrow moved from `#309780` to the approved secondary tone.
- **Meaning:** strength-training activity plus transfer/synchronization to Garmin Connect.
- **Presentation surfaces:** this repository's README, hero and social preview, and the public `xantic21/xantic21` profile use the same SVG geometry. The hero and social preview embed the identical tile; the profile copy is byte-identical to `icon.svg`. The social preview previously showed an unrelated check-mark motif and now uses the icon.
- **Not an upstream logo:** this illustration is **not** endorsed by, authored by, or represented as the original project/app icon from [drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin).
- **Unchanged application assets:** the application's own icons stay upstream's. They were the Expo app's images in `universal/assets/images/` (`favicon.png`, `icon.png`); that app was removed from this fork on 23.12.2026, and they stay upstream's in upstream and in this repository's history. At the time of the upstream migration the web dashboard shipped no favicon of its own. The old Python app's `src/hevy2garmin/static/favicon.svg` (fork main `5e36566`) is not part of upstream `b44bdc7`, so it did not carry over into the migration. These upstream assets stay unchanged. Licensing and releases stay upstream's. The fork's own code change and deployment are the strict in-place migration ([STRICT_MERGE_MIGRATION.md](../STRICT_MERGE_MIGRATION.md)).

Maintain explicit upstream author, upstream repository and license attribution wherever the fork is described. Do not replace upstream's application icons with this portfolio illustration. The separately authorized fork web shortcut below is not an upstream app icon.

## Fork web app start-screen identity (25 December 2026)

The owner requested the Axenphase-style start-screen icon for the fork's own
web dashboard in ChatGPT and authorized implementation. This is a scoped
extension of the portfolio icon's presentation surfaces, not a change to the
upstream app, name, license, author attribution, or strict synchronization
contract. The owner-channel confirmation and merge/deployment remain subject
to the existing governance gates.

- The source is the central `icon.svg` (Git blob
  `1105072025909473d71f64a57afb894c51e1889e`, with the arrow color approved on
  25 December 2026), byte-identical to this repository's copy.
- **Motif size on the home screen (25 December 2026, owner's device check on
  the S26 Ultra):** at the master's size the motif looked clearly too large next
  to Axenphase and Endurhythm. The four home screen files
  (`apple-touch-icon-180`, `maskable-512`, `pwa-192`, `pwa-512`) use the
  master's paths in one group, `translate(53.1 54.8) scale(0.775)
  translate(-54 -54)`: 22.5 % smaller, about 51 x 39 of 108 units, farthest
  point 0.275 of the width (maskable safe circle 0.4). The shift of -0.9 / +0.8
  units evens out half of the arrow's weight. Colours, stroke proportions, tile
  and canvas are unchanged.
- The tab icons `favicon.svg` (an exact copy of the master) and `favicon-32.png`
  keep the master's size, so they stay readable at 16 to 32 px.
- `web/scripts/icon-source.mjs` defines that scaled source and
  `web/scripts/render-icons.mjs` renders the four files from it, and
  `favicon-32.png` from the unscaled master, with the pinned
  Playwright Chromium. The Apple and maskable variants have the light tile
  colour `#E6F3EE` as an opaque full-bleed background.
- Before and after: [review/app-icon-motif-size.png](review/app-icon-motif-size.png).
- `web/public/manifest.webmanifest` uses URLs relative to the manifest location
  to retain the configured deployment prefix, and identity defaults to its
  resolved start URL. Next.js metadata links it and the icons using the
  existing base-path helper; the manifest link is written by hand with
  `crossorigin="use-credentials"`, so it also loads behind a sign-in in front. The Docker standalone image also ships `public/`.
- The only new unauthenticated resources are static brand files and install
  metadata under the already-existing static-path rule. Their contents are fixed,
  same-origin, contain no credentials or user data, and the start URL remains
  behind the unchanged sign-in gate. No service worker, offline cache or new
  network integration is added.

Acceptance: the browser smoke checks the actual login page, manifest, icon
response sizes and the protected start URL; the device owner checks installation
and appearance in Chrome and Samsung Internet on the S26 Ultra. Existing exact
candidate CI, independent review, merge and deployment gates still apply.
