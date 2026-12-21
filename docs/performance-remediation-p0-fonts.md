# Performance Remediation P0 - Self-Hosted Brand Fonts

Date: 2026-12-21
Scope: Performance Remediation Phase 0, item 1 from [`performance-regression-report.md`](performance-regression-report.md): remove the parser-blocking Google Fonts dependency identified as a ~21 s blank-screen failure mode when the font provider is unreachable.
Deployment status: **NOT DEPLOYED**. Changes are committed locally only.

## 1. Outcome

- `templates/base.html` no longer contains the two Google Fonts `preconnect` hints or the parser-blocking `fonts.googleapis.com` stylesheet.
- `Bricolage Grotesque` (display, weights 700-800) and `Instrument Sans` (body/UI, weights 400-700) are self-hosted as variable WOFF2 files in `static/fonts/`, declared once each in `static/css/theme.css` with `font-display: swap`.
- Both official SIL Open Font License 1.1 texts are shipped beside the files; original name-table/license metadata was preserved during conversion.
- No design, palette, typography direction, layout, template architecture, API, database, permissions, sync, pin, feature-flag, or JavaScript behavior changes were made.
- Controlled local measurements: when the external font provider is unreachable, the login page changes from **21.3 s blank screen / unusable** to **280 ms FCP / 450 ms usable**, with **zero external font requests**; every post-change condition (`normal`, `blocked`, 1.5 s delay, 6 s blackhole, real network unreachable) renders with the same local-font path and no console or request errors. Full matrices are in section 7. The local-font path costs a bounded ~0.2-0.3 s versus painting no webfont in this dev-server harness, still well under the 500 ms target.

## 2. Root-Cause Verification

Baseline (`b5d060e`, before this change):

- `templates/base.html` lines 14-16 contained:
  - `<link rel="preconnect" href="https://fonts.googleapis.com" />`
  - `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />`
  - `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@700;800&family=Instrument+Sans:wght@400;600&display=swap" />`
- The stylesheet `<link>` is parser-blocking and had no timeout. The auth (`templates/account/auth_base.html`), settings (`templates/settings_base.html`), and MFA gate (`templates/settings_gate.html`) shells all extend `base.html`, as do the dashboard and task templates, so every login, dashboard, settings, and MFA page waited on the same cross-origin stylesheet.
- There were no other external font references in app templates, CSS, JS, or `{% static %}` assets. `static/offline.html` names the families only in its fallback stack with no network link. `prototype/board.html` (not served by Django or Vercel) had a similar Google Fonts link and was aligned as part of this change.
- No `@font-face` rules existed; `--display: "Bricolage Grotesque", system-ui, sans-serif` and `--body: "Instrument Sans", system-ui, sans-serif` were already defined in `static/css/theme.css`, `static/css/board.css`, `static/css/auth.css`, and `static/css/docs.css`.

Observed mechanism (browser-measured locally, unmodified tree):

| Condition (desktop login) | FCP | LCP | DCL | Load | Usable | Evidence |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Provider blocked immediately | 168 ms | 168 ms | 122 ms | 124 ms | 210 ms | Request aborted; system fallbacks painted; `fonts.googleapis.com` request failed |
| Provider delayed 1.5 s then aborted | 1,688 ms | 1,688 ms | 1,641 ms | 1,643 ms | 1,706 ms | FCP/DCL/load shifted by ~1.5 s |
| Provider held 6 s then aborted | 6,186 ms | 6,186 ms | 6,142 ms | 6,145 ms | 6,221 ms | FCP/DCL/load shifted by ~6.2 s |
| Real network (provider blackholed in this environment) | 21,292 ms | 21,292 ms | 21,245 ms | 21,248 ms | 21,302 ms | 1 failed request `net::ERR_CONNECTION_TIMED_OUT`; wall time 21,819 ms |

The failure scales one-for-one with the font-provider response delay, confirming the parser-blocking stylesheet as the root cause rather than server work (TTFB stayed at 8.3-26.7 ms, median 13.5 ms, across all baseline runs; the baseline report's production probe likewise measured page goto 21,835 ms and FCP 21,988 ms). This reproduces the baseline report's failure mode; no new root cause was assumed. The baseline report's blocked-provider runs were fast only because an immediate abort lets the browser paint fallbacks.

## 3. Font Sources, Licensing, and Subsetting

Both families were obtained from the official [`google/fonts`](https://github.com/google/fonts) repository at pinned commits (not third-party mirrors) and license texts were verified before conversion.

| | Bricolage Grotesque | Instrument Sans |
| --- | --- | --- |
| Source file | `ofl/bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf` | `ofl/instrumentsans/InstrumentSans[wdth,wght].ttf` |
| Pinned commit | `f2b2c93db528b83e98aba39a5d17ca0decd5ca63` | `830874326c27dfb33a81dc98b5476bd05a961fe6` |
| Source URL | `https://raw.githubusercontent.com/google/fonts/f2b2c93db528b83e98aba39a5d17ca0decd5ca63/ofl/bricolagegrotesque/BricolageGrotesque%5Bopsz%2Cwdth%2Cwght%5D.ttf` | `https://raw.githubusercontent.com/google/fonts/830874326c27dfb33a81dc98b5476bd05a961fe6/ofl/instrumentsans/InstrumentSans%5Bwdth%2Cwght%5D.ttf` |
| Source size / SHA-256 | 408,496 B / `413E7357809DDD12FD80A96A8A396DE0E401638D4ACD3CB3E37532F0472AC682` | 194,336 B / `B24F1812584816958AFCF22E22D08E44318C5E51651E25D2438EFDDE389B33B1` |
| METADATA version / upstream | 1.001 / `ateliertriay/bricolage` @ `84745e5b96261ae5f8c6c856e262fe78d1d6efdd` | 1.000 / `Instrument/instrument-sans` @ `7fa22308a3d0c94ee2b3cd537a1196b65db34a3e` |
| License | SIL Open Font License 1.1; no Reserved Font Name declared | SIL Open Font License 1.1; no Reserved Font Name declared |
| Copyright line | `Copyright 2022 The Bricolage Grotesque Project Authors` | `Copyright 2022 The Instrument Sans Project Authors` |
| Shipped license file | `static/fonts/OFL-BricolageGrotesque.txt` (SHA-256 `4B5A7D8F37F5602621C8A8D7358A6A2E71317E6C231C661E15AEF0275D3E07BA`) | `static/fonts/OFL-InstrumentSans.txt` (SHA-256 `9E27A72ED30EB49A08678F6A5D6ED98EC7BA5368F541637EE0683EC9134EF966`) |
| Shipped WOFF2 | `static/fonts/bricolage-grotesque-var.woff2`, 51,796 B, SHA-256 `EFF0C6B6F45013E760328A9B9DDE995402EE0FEB13BAF4989614A65175DB575E` | `static/fonts/instrument-sans-var.woff2`, 45,736 B, SHA-256 `9C410925D25610CC9AF2324583B394684B1D7CEFAE70C4D376A265C12B24EFE3` |
| Variable axes kept | `wght 700-800` (default 800), `opsz=96`, `wdth=100` pinned | `wght 400-700` (default 400), `wdth=100` pinned |
| Subset / glyphs | Latin + Latin Extended union; 475 glyphs, 382 cmap entries; GSUB features including `tnum` retained | Latin + Latin Extended union; 489 glyphs, 319 cmap entries; GSUB features including `tnum` retained |

License compliance: the SIL OFL 1.1 permits use, embedding, modification, and redistribution provided the font is not sold by itself and the copyright/license notice is included. Neither source declares a Reserved Font Name; the shipped files keep the original family names, copyright, license, and other name-table records. The OFL texts are shipped unmodified alongside the WOFF2 binaries. Weight coverage matches what the UI actually uses: display headings use Bricolage Grotesque 700/800 and body/UI text uses Instrument Sans 400-700 (plus one `.mark::before` weight 800 declaration, which resolves to the 700 master because the source axis ends at 700, as before when Google served only 400 and 600 faces). No italic faces are used by the app.

Conversion (performed in temporary tooling with `fonttools` + `brotli`; neither was added to `requirements.txt`):

1. Pin non-requested axes with `fonttools varLib.instancer`: Bricolage `opsz=96 wdth=100 wght=700:800`; Instrument `wdth=100 wght=400:700`.
2. Subset to the union of Google Fonts' `latin` and `latin-ext` `unicode-range` values with layout features (`--layout-features='*'`), all name IDs/languages, notdef/recommended glyphs, and cmap tables retained.
3. Flavor as WOFF2 and verify axes, glyph coverage, GSUB features, and name-table license fields.

The Google Fonts CSS was also retrieved through a text proxy for comparison (direct `fonts.googleapis.com` access is blocked in this environment): it serves the same variable file for 700 and 800 in Bricolage and for 400/600 in Instrument Sans, with `font-stretch: 100%`, `font-display: swap`, and latin/latin-ext/vietnamese subsets. The self-hosted files cover the two families with the same display cut and full UI weight range in a single union file each. Vietnamese glyphs are not included (the app's shipped locales en/fr/es/pt/sw are Latin-covered); unsupported Vietnamese text falls back to system fonts. This is recorded as a limitation in section 9.

## 4. Files Changed

| File | Change |
| --- | --- |
| `static/fonts/bricolage-grotesque-var.woff2` | Added: 51,796 B variable WOFF2, Latin + Latin Extended subset, `wght 700-800`. |
| `static/fonts/instrument-sans-var.woff2` | Added: 45,736 B variable WOFF2, Latin + Latin Extended subset, `wght 400-700`. |
| `static/fonts/OFL-BricolageGrotesque.txt` | Added: official SIL OFL 1.1 license text. |
| `static/fonts/OFL-InstrumentSans.txt` | Added: official SIL OFL 1.1 license text. |
| `static/css/theme.css` | Added two local `@font-face` blocks at the top (`font-display: swap`); typography variables/fallbacks and all other rules unchanged. |
| `templates/base.html` | Removed the two Google Fonts `preconnect` links and the parser-blocking Google Fonts stylesheet link. |
| `prototype/board.html`, `prototype/board.css` | Removed the same external Google Fonts link from the non-served prototype and pointed it at the local `../static/fonts/` WOFF2 files for tree-wide consistency. |
| `vercel.json` | Added `public, max-age=31536000, immutable` `Cache-Control` headers for `/static/fonts/(.*)`, matching existing static asset header blocks. |
| `README.md` | Typography line now says fonts are self-hosted from `static/fonts/`. |
| `tasks/tests_fonts.py` | Added 8 Django regression tests: WOFF2 validity/size bounds, OFL texts, `@font-face` declarations, preserved variables/fallbacks, no external provider references in templates/CSS/prototype, base-template logout of preconnect/stylesheet, rendered login page contains no external provider URLs, `collectstatic` manifest rewrites font URLs and emits hashed WOFF2 files. |
| `tests-e2e/s8-fonts.spec.mjs` | Added Playwright S8 spec: desktop/mobile login and dashboard under a context that aborts every non-local request; asserts only 2 local `/static/fonts/*.woff2` fetches, both `document.fonts` families `loaded`, computed font families, `font/woff2` 200 responses, zero external/failed requests and zero console/page errors, light/dark theme retention, mobile overflow check. |
| `tests-e2e/fonts-perf.mjs` | Added controlled benchmark harness (self-contained throwaway SQLite + Django server + Playwright) used for the before/after tables. |
| `tests-e2e/run.mjs` | Added `s8-fonts` to the Playwright suite runner. |
| `docs/performance-regression-report.md` | Marked Phase 0 item 1 as implemented with a status note linking here; baseline data left intact. |
| `docs/performance-remediation-p0-fonts.md` | This report. |

No changes were made to `config/settings.py`, `static/js/sw.js`, any JS/TS source, any Django view/model/API, or any other template. `package.json`, `.unslop-anything/visits/`, `db.sqlite3-shm`, and `db.sqlite3-wal` were pre-existing unrelated working-tree items and are excluded from the commit.

## 5. Implementation Details

- Local declarations (`static/css/theme.css`):

```css
@font-face{
  font-family:"Bricolage Grotesque";
  font-style:normal;
  font-weight:700 800;
  font-display:swap;
  src:url("../fonts/bricolage-grotesque-var.woff2") format("woff2");
}
@font-face{
  font-family:"Instrument Sans";
  font-style:normal;
  font-weight:400 700;
  font-display:swap;
  src:url("../fonts/instrument-sans-var.woff2") format("woff2");
}
```

- Relative `../fonts/...` URLs resolve from `/static/css/` to `/static/fonts/`. In production (`DEBUG=False`), WhiteNoise's `CompressedManifestStaticFilesStorage` rewrites them to hashed filenames. Verified locally with the production storage backend:

```
hashed_theme_css: css/theme.30956c3913fc.css
css_font_urls: ['../fonts/bricolage-grotesque-var.3d14fb214781.woff2', '../fonts/instrument-sans-var.c05329ec86e2.woff2']
manifest fonts/OFL-BricolageGrotesque.txt -> fonts/OFL-BricolageGrotesque.ca124d9da149.txt (4,403 B)
manifest fonts/OFL-InstrumentSans.txt -> fonts/OFL-InstrumentSans.07770b59315b.txt (4,403 B)
manifest fonts/bricolage-grotesque-var.woff2 -> fonts/bricolage-grotesque-var.3d14fb214781.woff2 (51,796 B, wOF2)
manifest fonts/instrument-sans-var.woff2 -> fonts/instrument-sans-var.c05329ec86e2.woff2 (45,736 B, wOF2)
```

The manifest also hashes the two OFL text files (as shown).

- `font-display: swap` keeps text visible with the existing `system-ui, sans-serif` fallbacks while fonts download; `--display`/`--body` variables and fallbacks are untouched.
- No `preload` hints were added. The two small local files start loading as soon as the local `theme.css` is parsed (measured medians across normal runs: first request start 56-132 ms, last request end 56-144 ms; see the font timing table in section 7). Preloading both would duplicate requests on pages that only need one family and was not required to meet the acceptance target. This remains a possible micro-optimization, not a P0 blocker.
- Service worker: `static/js/sw.js` was intentionally not modified. Its existing `HASHED_ASSET` regex (`/\.[0-9a-f]{12}\.[^/]+$/i`) already matches production hashed WOFF2 filenames, serving them cache-first; fetching a new hashed URL on deploy will populate the cache. No test or cache-version constant (`todo-shell-v14`) was changed. Unhashed dev `.woff2` URLs fall through the existing network-first `/static/` rule.
- `vercel.json` gets an immutable one-year header for `/static/fonts/(.*)` matching the existing css/js/icons/admin/mfa blocks; in production Vercel serves hashed static filenames, so the immutable header is safe.
- Local debug/test MIME is `font/woff2` (Python `mimetypes` stdlib and observed Playwright responses). Production Vercel serving is not directly verified (not deployed) - see section 9.

## 6. Font Payload and Request Comparison

| Measure | Before (baseline `b5d060e`) | After (self-hosted) |
| --- | --- | --- |
| External font hosts referenced | `fonts.googleapis.com`, `fonts.gstatic.com` (preconnect + CSS) | none |
| External font-provider requests per page load | 1 Google Fonts CSS stylesheet URL requested (raw event logs sometimes show 2 failed/console events for the same URL on fresh login contexts); all failed when provider blocked/unreachable | 0 external requests in all 67 measured after page loads across normal, blocked, slow, blackhole, and real-unreachable runs |
| Font binary requests per cold page | 0 successful when provider blocked/unreachable (stylesheet never loaded; system fallback or blank page). When provider reachable, Google would serve latin WOFF2 files; exact count/bytes NOT VERIFIED because provider network is blocked here | 2 local WOFF2 requests (`bricolage-grotesque-var.woff2`, `instrument-sans-var.woff2`); both `200`, `font/woff2`, `document.fonts` status `loaded` |
| Font payload delivered (encoded body) | 0 B in all blocked/slow/blackhole/unreachable runs; no brand font ever painted in failure mode | 97,532 B cold (51,796 + 45,736 B; WOFF2 is not double-compressed) |
| Warm dashboard reload font transfer | 0 B / network blocked failure | 2 resource entries served from HTTP/SW cache: `transferSize` 0 B, encoded body 97,532 B |
| HTTP transfer bytes (headers included, resource timing) | 0 B body | 98,132 B cold (52,096 + 46,036); 0 B warm cache hit |
| Text rendering during font load | System fallback on immediate block; blank page while provider hangs | Swap from system fallbacks to local webfonts; both families loaded before usable-selector measurement completed |
| License payload | none shipped | 2 OFL text files shipped in `static/fonts/` (not loaded by pages) |

Google's reachable-path bytes could not be measured in this environment because `fonts.googleapis.com`/`fonts.gstatic.com` are blackholed (direct requests time out; the CSS was only readable through a text proxy, which does not expose binaries or timings). That comparison is marked **BLOCKED / NOT VERIFIED** rather than estimated. The measured comparison above covers the identified failure mode (blocked/slow/unreachable provider) and the post-fix normal local-font path.

## 7. Controlled Before/After Benchmarks

### Method

- **Harness:** `tests-e2e/fonts-perf.mjs` (baseline captured with an earlier revision of the same harness; after the baseline it gained layout-shift source capture, deduped URL accounting, and an explicit `normal` condition with no request interception. Paint/navigation/resource-timing measurement code was unchanged between the two captures). Each run migrates and seeds a throwaway SQLite database via `tests-e2e/seed.py`, starts local Django (`runserver 127.0.0.1:8781 --noreload`, `DEBUG=True` so local static is served unhashed) and drives Playwright using the repository harness browser (Microsoft Edge 146.0.3856.109 / Chromium headless on Windows).
- **Viewports:** desktop 1280x800 DPR 1; mobile 375x667 DPR 2, `isMobile`, `hasTouch`.
- **Pages:** login (`/accounts/login/`, usable when `#id_login` is visible); authenticated dashboard (`/`, logged in as seeded user `alice@e2e.local`, usable when `#app` and a `[data-board-id]` board item are present).
- **Cache scenarios:** cold = fresh browser context with CDP `Network.setCacheDisabled: true` and `Network.setBypassServiceWorker: true`; warm = dashboard context with HTTP cache and service worker enabled, one warm-up load, then a timed reload. Login was measured cold; dashboard was measured cold and warm.
- **Provider conditions:** `normal` (no interception; normal local-font path, after only), `blocked` (all non-local requests aborted immediately), `slow_1500` (external requests held 1,500 ms then aborted), `blackhole_6000` (external requests held 6,000 ms then aborted), and `unreachable_real` (no interception; this environment's real network blackholes Google Fonts). Local `127.0.0.1` requests are never intercepted or delayed. Before the fix, `normal` could not be captured in this environment because the real provider is unreachable; before rows are the four conditions that could be observed.
- **Runs:** after: `normal` x3, `blocked` x3, `slow_1500` x3, `blackhole_6000` x2 per viewport (each run produces login + cold dashboard + warm dashboard) plus one `unreachable_real` desktop login. Before: `blocked` x3, `slow_1500` x3, `blackhole_6000` x2 per viewport plus one `unreachable_real` desktop login. Values are medians per cell; `n/r` means the browser did not report that paint entry. `LCP` is the largest-contentful-paint entry; `nav -> first meaningful render` is represented by FCP/LCP because browsers no longer expose FMP, with `Usable` as the task-completion proxy.
- **Instrumentation:** init-script `PerformanceObserver` for paint, LCP, layout-shift (with source elements in the after run); Navigation Timing (`responseStart` = TTFB, `domInteractive`, `domContentLoadedEventEnd` = DCL, `loadEventEnd` = Load); `performance.now()` when the usable selector resolves; Resource Timing for font URLs; Playwright request/response/failed/console/pageerror events. `Failed request events` and `Console errors` are raw event counts; the warm dashboard uses one page for a warm-up load followed by the timed reload, so its telemetry can include events from the warm-up navigation as well as the timed reload.
- **Environment caveat:** these are controlled local measurements, not production or field measurements. Before and after were captured in separate sessions on the same machine with no other test workloads started by this task; a pre-existing local dev server was running in the background. The after capture was taken after the Django test workers had finished.

### Before metrics (baseline `b5d060e`)

| Condition | Viewport | Page | n | FCP ms | LCP ms | DCL ms | Load ms | Usable ms | CLS | External font-host requests | Local WOFF2 requests | Font bytes delivered | Failed request events | Console errors |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| blocked | desktop | login | 3 | 168 | 168 | 122.4 | 123.9 | 209.9 | 0 | 1 | 0 | 0 | 2 | 2 |
| blocked | desktop | dashboardCold | 3 | 108 | 108 | 88.6 | 90.6 | 249.8 | 0.1939 | 1 | 0 | 0 | 1 | 1 |
| blocked | desktop | dashboardWarm | 3 | 108 | 108 | 98.7 | 101.2 | 255.2 | 0.1939 | 1 | 0 | 0 | 2 | 2 |
| blocked | mobile | login | 3 | 164 | n/r | 125.4 | 126.8 | 168.9 | 0 | 1 | 0 | 0 | 2 | 2 |
| blocked | mobile | dashboardCold | 3 | 104 | 248 | 91.4 | 94.4 | 340.8 | 0 | 1 | 0 | 0 | 1 | 1 |
| blocked | mobile | dashboardWarm | 3 | 76 | 204 | 72 | 74.9 | 214.9 | 0 | 1 | 0 | 0 | 2 | 2 |
| slow_1500 | desktop | login | 3 | 1688 | 1688 | 1640.9 | 1642.9 | 1706.4 | 0 | 1 | 0 | 0 | 2 | 2 |
| slow_1500 | desktop | dashboardCold | 3 | 1592 | 1592 | 1572.6 | 1576.8 | 1724.3 | 0.1939 | 1 | 0 | 0 | 1 | 1 |
| slow_1500 | desktop | dashboardWarm | 3 | 1608 | 1608 | 1587.5 | 1592.6 | 1728.9 | 0.1939 | 1 | 0 | 0 | 2 | 2 |
| slow_1500 | mobile | login | 3 | 1676 | n/r | 1655.8 | 1657.8 | 1702.1 | 0 | 1 | 0 | 0 | 2 | 2 |
| slow_1500 | mobile | dashboardCold | 3 | 1584 | 1724 | 1564.4 | 1567.1 | 1707.2 | 0 | 1 | 0 | 0 | 1 | 1 |
| slow_1500 | mobile | dashboardWarm | 3 | 1592 | 1728 | 1577.2 | 1579.9 | 1718 | 0 | 1 | 0 | 0 | 2 | 2 |
| blackhole_6000 | desktop | login | 2 | 6186.0 | 6186.0 | 6141.5 | 6144.5 | 6220.5 | 0.0000 | 1 | 0 | 0 | 2 | 2 |
| blackhole_6000 | desktop | dashboardCold | 2 | 6098.0 | 6098.0 | 6079.0 | 6083.2 | 6350.3 | 0.1939 | 1 | 0 | 0 | 1 | 1 |
| blackhole_6000 | desktop | dashboardWarm | 2 | 6098.0 | 6098.0 | 6083.0 | 6085.8 | 6226.3 | 0.1939 | 1 | 0 | 0 | 2 | 2 |
| blackhole_6000 | mobile | login | 2 | 6166.0 | n/r | 6136.3 | 6139.2 | 6189.1 | 0.0000 | 1 | 0 | 0 | 2 | 2 |
| blackhole_6000 | mobile | dashboardCold | 2 | 6078.0 | 6178.0 | 6058.1 | 6060.3 | 6182.2 | 0.0000 | 1 | 0 | 0 | 1 | 1 |
| blackhole_6000 | mobile | dashboardWarm | 2 | 6082.0 | 6190.0 | 6063.2 | 6065.5 | 6195.5 | 0.0000 | 1 | 0 | 0 | 2 | 2 |
| unreachable_real | desktop | login | 1 | 21292 | 21292 | 21244.6 | 21248.4 | 21302.1 | 0 | 1 | 0 | 0 | 1 | 1 |

### After metrics (self-hosted fonts)

| Condition | Viewport | Page | n | FCP ms | LCP ms | DCL ms | Load ms | Usable ms | CLS | External font-host requests | Local WOFF2 requests | Font bytes delivered | Failed request events | Console errors |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| normal | desktop | login | 3 | 340 | 492 | 214.9 | 313 | 531.2 | 0 | 0 | 2 | 97532 | 0 | 0 |
| normal | desktop | dashboardCold | 3 | 84 | 84 | 78.9 | 84.8 | 377.2 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| normal | desktop | dashboardWarm | 3 | 136 | 136 | 80.1 | 103.5 | 307.1 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| normal | mobile | login | 3 | 260 | 300 | 87.8 | 246.1 | 325.9 | 0 | 0 | 2 | 97532 | 0 | 0 |
| normal | mobile | dashboardCold | 3 | 88 | 268 | 82.3 | 90.3 | 362.8 | 0 | 0 | 2 | 97532 | 0 | 0 |
| normal | mobile | dashboardWarm | 3 | 108 | 244 | 54.5 | 73.7 | 240.1 | 0 | 0 | 2 | 97532 | 0 | 0 |
| blocked | desktop | login | 3 | 328 | 428 | 277.8 | 310.7 | 494 | 0 | 0 | 2 | 97532 | 0 | 0 |
| blocked | desktop | dashboardCold | 3 | 128 | 128 | 123.7 | 162.6 | 478.7 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| blocked | desktop | dashboardWarm | 3 | 144 | 144 | 134.3 | 175 | 377.4 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| blocked | mobile | login | 3 | 312 | 384 | 272.6 | 313.4 | 417.8 | 0 | 0 | 2 | 97532 | 0 | 0 |
| blocked | mobile | dashboardCold | 3 | 108 | 336 | 103.8 | 129.7 | 380.1 | 0 | 0 | 2 | 97532 | 0 | 0 |
| blocked | mobile | dashboardWarm | 3 | 112 | 344 | 109.1 | 135 | 353.4 | 0 | 0 | 2 | 97532 | 0 | 0 |
| slow_1500 | desktop | login | 3 | 360 | 476 | 295.9 | 335.2 | 531.5 | 0 | 0 | 2 | 97532 | 0 | 0 |
| slow_1500 | desktop | dashboardCold | 3 | 116 | 116 | 105.6 | 128.6 | 308.9 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| slow_1500 | desktop | dashboardWarm | 3 | 152 | 152 | 134.6 | 150.5 | 389.6 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| slow_1500 | mobile | login | 3 | 300 | 364 | 107 | 275.4 | 403.2 | 0 | 0 | 2 | 97532 | 0 | 0 |
| slow_1500 | mobile | dashboardCold | 3 | 124 | 356 | 113.8 | 133.9 | 424 | 0 | 0 | 2 | 97532 | 0 | 0 |
| slow_1500 | mobile | dashboardWarm | 3 | 120 | 336 | 102.9 | 178.7 | 386.1 | 0 | 0 | 2 | 97532 | 0 | 0 |
| blackhole_6000 | desktop | login | 2 | 348.0 | 464.0 | 234.3 | 323.4 | 521.3 | 0.0000 | 0 | 2 | 97532 | 0 | 0 |
| blackhole_6000 | desktop | dashboardCold | 2 | 140.0 | 140.0 | 126.9 | 162.5 | 487.1 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| blackhole_6000 | desktop | dashboardWarm | 2 | 146.0 | 146.0 | 132.6 | 159.7 | 430.1 | 0.1916 | 0 | 2 | 97532 | 0 | 0 |
| blackhole_6000 | mobile | login | 2 | 336.0 | 396.0 | 295.9 | 338.1 | 469.5 | 0.0000 | 0 | 2 | 97532 | 0 | 0 |
| blackhole_6000 | mobile | dashboardCold | 2 | 124.0 | 348.0 | 120.0 | 154.3 | 404.6 | 0.0000 | 0 | 2 | 97532 | 0 | 0 |
| blackhole_6000 | mobile | dashboardWarm | 2 | 124.0 | 348.0 | 117.8 | 130.8 | 379.6 | 0.0000 | 0 | 2 | 97532 | 0 | 0 |
| unreachable_real | desktop | login | 1 | 280 | 396 | 225.6 | 244.3 | 450 | 0 | 0 | 2 | 97532 | 0 | 0 |

### Font request timing and payload (after, normal condition; local font path)

| Page | Viewport | n | Local WOFF2 requests | First request start ms (median) | Last request end ms (median) | Encoded body bytes | Transfer bytes (median) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| login | desktop | 3 | 2 | 131.9 | 143.6 | 97532 | 98132 |
| login | mobile | 3 | 2 | 100.7 | 109.9 | 97532 | 98132 |
| dashboardCold | desktop | 3 | 2 | 60.2 | 66 | 97532 | 98132 |
| dashboardCold | mobile | 3 | 2 | 62.5 | 70.3 | 97532 | 98132 |
| dashboardWarm | desktop | 3 | 2 | 82.6 | 83 | 97532 | 0 |
| dashboardWarm | mobile | 3 | 2 | 56.1 | 56.3 | 97532 | 0 |

All after-state font responses were HTTP 200 with `Content-Type: font/woff2` and `Content-Length` 51,796 / 45,736 B; both `document.fonts` faces reported `status: "loaded"` (`Bricolage Grotesque` weight `700 800`, `Instrument Sans` weight `400 700`). After-state external requests = 0, failed requests = 0, console errors = 0, page errors = 0 across all 66 matrix page loads plus the real-unreachable probe (67 total). Before-state: 81 raw external/failed/console events across 49 page loads; the Google Fonts stylesheet failed on every page load in every condition (blocked: `net::ERR_BLOCKED_BY_CLIENT.Inspector`; slow/blackhole/unreachable: `net::ERR_TIMED_OUT`/`net::ERR_CONNECTION_TIMED_OUT`), and each failure logged a console error. Before counts are raw events (the single blocked URL can appear twice on fresh login contexts and the warm dashboard includes its warm-up navigation); `External font-host requests` in the table counts unique URLs. The dashboard cold/warm telemetry and font request counts are from the timed document only (Resource Timing resets on the warm reload).

Note on the blocked comparison: before the fix, blocking the stylesheet left the login page on system fallbacks with zero webfont bytes, so FCP was 168 ms; after the fix, the local WOFF2 files are actually fetched and applied, so the same desktop login cell paints at a median 328 ms (normal 340 ms), still below the 500 ms target. The bounded local fetch is the expected tradeoff for rendering the brand fonts and does not scale with provider blocking/delay.

### Key comparisons (before -> after)

### Unreachable (real) - desktop login page

| Metric | Before | After |
| --- | ---: | ---: |
| FCP | 21292 | 280 |
| LCP | 21292 | 396 |
| DCL | 21244.6 | 225.6 |
| Load | 21248.4 | 244.3 |
| Usable | 21302.1 | 450 |
| Ext font-host reqs | 1 | 0 |
| Local WOFF2 reqs | 0 | 2 |
| Font bytes | 0 | 97532 |
| Failed reqs | 1 | 0 |
| Console errors | 1 | 0 |

### Blackhole 6 s - desktop login page

| Metric | Before | After |
| --- | ---: | ---: |
| FCP | 6186.0 | 348.0 |
| LCP | 6186.0 | 464.0 |
| DCL | 6141.5 | 234.3 |
| Load | 6144.5 | 323.4 |
| Usable | 6220.5 | 521.3 |
| Ext font-host reqs | 1 | 0 |
| Local WOFF2 reqs | 0 | 2 |
| Font bytes | 0 | 97532 |
| Failed reqs | 2 | 0 |
| Console errors | 2 | 0 |

### Slow 1.5 s - desktop login page

| Metric | Before | After |
| --- | ---: | ---: |
| FCP | 1688 | 360 |
| LCP | 1688 | 476 |
| DCL | 1640.9 | 295.9 |
| Load | 1642.9 | 335.2 |
| Usable | 1706.4 | 531.5 |
| Ext font-host reqs | 1 | 0 |
| Local WOFF2 reqs | 0 | 2 |
| Font bytes | 0 | 97532 |
| Failed reqs | 2 | 0 |
| Console errors | 2 | 0 |

### Blocked - desktop login page

| Metric | Before | After |
| --- | ---: | ---: |
| FCP | 168 | 328 |
| LCP | 168 | 428 |
| DCL | 122.4 | 277.8 |
| Load | 123.9 | 310.7 |
| Usable | 209.9 | 494 |
| Ext font-host reqs | 1 | 0 |
| Local WOFF2 reqs | 0 | 2 |
| Font bytes | 0 | 97532 |
| Failed reqs | 2 | 0 |
| Console errors | 2 | 0 |

### Dashboard and mobile highlights (before -> after, median)

| Condition | Viewport | Page | FCP ms | LCP ms | Usable ms | External font-host reqs | Local WOFF2 reqs | Font bytes | Console errors |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| blocked | desktop | dashboardCold | 108 -> 128 | 108 -> 128 | 249.8 -> 478.7 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 1 -> 0 |
| blocked | desktop | dashboardWarm | 108 -> 144 | 108 -> 144 | 255.2 -> 377.4 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 2 -> 0 |
| blocked | mobile | login | 164 -> 312 | n/r -> 384 | 168.9 -> 417.8 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 2 -> 0 |
| blocked | mobile | dashboardCold | 104 -> 108 | 248 -> 336 | 340.8 -> 380.1 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 1 -> 0 |
| blocked | mobile | dashboardWarm | 76 -> 112 | 204 -> 344 | 214.9 -> 353.4 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 2 -> 0 |
| blackhole_6000 | desktop | dashboardCold | 6098.0 -> 140.0 | 6098.0 -> 140.0 | 6350.3 -> 487.1 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 1 -> 0 |
| blackhole_6000 | mobile | login | 6166.0 -> 336.0 | n/r -> 396.0 | 6189.1 -> 469.5 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 2 -> 0 |
| slow_1500 | desktop | dashboardCold | 1592 -> 116 | 1592 -> 116 | 1724.3 -> 308.9 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 1 -> 0 |
| slow_1500 | mobile | dashboardWarm | 1592 -> 120 | 1728 -> 336 | 1718 -> 386.1 | 1 -> 0 | 0 -> 2 | 0 -> 97532 | 2 -> 0 |

### Acceptance checks

| Criterion | Target | Measured after | Result |
| --- | --- | --- | --- |
| Fonts unreachable: login page FCP | <= 500 ms (Phase 0 item 1); <= 1.0 s (section 13.1) | 360 ms worst login FCP median across all conditions/viewports (normal 340 ms; real unreachable 280 ms) | PASS (median) |
| Fonts unreachable: login -> usable | not explicitly gated; no provider-induced delay | usable at 531.5 ms max login median across all conditions/viewports (normal 531.2 ms; real unreachable 450 ms) | PASS (median) |
| Login-to-card and reload unaffected by font host | condition-independent within noise | blocked vs slow_1500 vs blackhole_6000 medians within normal run-to-run variation; zero external requests in all conditions | PASS (local) |
| Remaining external font requests | 0 | 0 across all runs and S8 Playwright spec | PASS |
| Font payload | fonts served locally | 2 WOFF2 files, 97,532 B encoded, same local path in every condition | PASS |
| Regression | existing behavior/design preserved | S1-S7 pass, Django suite pass (see section 8) | PASS (local tests) |

### Layout shift attribution

- Login pages: CLS 0 in both before and after; zero `layout-shift` entries.
- Dashboard: total CLS was 0.1939 before (with web fonts blocked and no webfont painted) and 0.1916 after, i.e. unchanged. Layout-shift source attribution after the change shows all 41 desktop dashboard shifts (96.8-412.8 ms across cold/warm and conditions) occurred after both local fonts had finished loading in the same run (latest font end 58.4-237.9 ms per run; cell medians in the font timing table are 56-144 ms). Sources were `#board-scroll`, `.board-toolbar`, `#board-title`, `.toolbar-right`, `#filter-count-done`, and `#palette-hint-btn` as the app populates board data. Mobile dashboard CLS is 0 and login CLS is 0. No shift occurred during the `@font-face` swap window and no font-swap-attributed shift was detected. This existing dashboard content-render shift is outside P0 scope and was not introduced by the font change.
- Caveat: attribution is based on shift timing/source elements from the Layout Instability API, not a pixel-diff video; see section 9.

## 8. Tests and Verification

All commands below were run locally on Windows with Python 3.14 / Django 6.1.4, Node v24.16.0, Microsoft Edge 146 headless.

- `python manage.py check` -> `System check identified no issues (0 silenced).`
- `python manage.py test tasks.tests_fonts --verbosity=2` -> `Ran 8 tests ... OK` (WOFF2 magic/size, OFL files, local `@font-face` declarations, preserved variables/fallbacks, no external provider references in templates/CSS/prototype, base template preconnect removal, rendered login page local CSS only, `collectstatic` manifest rewriting).
- Full `python manage.py test` (split by module across parallel workers with `CI=true` and unique SQLite URLs because the single-process SQLite run exceeded the 10-minute command window) -> 238 tests pass, 0 failures (`tasks.tests` 92, `tasks.tests_avatars` 21, `tasks.tests_board_colors` 13, `tasks.tests_card_covers` 12, `tasks.tests_column_colors` 18, `tasks.tests_community` 11, `tasks.tests_fonts` 8, `tasks.tests_gates` 32, `tasks.tests_layer2` 19, `tasks.tests_layer4` 8, `tasks.tests_layer5` 4); longest module 471.7 s.
- `npm run test:e2e` -> all suites pass:
  - `S1_FOCUS PASS (3/3)`
  - `S2_PIN PASS (10/10)`
  - `S3_IDENTITY PASS (8/8)`
  - `S4_DND PASS (5/5)`
  - `S5_REVOCATION PASS (5/5)`
  - `S6_COPY PASS (3/3)`
  - `S7_PRESET PASS (7/7)`
  - `S8_FONTS PASS (35/35)` (desktop/mobile login/dashboard, hermetic context with all non-local requests aborted, only local WOFF2, both families loaded, 200 `font/woff2`, zero external/failed/console/page errors, theme toggle, mobile overflow)
  - `E2E_HARNESS PASS (exit 0)`
- `npm run build` -> esbuild produced `static/js/app.js` (222.1 kb) with no TS/JS source changes.
- `node --check tests-e2e/fonts-perf.mjs` and `node --check tests-e2e/s8-fonts.spec.mjs`, `python -m py_compile tasks/tests_fonts.py` -> syntax OK. `vercel.json` parses as valid JSON.
- Production static pipeline check: `collectstatic` with `DEBUG=False` and `whitenoise.storage.CompressedManifestStaticFilesStorage` copied 153 files, post-processed 455, emitted hashed CSS/font URLs (see section 5), hashed WOFF2 files starting with `wOF2`, and left asset content intact.
- Blocked-font proof: S8 runs every page with `context.route('**/*')` aborting every non-local HTTP(S) request (the same hermetic posture as the e2e harness), and still loads both webfonts from `127.0.0.1/static/fonts/...` with `document.fonts` `loaded`; the benchmark's blocked/slow/blackhole and real-unreachable conditions independently confirm zero external font requests and sub-500 ms median FCP. This proves the runtime no longer depends on any external font host.

## 9. Limitations, Unknowns, and NOT VERIFIED Items

- **NOT DEPLOYED / production behavior NOT VERIFIED:** this work was not deployed to Vercel. Production CDN headers for `/static/fonts/(.*)`, production MIME type, browser caching across deploys, and real-user latency were not measured. The local production-storage `collectstatic` output and MIME checks are the closest available evidence.
- **Google Fonts reachable-path comparison BLOCKED / NOT VERIFIED:** direct connections to `fonts.googleapis.com` and `fonts.gstatic.com` time out from this environment, so the exact Google-served WOFF2 bytes/request count/timing for a reachable provider could not be measured. Only the blocked/slow/timeout failure mode and the self-hosted path are measured; the Google CDN payload is not estimated.
- **Production baseline numbers:** the ~21 s production probe in `performance-regression-report.md` is historical reference from the baseline report; no new production probe was run (deployment is out of scope).
- **Test environment:** Django tests ran with SQLite locally (CI uses PostgreSQL per workflow); the full suite was run per module in parallel because a single-process run exceeded the 600 s tool window, not because of a test failure.
- **Layout shift attribution:** no pixel/video capture of the font swap was recorded; font-related CLS=0 is concluded from total CLS parity (0.1916 after vs 0.1939 before) and layout-shift source/timing attribution.
- **Visual pixel-diff:** no before/after screenshot pixel diff was performed. CSS tokens, type scale, and layout rules were not changed; computed font families, `document.fonts` loaded states, theme toggle, mobile overflow, and S1-S8 functional checks passed.
- **Subset coverage:** WOFF2 files cover Latin + Latin Extended (matching Google's latin/latin-ext ranges) but not Vietnamese. Shipped locales are covered; any Vietnamese or other unsupported scripts fall back to the existing system stack. `Instrument Sans` axis ends at 700; the single `.mark::before` weight 800 declaration resolves to the 700 master (same class of nearest-weight behavior as before, when only 400/600 faces were served by Google).
- **No preload:** fonts are discovered via `theme.css`; no `<link rel="preload">` was added. Measured local start/end times show this is not a P0 bottleneck; production network timing is untested.
- **Service worker cache version:** left at `todo-shell-v14`; existing hashed-asset handling covers new WOFF2 hashes. No cache-version bump was needed or made.
- **Prototype:** `prototype/board.html`/`board.css` are excluded from the Vercel function and Django serving; updated only for consistency and covered by the no-external-font test.
- **`package.json` / working tree:** a pre-existing uncommitted `"dev"` script edit and untracked `.unslop-anything/`, `db.sqlite3-shm`, `db.sqlite3-wal` were present before this task and are not part of this change or commit.

## 10. Deployment Recommendation

Ready for normal release review and deployment (not performed here). When released:

1. Confirm the build runs `npm ci && npm run build && python manage.py collectstatic --noinput && ...` and that `staticfiles/fonts/*` hashed WOFF2 files and `staticfiles/staticfiles.json` are produced (verified locally).
2. Smoke-test a preview/staging deployment: check `/static/css/<hashed>.css` references hashed font URLs, `/static/fonts/<hashed>.woff2` returns HTTP 200 `Content-Type: font/woff2` with `Cache-Control: public, max-age=31536000, immutable`, and login/dashboard have zero requests to `fonts.googleapis.com`/`fonts.gstatic.com` and no console errors.
3. Re-run the controlled benchmark in an environment where Google Fonts is unreachable (or with a network block) against production to confirm the failure mode stays eliminated; then re-measure with normal network to record real-user font transfer.

No deployment, release, or Vercel promotion was performed by this task.
