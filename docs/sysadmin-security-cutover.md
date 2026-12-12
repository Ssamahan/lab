# System administrator sign-in: preview and cutover requirements

> **Retired route — 2026-10-20.** The browser-direct `sysadmin-preview.html` and email-recovery pages have been replaced with disabled notices for the Phase 1 BFF build. Do not use or redeploy the old preview implementation described below. The BFF login does not yet perform server-verified AAL2/TOTP; do not treat the retired device-local or preview MFA flows as protection for BFF sessions.

`sysadmin-preview.html` was a **read-only administrator trial**, not an administrator console. It checks the fixed username `sysadmin`, authenticates the existing administrator identity with Supabase Auth, validates confirmed identity and active Admin role, enrolls or challenges a TOTP factor, and requires an AAL2 token before showing a verification message. It never creates a legacy local session, persists credentials/tokens, or changes the register. After verified MFA, an explicit button can read the protected server register into memory to summarize training finance; it does not import the snapshot into the device. The existing staff recovery page sends Supabase password-recovery email; no recovery link or code is handled by developers. The owner may explicitly choose to test enrollment in this read-only trial; losing the authenticator is not resolved by password reset, so explain that limitation before enrollment. The preview provides a QR and manual authenticator key; robust enrollment recovery remains needed.

## Critical: not yet a secure administrator console

The existing `lab_registers` legacy anonymous SELECT policy and authenticated write policies are broader than administrator access. The existing Admin RPCs check role but do not require AAL2. The application uses browser-local role/session checks and its legacy sync uses broad grants. An AAL2 check in a browser, or merely adding a login page, **does not protect data**. The invitation administration endpoint and other sensitive surfaces also require independent authorization review. Do not link or advertise this preview as production admin login or automatically bridge it into the legacy console.

## Required next steps

1. Audit every table, view, RPC, storage bucket, edge function and legacy sync credential; design least-privilege policies, enforcing active Admin identity and `auth.jwt()->>'aal' = 'aal2'` on **every** sensitive server read and write. Test anonymous, ordinary authenticated, revoked, Admin AAL1 and Admin AAL2 access, including direct REST access and bypass paths. Provide narrowly scoped public visitor snapshots and separate staff permissions without exposing the register.
2. Finish token lifecycle, server-verified session restoration, sign-out, expiration, MFA enrollment/recovery and rate limiting. Enforce server assurance; do not trust JWT decoding or browser-local flags for authorization. Test an enrolled factor, incorrect code, revoked role, expiration, recovery with an existing factor, and account recovery without an authenticator. Never collect password, codes, QR keys or reset links in chat, logs, or test artifacts.
3. Integrate the protected API with a conflict-safe, revision-checked local-first sync. Preserve pending offline edits, unsynchronized data and backups; do not replace an existing device's register or force a push. Test concurrent edits and ambiguous writes.
4. Validate recovery emails and MFA end-to-end using the owner acting directly in their browser. Check redirect origins, email provider, session revocation and account recovery risks; do not send a reset automatically or weaken MFA to work around delivery.
5. Stage, back up, test and obtain an explicit cutover window before changing existing policies. Legacy visitors and staff clients must be migrated first; revoking existing grants prematurely risks loss of access or stranded offline work. Rollback must preserve records and pending queues.

## Staged work (not deployed)

- `supabase/admin-register-mfa.sql` adds separate AAL2 + active Admin register RPCs with row locking, revision conflict detection and incomplete-document rejection. This is additive only: **the old table and RPC paths remain bypasses**. Locally tested with PGlite, not against Supabase or real JWTs. It does not provide offline reconciliation, restrict other endpoints, or secure production.
- `secureMfaAdminSync` uses only those RPCs and tracks a separate baseline bound to project origin and JWT subject. Decoding JWT claims here is only a precaution for associating the local baseline; authorization is server-side. Pending pre-cutover work and divergent snapshots are held. It is not integrated with the console. Existing legacy automatic sync, the month vault and other code can still run independently; a cutover must quiesce them and handle already in-flight calls before using this path.
- The isolated login preview now provides a locally rendered authenticator QR with manual key fallback, clears it on cancel or verification, and ignores late verification responses after cancellation. An unverified factor is removed on ordinary cancellation on a best-effort basis. If cancellation overlaps verification or cleanup fails, factor state must be checked on the server; do not blindly delete a potentially verified factor. Real browser, provider and recovery testing remain required.

## Additional live permission audit (read-only)

The main project also has `lab_register_history` authenticated read/insert policies with `true`, and `lab_report_months` authenticated read/insert/update/delete policies with `true`. `lab_patient_names` policies use the older `lab_is_staff()` predicate, not the new AAL2/Admin check. Tables also have broad grants, including TRUNCATE, which is not governed by row-level policies; actual exposed execution paths and ownership must be tested before changing them. The visitor snapshot publisher and legacy Admin RPCs use role without AAL2. The deployed staff invitation gateway verifies identity and Admin membership but does not require AAL2 before sending mail or using its service key. Staff catalog and roster draft RPCs intentionally use staff roles; decide their minimum assurance separately rather than accidentally removing staff access. A complete cutover must cover these surfaces and inventory other exposed objects, secrets and service-role code; this list is not exhaustive. No live access changes or invitations were made.

### Invitation administration staging

`supabase/admin-mfa-check.sql` and `scripts/staff-invite-mfa-gateway.cjs` stage an additional server-side gate for invitations. The gateway checks the caller's bearer token with the database, which checks both AAL2 and active Admin membership, before any service-key invitation request. The existing role lookup remains a second check. These files are not installed or wired into the deployed Edge function; the existing invitation endpoint still permits an active Admin at AAL1. The checks and simulated provider tests do not eliminate the race between a membership check and an external invitation operation, and do not establish production readiness. Cutover still needs deployment coordination, revocation behavior and end-to-end verification.

### Offline reconciliation prototype

`assets/js/core/mfa-reconciliation.js` contains isolated, read-only comparison and three-way proposal helpers. The proposal requires a **known common ancestor**; it merges independent object changes, treats concurrently changed arrays as conflicts, and returns no draft if any conflict exists. Nothing writes or publishes. This is not wired to the app and cannot reconcile pre-cutover devices that lack a trustworthy ancestor. A safe user review/backup flow, verified ancestor provenance, review of sensitive fields, all-or-nothing application, in-flight edit checks and revision-checked publishing remain necessary. Do not infer a common ancestor merely from local revision state.

### Fixed-address password recovery in the preview

The isolated sysadmin preview now offers a direct reset request to the fixed confirmed administrator email, using only the existing approved site-origin recovery redirect. It never asks for an address or creates a local administrator session; no message is sent until the user clicks. Tests simulate success and failure. This targets the main Supabase Auth project only, not the separate private-names project or legacy local password. Password recovery does not remove a TOTP factor; safe recovery from a lost authenticator still needs an independently designed and tested process. This preview is not deployed and is not an integrated login.

### Public snapshot publisher staging

`supabase/public-snapshot-mfa.sql` adds a separate MFA-gated wrapper around the reviewed, revision-checked public snapshot publisher. Local PostgreSQL-compatible tests cover anonymous, AAL1, inactive, Viewer, anonymous-session and Admin AAL2 access, plus review, allowlist and revision conflicts. This additive wrapper is not installed or integrated. The existing publisher remains an AAL1 bypass, so no overall security claim can be made until the old path is closed in the coordinated migration.

### Direct-access cutover simulation

`harness/admin-mfa-cutover217.js` creates an isolated representative PostgreSQL database, demonstrates the legacy anonymous table and AAL1 Admin RPC bypasses, then simulates revoking direct grants (including TRUNCATE) and old RPC execute privileges. It tests that active AAL2 Admin can still use CAS, AAL1 and revoked users cannot, and a Viewer can access only the separate staff projection. This is not a migration and covers neither all objects nor real Supabase, in-flight legacy clients, visitor replacement, private-project integration or offline reconciliation. Applying those revokes live now would break current workflows and strand unsynchronized work.

### Live additive read foundation (not cutover)

A narrow additive migration installed `lab_require_mfa_admin()` and `lab_mfa_admin_read_register()` in the main project. Both require a server-verified AAL2 token and an active, non-anonymous Admin via `lab_my_access_role()`. Anonymous EXECUTE was verified absent, authenticated EXECUTE present. The guarded write RPC, invitation changes, revocations, client integration and MFA enrollment are not installed. The existing broad legacy paths remain open; this migration does not protect the entire register and does not make sign-in functional. No register records were changed.

`assets/js/core/mfa-session.js` is an isolated, memory-only session prototype. It checks the server identity and AAL2/Admin RPC before accepting an MFA-verified session and after every token refresh; concurrent refreshes coalesce and sign-out prevents delayed refresh from restoring access. It is not wired to the console or preview. No browser session persistence, offline sign-in, lost-authenticator recovery, private-names federation or production security cutover is provided. Server authorization must still be enforced for every sensitive operation; the session object is not an authorization boundary.

### Protected read-only finance preview (not deployed)

The read-only `sysadmin-preview.html` now uses the memory-only session component after password and TOTP verification, and requires the live AAL2/Admin RPC before enabling its read-only finance button. Only a user action invokes `lab_mfa_admin_read_register`; the page computes a small financial summary in memory and discards the response on sign-out. It never saves, syncs, reconciles, publishes, changes the local register or creates a legacy console session. A rejected read or sign-out during a read shows no data. Automated tests use fake credentials and records; no real login has been tested.

This is not the full console connection. The existing legacy register paths remain broad and the console still uses device-local passwords. Supabase MFA factor enrollment, WebView behavior, password recovery, role revocation, live data completeness, cross-project private names, and full server-authorized read/write integration all require end-to-end testing and a safe cutover. Do not advertise this preview as production-ready or invite enrollment yet.

### Baseline comparison and automated checks

The staged MFA sync now compares JSON objects without relying on key order (PostgreSQL `jsonb` can reorder keys), while still treating array order as significant. If the protected remote snapshot and the device snapshot are semantically identical, it records the revision without importing or replacing the local register. A difference, a pending pre-cutover queue, or a different user/project still stops for reconciliation. This is not a full reconciliation implementation and does not quiesce the legacy sync loop.

A CI job now runs the isolated MFA, session lifecycle, sync preservation, invitation, snapshot and cutover-simulation tests on pull requests. These tests use synthetic users and records and do not prove the production legacy permissions are closed. A subsequent live metadata check still found anonymous SELECT on `lab_registers` and authenticated SELECT/UPDATE/TRUNCATE grants on `lab_registers`, `lab_register_history` and `lab_report_months`; effective access also depends on RLS for operations it covers. These legacy grants have not been changed. Coordinated migration and real end-to-end login and authorization checks remain blockers.

### Re-checking a still-valid session

The staged session now checks the server's current MFA/Admin gate before each use of an unexpired access token, so a role revocation blocks the next protected operation rather than waiting for token expiry. A failed check or network error fails closed. This protects only code using the staged session and the AAL2 endpoints; it does not restrict the live legacy endpoints or create a console session.


### Read-only device comparison

The MFA trial can compare the persisted `labSystems.v1` register on the current origin with the protected server register. It sends no local records to the server, renders section-level status only, detects persisted register or pending-count changes during the request, and never applies a merge or changes a queue. Missing or invalid device storage, invalid server snapshots, cancellation and authorization failure fail closed. A match is only a comparison at that moment, not proof of a common ancestor or safe migration. Unsaved in-memory edits, patient names, separate local stores, other origins, browsers and Android app storage are not covered. The server read endpoint remains protected but legacy paths are still broad. No real-user MFA or Android test has been performed. The legacy combine and PBF recovery paths now refuse to proceed if creation of their local restore point fails; this does not make the legacy merge conflict-safe.

### Encrypted device backup (export and verification only)

The local administrator can create an AES-256-GCM encrypted file, using a user-supplied passphrase and PBKDF2-SHA256 (310,000 iterations; fresh salt and nonce). It includes the current in-memory register, locally stored names and travel missions, private-name baseline and pending count. The cloud password is excluded. Creation verifies the ciphertext before download and stops if tracked device data change during encryption. A separate verifier decrypts locally and reports counts without importing. No password or data are sent to a server. No automatic import or full-device restore is implemented; separate browser origins, other devices, private server data and other local stores are not included. Preserve the original device until a recovery is actually tested. Browser download success is not guaranteed, and Android download behaviour needs real-device verification. Browser-local Admin access is not an adequate server security boundary.


### Additive MFA revision-checked write

The main project now has the additive `lab_mfa_admin_write_register` RPC as well as the earlier guarded read. It checks active Admin and AAL2, locks the row, rejects stale revisions and missing top-level sections, and uses the existing revision trigger. Installation and grants were checked without writing a register; isolated tests cover AAL1, AAL2, inactive users and CAS. Legacy table and RPC grants remain unchanged, so this does **not** close bypasses. The function and client are not integrated into the production console; the endpoint has not been tested with a real user's MFA token.

The staged MFA sync can now resolve a lost write response only when a subsequent protected read is at a newer revision and has exactly the sent document. If the read fails or differs, the queue is kept and the outcome remains uncertain. An in-flight later edit is never acknowledged. This does not solve legacy sync or provide automatic merge, and server-side authorization, quiescence of all legacy callers, pre-cutover data reconciliation, and real-user testing are still required.


### Local legacy-operation fence prototype

`legacy-sync-fence.js` is a tested, **unwired** per-page admission/drain primitive. It seals admission synchronously before waiting for already-admitted operations, stays sealed on timeout and refuses reopening while work is active. It does not cancel writes or decide whether a timed-out write committed. It must be installed before all relevant legacy entry points start, and it is not a cross-tab, cross-origin, Android, other-device or server-wide lock. In particular, wrapping only `sync()` is insufficient: direct register operations, vault calls, scheduled callbacks and in-flight requests must be covered. A drain is not proof that legacy queue acknowledgements or remote revisions are safe. Do not connect it to the full console until the complete operation inventory, storage isolation, ambiguity handling, revocation and integration tests are in place.


### Staged entry-point adapter (not loaded)

`legacy-sync-adapter.js` experimentally wraps a checked inventory of register, direct read/write, vault, scheduling and remote-apply exports. It seals before stopping the live timer; the real-module test holds a synthetic in-flight register read open, verifies all listed entries reject, verifies timeout remains closed and confirms the local register and pending count remain unchanged. Any operation in flight at sealing latches `needsReconciliation`, even after it finishes: an earlier write may have committed or acknowledged work, and draining alone cannot resolve its outcome. This adapter is not installed by the app, and its test installs after boot only to exercise the interface: that is **not** a safe production installation point. Code may bypass these exports through closed-over functions, previously held references, other modules (including private names and report sources), other tabs, WebViews or devices. Scheduling, cross-tab storage reloads, per-operation acknowledgment, server-wide access, session transitions and recovery remain unresolved. It must not yet be used to enable sysadmin console access.


### In-flight legacy write finding

A synthetic real-module test now confirms an important activation blocker: an admitted `SY.push` can finish successfully **after** the fence seals and clear the pending counter. The adapter latches `needsReconciliation` only in memory, so a reload can lose that warning. A successful drain therefore does not prove the pre-cutover queue and baseline can safely be adopted. Before activation, preserve a durable, crash-safe transition marker and enough queue/baseline evidence, cover ambiguous writes and cross-tab races, and require explicit reconciliation. The test uses a fake response and no live data. Do not activate the staged adapter as the production login switch.


### Durable transition evidence prototype (not connected)

`cutover-marker.js` stages a fail-closed, verified local marker for the first legacy-to-MFA transition. It records only a pending count, last known revision, number of admitted operations, timestamp and mandatory-review phase; it contains no register contents or credentials. The page fence seals synchronously before the marker is written. A failed or unverifiable write leaves that page sealed, and an existing or corrupt marker requires review rather than replacement. The marker is deliberately never cleared automatically. Tests cover reload, in-flight work, storage errors, malformed evidence and duplicate transition. This is not yet a production guard: old app versions and other tabs can ignore it, browser storage is origin-specific and non-transactional across tabs, a read-back is not a disk durability guarantee, and loss of a marker cannot be distinguished from a first visit. It does not preserve an in-flight document, establish ancestry or authorize access. No client is wired to it; do not infer cross-device safety or enable cutover on this basis alone.


### Protected sync durability hardening

The staged MFA sync now requires an exact, already-persisted device snapshot and verified revision-state storage before clearing a successfully submitted pending queue. If the local state cannot be written/read back, or the saved device document does not match the sent snapshot, it reports `local_durability` and retains the pending queue even if the server may already have committed. It does not force-save over another tab's data. Tests simulate denied and silently ignored revision-state writes and an unavailable saved snapshot. Existing cross-tab races, ambiguous outcomes and legacy server access are not resolved; the staged MFA sync is still not connected to the full console. Browser storage read-back is not an atomic multi-key transaction or proof of durable disk flush.


### Legacy queue acknowledgment improvement

The existing legacy push now checks both the pending count and the exact document serialized at send time before clearing pending work. A synthetic in-flight test covers a counter reset followed by a new edit that happens to restore the same count; the new edit remains pending. This is a narrow preservation improvement, not compare-and-swap: legacy whole-register writes can still overwrite concurrent device changes, server permissions still bypass MFA, and cross-tab and ambiguous-write handling remain unfinished. It does not connect the MFA session to the console.


### Protected sync preflight

Before sending a pending MFA-protected write, the staged sync now checks that the exact outgoing snapshot is already present in device storage. An unsaved snapshot or a divergent saved document stops the write without force-saving or overwriting the other copy. The post-write check is still required, since storage may change during the request. Tests use synthetic snapshots and assert no request is made and the differing copy is untouched. This preflight is not a cross-tab lock or an atomic transaction; another tab can still change storage after the check. It does not connect MFA to the console or close legacy server access.
