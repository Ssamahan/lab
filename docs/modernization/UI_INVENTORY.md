# UI inventory and modernization coverage

## Shared shell

- Route metadata in `assets/js/core/shell.js` provides titles, aliases, section grouping and existing permission-gated destinations.
- Desktop rail groups routes by section; mobile bottom navigation is an existing five-destination bar plus More. More groups and searches static route metadata and omits the primary shortcuts. No module route was removed.
- Command palette is explicitly a module/action search; record searches remain inside modules. Recent storage key `labSystems.navRecent.v1` contains route IDs only.
- Palette supports combobox/listbox ARIA, active-descendant updates, ArrowUp/Down, Home/End and Enter; Escape or Tab closes the modal and returns focus to its trigger. The browser harness verified Escape and focus return on both a desktop and native mobile viewport using synthetic sessions.
- The JSON register export action is listed only when the existing `export` permission is present; a confirmation explains unencrypted format and exclusions before the download.
- English, French and Kinyarwanda nav-section labels were added to `assets/js/core/i18n.js`.

## Working plan (`assets/js/modules/roster.js`)

- Read-only projections: full, calendar month, Monday-start week, day, linked My shifts, coverage exceptions and selected staff.
- Month bands, month boundaries, date context, today/selected-date styling, sticky labels/headers, scroll hint, row/column focus, keyboard grid movement and accessible cell labels.
- Existing cell clicks still call the established shift picker/validation path. Filter changes themselves do not edit or generate schedules.
- Existing complete-plan coverage/balance cards stay clearly labeled. History compare is a read-only modal; restore remains a separate existing action.
- Responsive styles are in `assets/css/modules.css`; browser review exercised phone, tablet, desktop, landscape and desktop-site emulation across 342 route/viewport cases. Zero document-level overflow was reported at phone widths after fixing leave-plan summary wrapping. Ctrl-plus zoom did not change Chromium scale; responsive CSS-width equivalents are reported separately, not as zoom.
- Weekly and monthly previews are tested in named modal dialogs with Escape dismissal and focus return. The weekly SVG fits the preview width. Nine selected workbook comparisons (including weekly, October UI/direct, month-length and cross-year cases) and parsed weekly/monthly PDF checks have zero mismatches; saved working-plan data remains unchanged. Weekly fixtures use exact Monday keys `2026-10-19` and `2026-10-26`; the Oct/Nov boundary reads both plans without a Sunday fallback. This is synthetic parity, not institutional template approval.
- Shared `UI.th` now sets `scope="col"`; the referred-sample tables, leave plan book and weekly roster headers were also annotated. This is a targeted semantic improvement, not a complete table audit.

## Leave (`assets/js/modules/leave.js`)

- Browser review reproduced 364px document width on 320px and 360px viewports: the plan-book summary row of pills plus “Add leave plan” was a non-wrapping flex row. Adding the existing `.wrap` utility to that summary row fixes both sizes without changing leave calculations or persisted data.
- The plan-book table now labels column headers; synthetic desktop and 320px smoke checks find no unnamed visible buttons or inputs. No entitlement, fiscal-year charging, leave approval, or roster-overlay rules were changed.

## PBF (`assets/js/modules/pbf.js`)

- Existing no-visit group, pending-visit state and complete-scorecard views remain.
- Incomplete score-dependent KPI values use an unavailable state instead of fabricated zero scores.
- Visits without a countable saved sheet avoid 0/0, 0% marked and false “questions added since” copy; current questions are not listed as if historically evaluated.
- Visit detail explicitly says separate register/stock/interview/sign-off verification evidence is not stored. No verification dates, findings or approval are derived from `submitted`.
- Synthetic PBF harness covers the unavailable and complete-score states, rejects the former date-derived verification timeline and verifies no visit mutation.

## Browser smoke and remaining coverage

- The browser run captured the operational route set at desktop widths and a 13-size responsive matrix, plus native-mobile and desktop-site emulation. Selected screenshots are in `visual-evidence/`; the full per-route measurements are in `browser-qa-results.json`.
- Six smoke states (leave desktop/mobile, samples, mobile command center, weekly preview, monthly preview) reported no unnamed visible buttons or inputs. The More drawer and print previews have accessible names; Escape/focus return were checked for palette, More, weekly and monthly surfaces.
- Axe 4.14.1 ran on 13 selected states and reported repeated color-contrast and accessible-name mismatches, six empty table-header instances, three non-focusable scroll regions and one role issue; repeated shell elements appear in multiple scans, so these are node reports rather than unique-defect counts. A secondary command-center table and one auxiliary monthly-plan table still lack scoped column headers. Screen-reader/full keyboard review and WCAG 2.2 AA certification remain outstanding; full findings are in `visual-evidence/browser-qa-results.json`.

The route screenshot pass is not an individual workflow/domain review. The training screenshot is not baseline proof: its synthetic completed session uses `certificate: true`, which the renderer does not interpret as `certificateGiven` or certificate text, so its certified-session KPI is zero. Samples, stock, reports, transfusion, revenue, EQA/PT, quality, equipment, staff/settings and Security Center still need module-specific source, workflow, privacy and export review. No empty navigation route was added.
