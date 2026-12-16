# DG laboratory trend — source cross-check

**Scope:** June–November 2025/2026 source tabs.
**Source:** `google_drive/Laboratory Monthly Reports.xlsx` (read-only). Both analysis workbooks were checked: `DG_Laboratory_Trend_2025_2026.xlsx` and `Preliminary_2025_2026_test_comparison.xlsx`.

## Period handling

This check compares the June–November figures **as supplied**; it does not infer currentness or completeness from the environment date. The `Oct 26` and `Nov 26` tabs both show `1 November 2026` in “Date of sent” (`B20`). That is plausible for the October report but is before the end of November for the November tab, so confirm the November tab’s reporting status with the data owner before relying on it as a finalized month.

The analysis workbooks retain the supplied June–November tables and provisional July–November ranking. Their summary now describes those source-reported figures without excluding months based on an unverified cutoff. The comparisons below are arithmetic checks of the values present in the source workbook, not validation against the underlying laboratory registers.

## Monthly totals (source `AP28`)

Every June–November 2025/2026 value below matches the corresponding month in **both** analysis workbooks. The workbook’s `AP28` is the source-stated “Total tests conducted in the laboratory”; this confirms transcription, not the underlying register counts or the correctness of the source’s monthly aggregation formula.

| Month | 2025 source / both workbooks | 2026 source / both workbooks |
|---|---:|---:|
| June | 8,287 | 13,982 |
| July | 8,070 | 9,414 |
| August | 8,213 | 9,182 |
| September | 9,329 | 9,996 |
| October | 11,549 | 10,855 |
| November | 9,388 | 9,253 |

- June–November: 2025 **54,836**; 2026 **62,682**; change **+7,846 (+14.3%)**.
- July–November: 2025 **46,549**; 2026 **48,700**; change **+2,151 (+4.6%)**.
- June–September subtotal: 2025 **33,899**; 2026 **42,574**; change **+8,675 (+25.6%)**.
- July–September subtotal: 2025 **25,612**; 2026 **28,592**; change **+2,980 (+11.6%)**.

The previously unexplained arithmetic is reconciled: **53,429 vs 45,448** is the June–October sum (2026 vs 2025, +17.6%), and **39,447 vs 37,161** is the July–October sum (+6.2%).

## Indicative top-ten cross-check

All ten July–November 2026 values and their sums in the DG workbook match the source when checked by category label:

| Category | Source field(s) |
|---|---|
| Full blood count | `AP16` |
| Blood glucose | `AP19` |
| ASAT | `AQ38` |
| Creatinine | `AP18` |
| ALAT (GPT) | `AP17` |
| Urea | `AQ37` |
| Urine bacteriology — fresh | `AB26 + AC26` |
| Urine bacteriology — Gram | `AB27 + AC27` |
| Blood group & Rh | `AQ` on the row labelled `BG&Rh` |
| HBV | `AN24 + AO24` |

The `BG&Rh` row moves from row 56 in July/August to row 57 in September–November because a “Compatibility” row is inserted. Its figures were verified by label, not by assuming one fixed row. The two urine bacteriology lines are identical for July–November and may overlap; the ranking is not a count of unique patients or orders. The preliminary workbook omits the ranking, as stated.

## Source data-quality exceptions confirmed

In the “Other Lab Tests” table, `AO` is Positive, `AP` is Negative, and `AQ` is Total. These source examples do not reconcile:

| Month / test | Positive + negative | Reported total (`AQ`) |
|---|---:|---:|
| June 2026 — Urea | 0 + 1,455 | 1,145 |
| June 2026 — ASAT | 0 + 1,479 | 878 |
| July 2026 — Urea | 0 + 783 | 1,145 |
| July 2026 — ASAT | 0 + 793 | 878 |
| August 2026 — CRP | 169 + 323 = 492 | 441 |
| August 2026 — H. pylori | 59 + 150 = 209 | 156 |

The published values were not “corrected” by guessing which source cell is wrong. The workbook’s caveats remain appropriate: these are reported test totals, not orders, requests, unique people, or evidence of inappropriate practice. Underlying registers and the source data owner are still needed to reconcile the discrepancies.

**No source workbook cells were changed.** The analysis workbooks retain the source-period tables and provisional figures; date-based exclusions have been removed from their summary framing.
