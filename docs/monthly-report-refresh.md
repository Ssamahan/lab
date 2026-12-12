# Protected monthly-report refresh

This note began as a review of the legacy private-snapshot reader, which points at the separate private-names project; it is not the app project's `public.lab_report_months` feed. After the user explicitly directed that unclear checks should not block publication, aggregate-only data was written directly to `ruli-lab.public.lab_report_months`. The final state and date-scope correction are recorded below; the legacy publisher was not used.

The v2 candidate is aggregate-only: it keeps month keys, numeric report metrics, safe review codes/counts and generic tab references. It never stores worksheet cells, formulas, unmatched labels, signatures, staff names or free text. The merger rejects legacy snapshots containing `workbookCells`. The browser loader also refuses a snapshot unless it is schema v2, marked privacy/quality approved, and contains no raw worksheet-cell payload.

The source-review gate defaults to blocked. `REPORT_SOURCE_REVIEW_APPROVED` must be exactly `true` for the publisher to read/merge the stored snapshot; the workflow currently forces it to `false`. A high-risk patient-identifier label always blocks, even with approval. Approval is not an automated scan result: it requires a human review of the workbook and its partial-month reconciliation. Do not set the gate or enable the legacy publisher as a substitute for the app feed.

Before the parser's “fewer figures than expected” count was included, the first-pass review found 28 monthly tabs (16 with no mismatch/unmapped warning, 12 with one or more). The follow-up found 11 or 15 such checks on every tab, so the v2 builder now conservatively marks all 28 months partial pending source reconciliation. There is also one unrecognized `Data` tab and zero hard-stop patient-identifier-label hits. The user confirmed the context of the generic name/sample headings (see below), then explicitly directed publication irrespective of unclear checks. The aggregate-only app-feed write therefore proceeded despite those heuristic counts. That direction did not waive the separate printed-total warnings, unmapped rows, or raw-data privacy constraint. The earlier date discrepancy that led to a temporary hold on `2026-10`/`2026-11` was corrected to 2026-12-10; those months have since been restored from the aggregate-only parser.

## Read-only review findings (no cell values copied here)

Value-minimized counts from the app's `matchSheet` logic; no source cell values or row labels are included. “Unclear checks” is a heuristic count of matched non-quantitative rows where the parser found at least one figure but fewer numbers in its extracted row run than that row mode expects (2 for positive/negative rows; 4 for positive/negative plus age-column modes). Fully blank rows and quantitative-total rows do not contribute. This does not mean the parser knows those blanks should be filled, and it is not a total comparison. “Warnings” are printed-total mismatches; “unmapped” counts rows not assigned to a report line.

| Month | Unclear checks | Warnings | Unmapped |
| --- | ---: | ---: | ---: |
| 2024-08 | 11 | 0 | 0 |
| 2024-09 | 11 | 0 | 0 |
| 2024-10 | 11 | 0 | 1 |
| 2024-11 | 11 | 0 | 0 |
| 2024-12 | 11 | 0 | 0 |
| 2025-01 | 11 | 0 | 0 |
| 2025-02 | 11 | 0 | 0 |
| 2025-03 | 11 | 0 | 0 |
| 2025-04 | 11 | 0 | 0 |
| 2025-05 | 11 | 1 | 0 |
| 2025-06 | 11 | 0 | 0 |
| 2025-07 | 11 | 1 | 0 |
| 2025-08 | 11 | 0 | 0 |
| 2025-09 | 11 | 1 | 0 |
| 2025-10 | 11 | 0 | 0 |
| 2025-11 | 11 | 0 | 0 |
| 2025-12 | 11 | 0 | 0 |
| 2026-01 | 11 | 0 | 0 |
| 2026-02 | 11 | 1 | 0 |
| 2026-03 | 15 | 1 | 0 |
| 2026-04 | 15 | 1 | 0 |
| 2026-05 | 15 | 2 | 0 |
| 2026-06 | 15 | 2 | 0 |
| 2026-07 | 15 | 2 | 0 |
| 2026-08 | 15 | 2 | 0 |
| 2026-09 | 15 | 0 | 0 |
| 2026-10 | 15 | 0 | 0 |
| 2026-11 | 15 | 0 | 1 |
| **Total** | **344** | **14** | **2** |

All 28 workbook months are marked partial because every month has at least 11 unclear checks. These counts are parser flags, not a determination that the cells are wrong; intentional blanks versus missing figures still need review. The user directed that this count not block the app-feed push. The 14 printed-total mismatch warnings and 2 unmapped rows remain separate review findings. The distinct private-snapshot publisher remains behind its existing source-review gate and was not used.

The two unmapped rows are in the other-laboratory-tests block, each with two numeric cells. Neither label triggered the configured patient/privacy-token checks. One contains a test/exam term, neither contains a total/sum/conducted term; their meaning remains unverified and neither label or number is retained in the v2 payload. The probe for the exact “total tests conducted” report-line wording returned no matches for July or November 2026, so there is no independent total line to reconcile from that search. The UI's overall test count is a sum of mapped lines, not an independently verified workbook total.

The scanner reported 85 ambiguous-label coordinates: 84 from the three recurring monthly headings and one from the `Data` sheet. The user confirmed the proposed contexts for all of them: monthly `E19` (“6. Name”) is the data manager receiving the report; monthly `A13` (“1. Service Name”) is service/facility metadata; monthly `A18` (“1. Name of In-charge”) is staff attribution; and `Data!G2` (“Sample Referred to Higher Level 2024/2025”) is an aggregate annual-mean heading. On `Data`, `G2:K2` is merged beside `Laboratory Tests Monthly` / `Tests` / `Annual Mean`; this non-monthly tab remains excluded from the report feed. The confirmed labels are not patient fields, and names/sign-off text are excluded from the aggregate-only payload. The label clarification itself did not authorize publication; the later explicit instruction to proceed despite unclear checks authorized the aggregate-only app-feed write described below. It did not change the automated scanner or set `privacy.status` to approved. The scanner still reports all 85 ambiguous-label hits, so its status remains `review-required` until the reviewed context is represented in code or an approved review record. No high-risk patient-identifier label matched, but a zero hard-stop count is not, by itself, privacy clearance. The generic `id` substring scan found 186 hits, while a follow-up whole-word `id` scan found zero; substring hits are not evidence of identifiers.

The legacy runner is designed to read the designated XLSX through the Google Drive API using a dedicated read-only service account; that authenticated fetch was not exercised for this one-time app-feed write. This write parsed the workspace copy at `google_drive/Laboratory Monthly Reports.xlsx`; it did not modify Drive. The compare-and-swap-protected private-snapshot publisher is separate from the app feed and was not used.

## App-feed path and write result

The connected Google Drive connector returned metadata for the designated workbook and reported `can_download=true` (3,704,074 bytes). That confirms connector access to the file metadata, not the service-account JWT/token/download path used by `scripts/report-reader.cjs`. A prior permission check showed the service account as a Viewer, but GitHub Actions secret/variable inspection is blocked by the GitHub integration (HTTP 403), and the run-log archive could not be retrieved (EOF), so the actual runner credential and authenticated workbook fetch remain unverified. Drive reports a modified time of `2026-12-05T15:48:49Z`, before the corrected current date of 2026-12-10 and consistent with the stated report schedule; metadata alone still does not prove the runner fetched the workbook.

The runner hard-codes the separate private-names Supabase project in `scripts/report-runner.cjs`; the current app report page reads that project's private snapshot through `LS.privateNames.loadReportSource()`. This is separate from the app project `ruli-lab` and its `public.lab_report_months` feed. Before the one-time app-feed write, that table had 0 rows. Four direct `INSERT ... ON CONFLICT (ym) DO NOTHING` batches used the schema-v2 aggregate-only parse of the workspace workbook copy and initially wrote all 28 dated month tabs. A previous step mistakenly used October 20, 2026 as the current date and removed `2026-10` and `2026-11`. After the user's correction, `date -u` confirmed 2026-12-10; the two rows were restored from the same aggregate-only parser. Final database state: 28 rows, `2024-08` through `2026-11`; 344 unclear checks, 14 printed-total warnings, and 2 unmapped rows. The full 28-tab workbook totals are the same. There are 0 raw-cell payload rows, 0 `Data`-sheet rows, and 0 unexpected top-level keys. October and November contribute 30 unclear checks, no printed-total warnings, and one unmapped row. The earlier Drive-modified time of `2026-12-05T15:48:49Z` is now in the past and is consistent with the report schedule; it still does not prove the authenticated service-account runner fetched this copy.

The table's RLS policies let any authenticated user select, insert, update and delete any month row; there is no publisher-specific RPC. The app project has no `pg_cron`/`pg_net` HTTP path or report Edge Function. The current GitHub workflow hard-codes source-review approval to false and its job guard permits only manual dry-run dispatches, leaving the schedule dormant. The separate private snapshot, its publisher, and workflow configuration were not changed.

The `2026-05` cutoff in `assets/js/modules/report.js` belongs to the separate HIV analytics views, which fetch `HIV_FEED` from the `lab-hiv-timeliness` Worker. It limits those timeliness and test-validation analyses; it does not filter the monthly workbook parser or `lab_report_months`. The workspace workbook copy contains 28 dated tabs from August 2024 through November 2026 and no December 2026 tab. The user confirmed the intended app-feed scope is all current data plus upcoming monthly sheets, not a May 2026 cutoff, and clarified that each month's return is completed after month-end by the 5th of the following month. The user corrected the current date to December 10, 2026; the sandbox UTC clock confirms that date. October's November 5 and November's December 5 report deadlines have passed, and the Drive-modified timestamp `2026-12-05T15:48:49Z` is now in the past and consistent with the schedule. The `2026-10` and `2026-11` feed rows have been restored from the aggregate-only parser. No December 2026 tab was present. Authenticated service-account retrieval remains unverified.

## Setup (repository and Google Cloud administrators)

1. Enable the Google Drive API in the service account's Google Cloud project. Create a dedicated service account and share only the designated workbook with its service-account email as **Viewer**. Do not give it broader Drive access. Organization policies may prohibit service-account keys; if so, use an approved keyless identity design rather than weakening the policy.
2. Create a JSON key for that service account through Google Cloud. In the GitHub repository **Settings → Secrets and variables → Actions**, create the repository secret `REPORT_DRIVE_SERVICE_ACCOUNT` containing the entire JSON. Never commit or paste it into issues or logs; protect and remove any local downloaded copy after securely saving it. Rotate/revoke compromised keys. The importer accepts only a service-account JSON and uses the fixed Google token endpoint and read-only Drive scope.
3. Configure `REPORT_PUBLISHER_SECRET` as the private publisher credential whose SHA-256 digest is stored in the private project's `private.report_publisher_key`. The private publisher functions must already exist. Never share the value in chat or check it into the repository.
4. Keep `REPORT_PUBLISHER_ENABLED` absent or `false`. The workflow hard-codes `REPORT_SOURCE_REVIEW_APPROVED=false`, and the job-level guard currently permits only manual dry-run dispatches; the 30-minute schedule is dormant. Do not remove those gates or enable the legacy job as a test; it targets the separate private-snapshot project, not the app feed. The one-time connector write recorded above does not implement or authorize recurring automation. Any automated app-feed publisher still needs its own scoped path, least-privilege policy, and credentials reviewed.
5. Remove any public-link access to the workbook only with the owner's approval, preserving individually granted access. Verify the service account can still read after the change; retaining public-link access would expose the file to anyone with the link.

Snapshot backups and compare-and-swap protection apply only to the separate private-snapshot publisher; they were not involved in the one-time app-feed write. The 26 retained aggregate-only month rows are in `ruli-lab.public.lab_report_months` under that table's existing RLS policies. No report content or credentials were added to workflow logs, and no workflow or private-snapshot data was changed.
