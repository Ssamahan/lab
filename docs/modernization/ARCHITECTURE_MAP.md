# Architecture map (repository inspection)

**Scope:** source/config inspection of the connected repository only. This is not confirmation of a live deployment or production configuration.

## Application shape

- Static single-page application implemented as native JavaScript IIFEs; no wholesale framework rewrite is warranted.
- `index.html` loads the core shell; `assets/js/core/shell.js` resolves hash routes (`#/module?...`), maps module IDs to lazy-loaded files under `assets/js/modules/`, applies local route gates and paints shared chrome.
- Styling is split across `assets/css/tokens.css`, `app.css`, `modules.css` and other named stylesheets. The established Ink/Porcelain themes and institutional typography/colors are retained.
- `assets/js/core/store.js` owns local-first application data, domain helpers and much of the business behavior. Modules call this shared store; the roster UI and scheduling logic are consequently coupled. Keep UI changes at the presentation boundary.
- `assets/js/core/ui.js` contains shared cards, stats, modals, drawers, tables, toasts and count animation. `charts.js` and lazily loaded `sheets.js` support visualization and document export.
- Service worker `sw.js` has versioned shell/runtime caches, route-module assets, navigation fallback and opt-in post-load warming. Its activation preserves older caches; do not clear them to resolve a version issue without a migration plan.

## Route inventory

`assets/js/core/shell.js` currently maps 17 routes: Command Center (`dash`), Referred Samples (`samples`), Stock & Supplies (`stock`), Monthly Reports (`reports`), Blood Transfusion (`transfusion`), Training Roster (`training`), Training Revenue (`revenue`), Working Plan (`roster`), Leave & Timeline (`leave`), EQA/PT (`eqa`), PBF (`pbf`), Quality & Compliance (`quality`), Equipment (`equipment`), Staff & Settings (`staff`), Security Center (`security`), Design System (`design`) and Premium Roadmap (`roadmap`). Several routes have existing local UI gates; those are not server authorization.

## Data and synchronization boundaries

- Register storage is localStorage-first/offline-first (`assets/js/core/store.js`, key `labSystems.v1`); pending-change state is separate. Restore points use IndexedDB where available, with compatibility behavior in the store.
- Patient-name handling has a dedicated local namespace (`labSystems.names.v1`) and a `private-names.js` adapter. The BFF deployment guide says private-name sync remains disabled/deferred; no migration was performed.
- Ordinary sync is implemented in `assets/js/core/sync.js`. The repository contains an optional server-backed auth/register path: `auth-adapter.js`, `bff-client.js`, `workers/lab/src.mjs`, `supabase/functions/lab-auth/`, `supabase/` SQL, and `wrangler.jsonc`.
- BFF client requests are allowlisted to register reads/writes and the documented report-month read, send the opaque cookie, and do not forward a browser `Authorization` header. Worker API routes are explicitly allowlisted and origin checked. These source properties do not establish that the live service is deployed or that all Supabase policies are safe.
- `auth-adapter.js` maps a BFF identity to username/name/role only; it intentionally does not inherit device-local user IDs or `staffId`. Thus staff-specific presentation cannot safely be inferred for BFF accounts without an approved trusted identity mapping.

## Deployment paths

- GitHub Pages app root `/lab/` redirects to `https://lab.smhnklvn.workers.dev/` to keep the BFF session same-site. `reset.html` remains on Pages for local recovery/export; `?local-export=1` routes there.
- Cloudflare Worker serves generated static assets from `.worker-assets/` and handles `/api/lab-auth/*`; the Worker is configured with `run_worker_first: true`. `npm run build` generates version metadata and the Worker asset copy.
- The Pages base path is `/lab/`; the Worker app root is `/`. Redirect tests exist in `harness/github-pages-redirect.js`.
- Current package/build version observed in source is `6.9.270`; the modernization milestone name does not authorize release identifier changes.

## Testing and CI

- The registered jsdom suite is in `harness/`, using `harness/env.js`; npm scripts include tests, lint, typecheck and existing browser tests. `harness/browser-modernization-qa.cjs` is an additional Playwright check using local headless Chromium 133.
- Synthetic-only browser evidence completed 342 route/viewport measurements, produced 45 screenshots and scanned 13 selected states with axe 4.14.1; the report is `browser-qa-results.json`. It found no document-level overflow in measured viewports and no protected-state deltas, but axe recorded contrast/name/table/focus/role findings. This is not physical-device, Lighthouse, screen-reader, WCAG or production certification; true browser zoom was not achieved.
- GitHub workflows are in `.github/workflows/`. This checkpoint runs the browser harness locally; it does not establish CI coverage or live deployment behavior.
- Keep seed data out of new fixtures. Added tests use synthetic names/IDs and do not call production services.

## Trust-boundary cautions

- Local role checks, local audit/history records, local storage and client-side settings are not trusted server controls.
- `index.html` contains a CSP meta policy and `_headers` contains path-specific hosting rules; Worker API response headers and host behavior need separate deployment verification. Do not claim a header is active on a host solely because it exists in a source file.
- No live endpoint, database policy, deployed version, data residency or production record state was queried for this checkpoint.
