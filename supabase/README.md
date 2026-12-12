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

1. **Check the preconditions.** Apply or verify `supabase/schema.sql`,
   `profiles-foundation.sql`, `staff-access-foundation.sql`, and `admin-register.sql`.
   The BFF calls the existing `lab_admin_read_register` and
   `lab_admin_write_register(bigint,jsonb,text)` RPCs; `lab-auth-bff.sql` does not
   redefine them. Keep the existing `lab_registers` row with `id = 'ruli-dh'` and its
   history, revision, and timestamp triggers intact. Inspect the active access members
   and confirm exactly one non-anonymous Admin exists. The migration preflight checks
   the required tables, columns, RPC grants, active triggers, and row, and aborts before
   creating the BFF objects if any prerequisite is missing.
2. **Review, then apply `lab-auth-bff.sql`** to the existing project. It creates a
   service-role-only session table, the service-only `lab_resolve_login` RPC, and a
   revision-read RPC. Its guarded seed maps only the user-approved `kelvin` alias to the
   existing active Admin; it does not copy an email into `profiles`. The migration is
   not a substitute for the deferred Phase 3 RLS review.
3. **Deploy the Edge Function** from `supabase/functions/lab-auth/`. The function uses
   the standard Supabase `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
   `SUPABASE_SERVICE_ROLE_KEY` secrets. `supabase/config.toml` disables gateway JWT
   verification for this function because the first login has no Supabase JWT yet; the
   function validates the username/password itself and protects later calls with its
   opaque session cookie. Deploy with the repository's Supabase project selected.
4. **Deploy the Cloudflare Worker** using `wrangler.jsonc` (`wrangler deploy`). It serves
   the static app and forwards `/api/lab-auth/*` to the Edge Function. `run_worker_first`
   routes static requests through the Worker gate before the asset binding; retired auth,
   invitation, catalog, and admin-preview paths return 404. The standalone `reset.html`
   repair page remains available. The Worker forwards only
   the publishable API key, content type, the opaque `lab_session` cookie, and `If-Match`;
   it never forwards a browser `Authorization` header. The configured browser origins
   are `https://lab.smhnklvn.workers.dev` and `https://ssamahan.github.io`.
5. **Publish the app build** only after the Edge Function and Worker routes are live.
   The app's client uses `/api/lab-auth` when served by the Worker and the Worker origin
   from GitHub Pages. Recheck sign-in, session restore, sign-out, register pull, and
   revision-guarded push after deployment.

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
- Visitor access and the existing public snapshot/read policies are unchanged here; the
  broader access-policy cutover needs its own review.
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

Visitor register reads remain key-only and read-only. The visitor path does not receive a
staff session or write capability. Do not interpret successful visitor reads or the Phase 1
BFF's Admin route as approval to expose reports, private names, or other tables.

The main application setup guide at `docs/supabase-setup.html` describes the older
browser-direct email/password flow. It is **not** the procedure for this BFF deployment;
follow the deployment order above instead. Never paste a Supabase service-role or secret
key into the browser, Worker source, or Git.
