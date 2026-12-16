# Performance follow-up — bundle split and late CSS (v6.9.211 branch work)

> **Historical benchmark.** The measurements and test status below describe the v6.9.211
> branch work, not a fresh performance run on the current branch. The current-branch
> verification status is recorded at the end of this note.

Measured with Lighthouse 12 (mobile, default slow-4G throttling) against the local static
server on :8000 — **no compression on that server**, so LCP is dominated by raw transfer
sizes and is the same before and after; the CDN compresses in production. Each row is the
median of alternating runs (3 for the console, 2 for the sign-in page) on the same machine.

| Page (mobile 360) | Before | After | Render-blocking est. | Unused JS est. | CLS | A11y / BP |
|---|---|---|---|---|---|---|
| Sign-in `#/login` (signed out) | 68.5 | **71.5** | 2,630 → 1,250 ms | 352 → 271 KiB | 0 | 100 / 96 |
| Command Center `#/dash` (signed in) | 60 | **69** | 3,560 → 1,210 ms | 488 → 406 KiB | 0.033–0.096 → 0.033 | 100 / 96 |

Best Practices 96 is the harness-induced `errors-in-console` audit (external hosts are
blocked locally); nothing else fails.

## What changed

1. **The splash got its own stylesheet** (`assets/css/splash.css`, 4 KB). The 31 boot-splash
   rules left `modules.css` (103 KB raw), so the first screen no longer waits for the console.
2. **The console surfaces are requested after the first paint** (`assets/js/core/css-late.js`):
   `modules.css` and `command-center.css` are inserted where they used to stand in `<head>`
   (same cascade order, same `?v=`), but without blocking the splash, the sign-in page or the
   public overview. The signed-in console is drawn only once both are applied
   (`window.LS_cssReady` → `shell.afterAuth`); the splash stays up until then; a sheet that
   never arrives leaves boot.js's recovery panel in charge instead of an unstyled console.
   Unlike the 6.9.134 attempt, nothing is "swapped in" later — the links are ordinary
   stylesheets that apply when they land, and `shell.afterAuth` requests them itself if the
   loader did not run.
3. **Every core script is `defer`** (same order, 22 files). The HTML, splash and sign-in
   form are parsed and painted before any script executes.
4. **The export engine (`sheets.js`, 91 KB raw / 31 KB gz) is on demand again** through the
   existing `SH.ensureCore('sheets')`: `roster.js` resolves it at the point of print/export
   (weekly/monthly sheet, PNG/PDF/XLSX, print), `report.js` on "Export the return";
   `training.js` already did. No screen reads `LS.sheets` as it executes any more. The file
   stays in the service-worker precache, so exports still work offline (verified).
5. Service worker: behaviour unchanged; only `splash.css` added to the CORE precache list.

## Verified

- `harness/browser-late-css.js` (new, in CI): with `modules.css` held back the console is not
  drawn and the splash stays; once it lands the console is drawn with the sheet applied; the
  working-plan sheet and the report export fetch the engine on tap; the sign-in page is
  styled (48px button) with the console sheets still late.
- Offline with the service worker: `#/dash` styled from cache, `#/roster` sheet view draws,
  `sheets.js` served from the precache.
- Full jsdom harness list and the CI browser suites: no new failures (the 10 pre-existing
  local failures are unchanged: design174, roster-off-runs200, roster-holidays201,
  roster-coverage202, second-call204, roster-compact205, perf109 (4 SW/size bounds),
  history85, reach91, load95).
- ESLint clean on the configured set plus `css-late.js`, `boot.js`, `landing.js`.

## What is left on the table

- `store.js` (222 KB raw / 73 KB gz), `sync.js` (99 KB / 31 KB) and `shell.js` (75 KB / 24 KB)
  are still in the first load: they are the register, the sync loop and the shell, used on
  every screen. Splitting them touches data/sync logic, which this work was told not to.
- LCP on the throttled local server is ~9.7 s before and after: it is the raw 699 KB of core
  JS plus the HTML on slow 4G without compression. In production the CDN compresses
  (`store.js` 73 KB gz), so the real-world gain from removing `sheets.js` and the blocking CSS
  is larger than the local LCP shows.

## Current-branch recheck

- The Lighthouse figures above have not been regenerated on this branch; treat them as historical measurements, not a current performance claim.
- The older “10 pre-existing local failures” list records the state of the v6.9.211 test run. On the current branch, `npm --prefix harness test`, `npm --prefix harness run test:browser`, `npm --prefix harness run lint`, and `npm --prefix harness run typecheck` all pass.
- No current Lighthouse comparison or Android APK/emulator run was performed. The local Android wrapper check is static only because Java, Gradle, and `adb` are absent.
