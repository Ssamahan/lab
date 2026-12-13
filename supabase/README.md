# Supabase register sync and server-side sign-in

The console keeps the working register on the device first. Phase 1 adds a server-side
Worker BFF for staff sign-in and the shared `lab_registers` row. The browser sends a
username and password to the Worker; it never receives the Supabase account email,
access token, or refresh token. Do **not** put a Supabase account email or password into
Settings → Data & sync.

## Phase 1 deployment order

The application-side client is configured for
`https://lab.smhnklvn.workers.dev/api/lab-auth`. Deploy the backend in this order before
enabling the `supabase-bff` provider in the app:

1. **Verify the preconditions without replaying setup SQL.** The repo retains
   `supabase/schema.sql`, `profiles-foundation.sql`, `staff-access-foundation.sql`, and
   `admin-register.sql` as source references. Confirm their required objects are present;
   do not re-run these scripts on the already-configured project. The BFF calls the existing `lab_admin_read_register` and
   `lab_admin_write_register(bigint,jsonb,text)` RPCs; `lab-auth-bff.sql` does not
   redefine them. Keep the existing `lab_registers` row with `id = 'ruli-dh'` and its
   history, revision, and timestamp triggers intact. Inspect the active access members
   and confirm exactly one non-anonymous Admin exists. The migration preflight checks
   the required tables, columns, RPC grants, active triggers, and row, and aborts before
   creating the BFF objects if any prerequisite is missing.
2. **The sign-in migration is already applied.** Supabase records
   `20261212125211_lab_auth_bff_sessions_and_login_resolver` as applied. Its numbered
   source is `migrations/20261212125211_lab_auth_bff_sessions_and_login_resolver.sql`;
   it creates the service-role-only session table, `lab_resolve_login`, and the
   revision-read RPC. Do not reapply it. Its guarded seed maps only the user-approved
   `kelvin` alias to the existing active Admin; it does not copy an email into `profiles`.
3. **Anonymous register-read retirement is already applied.** The ledger records
   `20261213142505_retire_anonymous_register_reads`, represented by
   `migrations/20261213142505_retire_anonymous_register_reads.sql`. Do not reapply it.
   It removes direct `anon`/`PUBLIC` table and column access and disables the anonymous
   public-snapshot RPC; it changes no register rows and preserves authenticated/BFF
   grants. Verify the resulting permissions and authenticated BFF operation from the
   project without rerunning SQL before publishing the app.
4. **Deploy the Edge Function** from `supabase/functions/lab-auth/`. The function uses
   the standard Supabase `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
   `SUPABASE_SERVICE_ROLE_KEY` secrets. `supabase/config.toml` disables gateway JWT
   verification for this function because the first login has no Supabase JWT yet; the
   function validates the username/password itself and protects later calls with its
   opaque session cookie. Deploy with the repository's Supabase project selected.
5. **Deploy the Cloudflare Worker** using `wrangler.jsonc` (`wrangler deploy`). It serves
   the static app and forwards `/api/lab-auth/*` to the Edge Function. `run_worker_first`
   routes static requests through the Worker gate before the asset binding; retired auth,
   invitation, catalog, and admin-preview paths return 404. The standalone `reset.html`
   repair page remains available. The Worker forwards only
   the publishable API key, content type, the opaque `lab_session` cookie, and `If-Match`;
   it never forwards a browser `Authorization` header. The configured browser origins
   are `https://lab.smhnklvn.workers.dev` and `https://ssamahan.github.io`.
6. **Publish the app build** only after the Edge Function and Worker routes are live.
   The app's client uses `/api/lab-auth` when served by the Worker and the Worker origin
   from GitHub Pages. Recheck sign-in, session restore, sign-out, register pull, and
   revision-guarded push after deployment.

## Applied migration inventory (read-only ledger reconciliation)

The primary `ruli-lab` project ledger reports versions `20261212125211`
(`lab_auth_bff_sessions_and_login_resolver`) and `20261213142505`
(`retire_anonymous_register_reads`) as applied; both now have same-version numbered
sources in `migrations/`. The ledger also reports the following applied versions, but
there is no matching numbered SQL file in this repository's `migrations/` directory:

- `20261104081735` `lab_report_months_vault`
- `20261104081753` `device_sync_without_session_and_snapshots`
- `20261104083815` `report_months_delete_rule`
- `20261104143927` `patient_names_locked_table`
- `20261104175419` `lab_staff_real_accounts_only`
- `20261121150456` `staff_access_foundation`
- `20261121164424` `staff_admin_register_preparation`
- `20261121170412` `reviewed_visitor_snapshot_preparation`
- `20261121170448` `reviewer_roster_drafts_preparation`
- `20261121174948` `staff_scoped_catalog_preparation`
- `20261121183042` `close_anon_writes_read_only_visitor`
- `20261207094209` `mfa_admin_read_foundation`
- `20261208065219` `add_mfa_admin_revision_checked_write`
- `20261208191207` `profiles_foundation`
- `20261212091421` `lab_admin_helper_delete_guard_and_history_retention`
- `20261213144155` `revoke_residual_anon_table_privileges`

The repo does retain unnumbered reference scripts such as `profiles-foundation.sql`,
`staff-access-foundation.sql`, and `admin-register.sql`, but their presence does not prove
that their bytes match a particular applied ledger entry. The ledger exposes the applied
version/name, not the original SQL body. Please provide the SQL run by hand for the
unrepresented versions—especially `20261213144155`—if those exact sources should be
reconciled into this repo. This inventory is not an instruction to run SQL. No database
migration was executed while preparing this PR.

The browser receives only `{username, name, role}` as identity data, plus a session
expiry timestamp. The Edge Function resolves the account email server-side from
`auth.users`; it stores Supabase tokens encrypted in `lab_auth_sessions` and returns only
a random, `HttpOnly; Secure` session cookie. The browser receives no Supabase JWT, and
neither the account email nor Supabase access/refresh tokens are returned in a browser
response, stored in browser storage, or included in the opaque session cookie. On every
session or register request it checks the current active role from
`lab_access_members.role`; `profiles.role` is never an authorization source. Register
writes use compare-and-swap revisions and return a conflict instead of overwriting a
newer copy. The live write-test button is intentionally disabled because a real test
would advance the shared register and its history.

## Scope and existing data

- Phase 1 covers the login/session boundary and the shared `lab_registers` row only.
- The old browser-direct email sign-in, administrator preview, staff catalog, staff
  invitation, invitation-acceptance, and password-recovery routes are retired in the
  BFF build. Use the main username sign-in; account lifecycle tools must not be
  re-enabled until equivalent server-side BFF routes are implemented and reviewed.
- The separate private-name sign-in UI is disabled in this build. Local names are not
  cleared or moved; Phase 2 must provide a server-backed integration before online
  private-name sync is enabled again.
- Phase 2 private-workbook integration and Phase 3 broader RLS/report access are
  deferred. Do not route `lab_report_months` or private workbook data through this BFF.
- The BFF currently checks current membership and role but does not complete a
  server-verified Supabase AAL2/TOTP challenge. The device-local TOTP setting and the
  retired administrator preview are not MFA for this server session. If policy requires
  MFA for this login, do not enable the provider until a BFF MFA challenge flow is added.
- Anonymous visitor reads of `lab_registers` and the public snapshot RPC are retired by
  the already-applied `20261213142505` migration. Do not rerun it. It removes anon/PUBLIC
  table and column privileges and RLS policies without changing authenticated access or
  BFF RPC grants.
- The BFF migration does not delete or overwrite the local register. Local edits remain
  queued when the service is unavailable or a revision conflicts.

## Existing storage and sync boundaries

| Object | Phase 1 use |
| --- | --- |
| `lab_registers` | The existing whole-register row `id = 'ruli-dh'`; Admin reads and revision-guarded writes go through the BFF RPCs. The migration does not create or replace it. |
| `lab_register_history` | Existing trigger-written recovery history. The BFF preflight requires the history table and its active trigger; normal revisioned writes keep history behavior intact. |
| `lab_report_months` | Separate monthly-return storage; it is **not** exposed through the Phase 1 BFF. |
| `lab_auth_sessions` | Opaque BFF sessions; encrypted Supabase tokens are server-side only and direct browser roles have no table access. |

Edits continue to save on the device before networking. If the BFF is unavailable or a
compare-and-swap revision conflicts, pending local changes stay queued; the client does not
replace them with a stale shared copy. The Worker and Edge Function are not backups for the
local register, and the database is not end-to-end encrypted. Keep device backups and test
recovery using the separate approved process. A successful response confirms only the
request's scoped operation, not that a broader RLS cutover or private workbook integration
has been completed.

There is no anonymous register visitor path. The landing screen is static, and retired
visitor and public-snapshot URLs resolve to sign-in; direct `anon`/`PUBLIC` table access
and anonymous snapshot-RPC execution must also remain revoked. The authenticated BFF
register RPCs are not permission to expose reports, private names, or other tables.

The main application setup guide at `docs/supabase-setup.html` describes the older
browser-direct email/password flow. It is **not** the procedure for this BFF deployment;
follow the deployment order above instead. Never paste a Supabase service-role or secret
key into the browser, Worker source, or Git.
