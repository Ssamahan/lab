# Visual quality audit — baseline

**Status:** completed before implementation changes.
**Baseline:** 8 screens × 2 themes × 3 widths (360, 412, 1280px); 64 JPEG captures are retained under `before/` (16 earlier desktop captures in `before/desktop/`, and the current matrix in `before/{360,412,1280}/`; `1280/` duplicates the earlier desktop widths). The preview-only notice was hidden in the current matrix so it would not obscure the UI.
**State:** offline visitor/sample data, dated 20 October 2026; no patient data. Scores are visual-only, subjective out of 10, and weight hierarchy, responsive behavior, density, data truthfulness, provenance, and accessibility. They do not rate product correctness.

## Rule key

- **U1 — Teal lead:** keep teal as the primary product/action accent; use other colors for semantic status, not as a competing brand accent.
- **U2 — Calm hierarchy:** Claude-like restraint; one clear focal point, clear headings/actions, minimal decorative competition.
- **U3 — Honest data:** missing/unknown is not a measured zero; charts and summaries must not imply observations that are absent.
- **U4 — No empty blocks:** an empty state should explain the absence compactly and, where useful, show the next step; do not reserve a full chart's height for “No data.”
- **U5 — Traceable data:** label source, coverage, or freshness beside the number/chart it qualifies.
- **U6 — Density 9:** keep operationally useful information compact without shrinking text to illegibility.
- **U7 — Responsive/accessibility:** reflow at 360/412px, avoid clipped controls/content, preserve visible focus and readable contrast.
- **U8 — Variance 2 / Motion 2:** limited ornament and restrained motion.

## Screen scores and five rule-linked findings each

### Sign-in — **8.4/10**
1. **P1 · U1:** The sign-in CTA and brand mark are blue while the application uses teal; the split palette is especially obvious in the dark theme.
2. **P2 · U7:** A 3px accent outline on the initially focused username field dominates the form. Keep a visible keyboard focus indicator, but reduce its visual weight.
3. **P2 · U2:** On desktop the assurance panel competes with the sign-in card through similar border, radius, and contrast; the form should remain the clear focal point.
4. **P3 · U6:** At phone widths the entire audit/offline/no-invented-numbers assurance panel is hidden. A short assurance cue could retain trust without adding a second card.
5. **P3 · U7:** The mobile help paragraph wraps to several lines below the primary action; preserve its readable line length and avoid letting future help copy push the sign-in action down.

### Command Center — **7.3/10**
1. **P1 · U4:** “Turnaround by test category” reserves a 180px chart well for a single “No data” label, including at phone widths.
2. **P2 · U6:** The dashboard is a very long single-column stack on phones; several secondary notes and status summaries extend the scroll without changing priority.
3. **P2 · U7:** The priority worklist compresses six table columns into a phone-width card; the scroll affordance and column context are not prominent enough.
4. **P3 · U5:** Freshness/source details are present but visually subordinate to headline values, so the “counts from recorded records only” caveat is easy to miss.
5. **P3 · U2:** Numerous small status chips compete for attention in the first viewport; keep urgent red/amber signals distinct and let routine links recede.

### Monthly reports — **6.7/10**
1. **P1 · U4:** Four empty analysis charts each keep a 180px plotting area for “No data”; this adds substantial dead space to the phone-length report.
2. **P1 · U3:** The transfusion-rate ring displays 0% when no packs were received; a missing denominator should read as unavailable, not zero.
3. **P2 · U6:** Four top-line KPI cards become a single long stack on phones before the return form begins.
4. **P2 · U5:** Workbook/device coverage and month-source details are much smaller and quieter than the report values they qualify.
5. **P3 · U7:** The month-window chips form a horizontal scroller; at 360px, later periods are off-screen and the strip gives only a subtle cue that it scrolls.

### Quality & compliance — **6.3/10**
1. **P1 · U3:** TAT compliance and rejection rate render as 0.0% when no qualifying result/rejection is recorded; both are unknown, not observed zeroes.
2. **P1 · U3:** The same missing TAT state is drawn as a flat-zero sparkline and a 0% ring, reinforcing a false measurement in two places.
3. **P1 · U4:** The document-control card shows an empty table header without a compact “no registered SOPs” state.
4. **P2 · U6:** The three KPI cards stack vertically at 360/412px and push the trend and incident summary lower than necessary.
5. **P3 · U5:** The long caveat beneath the trend is low-emphasis relative to the plotted scores; the missing-month rule should remain legible beside the chart.

### Equipment & facilities — **7.3/10**
1. **P1 · U3:** Supplier response is shown as 0.0h when no response observations exist; the note says no supplier emails are logged, so the headline should be unavailable.
2. **P2 · U6:** Four top-level metrics stack one per row at phone widths although they are short enough to form a compact two-by-two group.
3. **P2 · U2:** The initial screen gives nearly equal weight to four KPIs, four controls, tabs, and the fleet list; preserve a clear path from urgent status to asset detail.
4. **P3 · U5:** Summary uptime/maintenance values are not consistently paired with a visible observation window/source cue; the asset cards carry more context than the headline band.
5. **P3 · U7:** The analyser cards remain readable on mobile, but their next-PM and serial/manufacturer metadata are tiny and easy to scan past.

### PBF evaluation — **6.4/10**
1. **P1 · U3:** District average and leading-centre KPIs show 0% when no scorecard is complete; these values should be unavailable, not zero.
2. **P1 · U4:** The quarterly index and trend each reserve 180px for an empty-state sentence.
3. **P2 · U6:** Four KPI cards stack on phones; a two-by-two compact layout would preserve the orientation metrics while shortening the initial scroll.
4. **P2 · U2:** The first view mixes scoring explanation, index, trend, recovery/schedule controls, heatmap, and question bank; section hierarchy is unusually dense for one route.
5. **P3 · U5:** Coverage and “marks pending” are explained, but the empty index could tie the missing scorecard state more directly to the “Record visit” action.

### Training roster — **6.9/10**
1. **P1 · U7:** At 412px the FIFO card title is squeezed to about 88px beside two actions (72px tall); the heading and controls need a phone-specific stack.
2. **P1 · U6:** Fixed-width meter/date columns force staff details into narrow wraps; some FIFO rows reach 148px at 412px, obscuring the queue comparison.
3. **P2 · U6:** Four KPI cards stack at phone widths despite short values that can share a two-by-two grid.
4. **P2 · U2:** The long rotation explanation appears before the queue; its weight delays the first staff entry and the “next” person.
5. **P3 · U5:** The footer says the starting order is confirmed as of 11 November 2026 while the captured page date is 20 October 2026; this provenance/date conflict needs a data-owner check, not a visual rewrite.

### Working plan — **6.7/10**
1. **P1 · U7:** The “Rest owed after nights” table remains 581px wide at phone widths; its dates wrap into a narrow column, making rows 253–289px tall. Reflow it as labeled mobile records.
2. **P2 · U6:** The month grid is necessarily wide, but the swipe hint is small and the first view exposes only a few day columns at 360px.
3. **P2 · U2:** Coverage, balance, and rest-owed summaries compete for attention after the schedule; reinforce the under-covered-day state as the primary exception.
4. **P3 · U5:** The official/transcribed-plan provenance and coverage caveat sit in small footer text after the grid rather than beside the status.
5. **P3 · U1:** Some non-status highlights retain gold while the surrounding action system is teal; keep semantic/status gold distinct from the product accent.

## First-pass priorities

The first implementation pass should stay visual-only and small: unify sign-in teal/focus styling; render missing KPIs and denominator-less rates as unavailable; compact no-data chart wells; give mobile KPI groups a denser grid; reflow the FIFO header/rows and rest-owed records; and add an honest empty document-control state. Keep the training date conflict flagged for confirmation rather than changing its source data.

**Reference limitation:** the supplied Claude artifact at `https://claude.ai/artifact/J9FjDimyNRZCW3qRN75g2q` requires sign-in, so its design direction has not been inspected. A screenshot/export or public link is needed to compare against it.

## Saved visual evidence and verification status

- The existing `.cache/vqp-final/` set contains 48 screenshots (eight routes × two themes × three widths). Its saved `matrix-report.json` records 42 visitor route/viewport checks and zero listed issues, overflow flags, toasts, or blocked requests. Representative phone captures, desktop captures, login states, command-center states, and the contact sheet were reviewed.
- These images and the JSON are retained **saved artifacts, not a fresh capture matrix from this continuation**. The set contains fixture dates (including Wednesday 9 December 2026), and filesystem timestamps do not establish the current date or capture chronology. Treat displayed dates and saved image state as fixture/history, not evidence of current live data. The browser suite was run fresh separately.
- The current Chromium suite passed after `browser-mobile-roster-training219.js` was registered. It includes 390px/1440px operational-page checks, mobile roster/training checks at 320/390/700px, signed-out route checks, and the protected report view. The mobile test also exercises the rest-owed-after-nights table reflow.
- Fresh report regressions cover missing reports, recorded-zero and partial blood fields, closing balances, absent qualitative denominators, negative-only rows, explicit zero positives, and unfilled examination rows. Missing figures remain unavailable; recorded zeroes remain zero.
- PBF’s “Marks pending” count counts incomplete recorded visits, not unvisited centres. The read-only visitor route is checked not to run the baseline write migration or contact the retired anonymous read path.
- The saved audit noted source date `2026-11-11` against a 20 October 2026 screen reference and showed “Date check · confirm with data owner.” That was a period-specific historical flag, not a claim about whether the date is currently future or past. The UI leaves the source date/order unchanged pending data-owner confirmation.
- Fresh checks on the current branch passed: `npm --prefix harness test` (full suite), `npm --prefix harness run test:browser`, `npm --prefix harness run lint`, `npm --prefix harness run typecheck`, and `git diff --check`. `report-live175` is 27/27 and `pbf-layout177` is 6/6 in the current harness.
- Android wrapper policy/lifecycle assertions and `bash -n android-app/tests/emulator-smoke.sh` pass statically. A local Android APK build and emulator run were not performed because `java`, `gradle`, and `adb` are not installed in this environment.
