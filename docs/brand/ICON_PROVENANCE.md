# hevy2garmin portfolio icon · design and attribution

The graphic in [icon.svg](icon.svg) is an **original xantform portfolio icon** (formerly the xantic21 portfolio illustration) for GitHub documentation only. It is deliberately distinct from the application's original upstream icon.

- **Canvas:** 108 × 108 SVG, 26-unit corner radius, consistent with the xantform portfolio icon family.
- **Palette (xantform Design System 2.0, 25 November 2026):** light tile `#E6F3EE`, dumbbell in ink `#1F5A4D` (7.01 : 1), synchronization arrow in medium `#A4C7B7`; tonal dark variant on `#253F38`. Geometry unchanged from the earlier portfolio illustration; the arrow moved from `#309780` to the approved secondary tone.
- **Meaning:** strength-training activity plus transfer/synchronization to Garmin Connect.
- **Presentation surfaces:** this repository's README, hero and social preview, and the public `xantic21/xantic21` profile use the same SVG geometry. The hero and social preview embed the identical tile; the profile copy is byte-identical to `icon.svg`. The social preview previously showed an unrelated check-mark motif and now uses the icon.
- **Not an upstream logo:** this illustration is **not** endorsed by, authored by, or represented as the original project/app icon from [drkostas/hevy2garmin](https://github.com/drkostas/hevy2garmin).
- **Unchanged application assets:** the application's own icons stay upstream's. They were the Expo app's images in `universal/assets/images/` (`favicon.png`, `icon.png`); that app was removed from this fork on 23.12.2026, and they stay upstream's in upstream and in this repository's history. The web dashboard ships no favicon of its own. The old Python app's `src/hevy2garmin/static/favicon.svg` (fork main `5e36566`) is not part of upstream `b44bdc7`, so it did not carry over into the migration. This portfolio icon is used in none of them. Licensing and releases stay upstream's. The fork's own code change and deployment are the strict in-place migration ([STRICT_MERGE_MIGRATION.md](../STRICT_MERGE_MIGRATION.md)).

Maintain explicit upstream author, upstream repository and license attribution wherever the fork is described. Do not replace upstream's application icons with this portfolio illustration.
