# Data interpretation notes (initial, source-backed)

This is a partial presentation dictionary, not a replacement for domain-owner-approved definitions. Source files remain authoritative for current behavior.

## Date and roster conventions

- `LSU.dow(iso)` in `assets/js/core/utils.js` returns Monday as `0`; `S.weekStart(iso)` in `assets/js/core/store.js` subtracts this offset and `S.weekDates(start)` returns seven dates.
- Existing roster tests characterize Monday-start weeks. New working-plan week projections call `S.weekStart`, not a separate hard-coded weekday calculation.
- Existing shift definitions in `store.js` include Day `08:00–17:00`, Night `17:00–08:00 next day`, and combined Day+Night definitions. No shift times were changed here.

## Working-plan presentation

- Coverage view reads `coverage(p)` and `required(iso)` in `assets/js/modules/roster.js`; summary cards remain scoped to the full saved plan even when grid dates are filtered.
- Working-plan views keep saved-plan indices for rows/dates and do not change allocation or generator input/output.
- My shifts requires `LS.auth.user.staffId`; BFF `mapServerUser` currently omits this field. No display-name or username inference is made.
- Version comparison operates on saved `primary` and `versions` snapshots. No missing author/revision/approval timestamps are synthesized.

## PBF scorecard display

- `visitMarks(visit)` derives a sheet from saved `qids`, or for older entries from answer keys that actually carry marks; it uses stored question maxima where available. `visitTotal` returns a score only for a complete countable sheet. `total(row)` and score ordering use the existing functions.
- `stats()` currently counts `pending = centres - centres with a complete scorecard`; this includes both centres with no visit and incomplete recorded visits. The UI now labels that count “Centres without a complete scorecard,” instead of implying it counts only visits awaiting marks. Calculation unchanged.
- A legacy visit with no markable sheet does not establish how many questionnaire items were present at that historic visit. Its question count, completeness percentage and index are now displayed as unavailable; current questions are not represented as historical blanks. No score is inferred or backfilled.
- When no score exists, score-dependent KPI cells display an em dash; numerical counts of centres remain numbers. No weighting, denominator, threshold, rounding or ranking logic changed.
- The PBF visit schema does not contain the separate register-reconciliation, stock-card-audit, staff-interview or district-sign-off evidence that the old detail timeline implied. The UI now states that verification evidence is not stored per visit; it does not infer findings/dates from `submitted`. A domain owner must approve any future evidence model.

## CSV safety

- `U.csvCell` treats string values beginning (after control/leading whitespace) with `=`, `+`, `-` or `@` as text and prefixes an apostrophe before normal CSV quoting. Non-string number values and XLSX formulas are not altered.
- `harness/csv-formula-safety.js` confirms formula-leading text, ordinary quoting and numeric negative values. The test intentionally preserves numeric `-7` while guarding text `"-7"`.
- Synthetic browser QA generated monthly and weekly previews/PDFs/XLSX and exercised 28/29/30/31-day months plus a 38-day cross-year plan. Nine selected workbook comparison paths and the parsed weekly/monthly PDF facts match their synthetic inputs; exact Monday keys `2026-10-19` and `2026-10-26` cover the normal and Oct/Nov boundary weeks. This is not a full official-template audit: verify remaining workbook formulas and print output against owner-approved use cases before release. CSV safety does not change source report values or XLSX formula handling.

## Not yet mapped

Stock expiry/availability, samples rejection/TAT, EQA/PT aggregate scopes, equipment availability/uptime, training finance linkage, leave fiscal-year charging and monthly-report reconciliation still require source mapping and tests. No metric from these areas was normalized in this checkpoint.
