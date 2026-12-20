# Defensive security and privacy checkpoint

**Review type:** repository/configuration inspection and synthetic functional checks. No active testing of live deployments, no production data reads and no database policy changes.

## Source-verified controls

- `assets/js/core/auth-adapter.js` has a BFF mode. The server identity mapping accepts username/name/role and intentionally omits local user IDs, `staffId`, email and local fields.
- `assets/js/core/bff-client.js` uses an opaque cookie session, `credentials: include`, `cache: no-store`, and allowlists register routes plus the documented report-month read. It does not forward arbitrary browser `Authorization` headers and only forwards `If-Match` from caller extras.
- `workers/lab/src.mjs` has a fixed origin allowlist for the API, restricts methods to GET/POST/OPTIONS, restricts API paths, forwards only an explicit header set, and responds no-store for API responses. Retired static auth/admin routes are blocked in that Worker source.
- `supabase/README.md` documents a server-side BFF session boundary and revision-guarded register writes. It also says account lifecycle, private workbook and wider RLS work remain deferred.
- `docs/auth-migration-status.md` and `docs/sysadmin-security-cutover.md` explicitly warn that the existing policy inventory is incomplete, some legacy paths are broad, local permissions are not server authorization, and the staged AAL2/admin migration is not production-integrated.
- `index.html` contains a CSP meta policy. `_headers` contains no-cache rules and path-specific security headers for `reset.html`; `workers/lab/src.mjs` does not add a global security-header set to static responses in its current source.

These source facts do not prove a deployed Worker, active Supabase policy, current production header, or secure live data state.

## Remaining risks documented by the repository

- Local register and roles are browser-accessible; front-end role checks are not trusted authorization.
- Seeded local identities and PBKDF2 hashes ship in public client assets; hashing does not make a local account a trusted server identity.
- Server-backed BFF identity does not expose `staffId`; no safe personal schedule linkage is possible for that identity without an approved trusted mapping.
- BFF sign-in is not currently a server-verified AAL2/TOTP flow. A local 2FA preference is not server MFA.
- Legacy Supabase policies and non-BFF paths have known broad access concerns documented in existing migration notes; no policy revocation or destructive migration was done.
- Register and private-name data remain device/local-storage scoped in relevant paths. `S.exportJSON()` is a plain JSON export; local device-backup encryption is a separate feature and must not be conflated with ordinary JSON export.
- Public visitor register/snapshot access is not authorization for private fields or other tables.
- Server audit, account lifecycle, report access, private-name migration, data residency and cross-border processing need institutional and infrastructure review.

## Changes made in this batch

- Global navigation search remains limited to route/action metadata; recent history contains route IDs only and typed queries are in-memory. It does not index patient, staff, finance or training record contents.
- My shifts now needs the existing linked `staffId` and does not infer identity from an account display name. For BFF accounts the safe state is no match until an approved staff identity mapping is added.
- PBF incomplete/no-sheet presentation avoids reporting fabricated score/denominator values. Visit detail also no longer derives register checks, stock-card findings, interviews or district sign-off from the visit date; the record has no separate fields for that evidence.
- CSV export text-leading formula markers receive an apostrophe guard in `U.csvCell`; synthetic coverage confirms delimiter quoting and numeric negative values remain distinct. The XLSX workbook renderer is untouched. A local Chromium run generated weekly/monthly plan previews, PDFs and XLSX files from synthetic schedule rows; nine selected workbook comparison paths and both parsed PDF fact checks report zero mismatches using exact Monday week keys. Institutional template fidelity, broader official workbook compatibility and owner approval remain outstanding. Export headers retain Ruli District Hospital / Ministry of Health branding.
- The command-palette register JSON export is offered only to roles with the existing `export` permission and now confirms with an explicit unencrypted/exclusions notice. Synthetic tests verify cancellation, payload exclusion of the separate private-name store, and no register/queue write.
- No MFA, role matrix, schema, live record, endpoint or synchronization policy was changed.

## Regulatory and institutional decisions

No compliance claim is made for Rwanda Law Nº 058/2021, DPPO guidance, MoH policy or ISO 15189:2022. Review and approval are still required for residency, retention, role matrix, account recovery, server MFA rollout, private-name handling, cross-border/cloud processing, backup location and production RLS/cutover.
