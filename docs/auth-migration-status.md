# Auth migration status

The production `profiles_foundation` migration creates the separate `profiles` table, index, `is_sysadmin` helper and two policies in the main project. It is an additive foundation, not a console login or a protection for legacy data. No profiles or Auth users are created by this migration. Profile administration requires an active authenticated non-anonymous session with AAL2 and a sysadmin profile. The existing `lab_access_members` authority is separate; neither role system synchronizes the other.

The public-schema policy inventory at migration time is:

| Table | Policy | Operation | Principal / predicate |
| --- | --- | --- | --- |
| profiles | profiles_own_read | SELECT | authenticated, own non-anonymous user |
| profiles | profiles_sysadmin_all | ALL | authenticated, `is_sysadmin()` (AAL2) |
| lab_staff | staff reads own row | SELECT | authenticated, own user ID |
| lab_patient_names | names read / write / update / delete | SELECT / INSERT / UPDATE / DELETE | authenticated, `lab_is_staff()` |
| lab_register_history | history read / write | SELECT / INSERT | authenticated, unconditional |
| lab_registers | lab register read | SELECT | authenticated, unconditional |
| lab_registers | lab register read anon | SELECT | anon, unconditional |
| lab_registers | lab register write / update | INSERT / UPDATE | authenticated, unconditional |
| lab_report_months | report months read / write / update / delete | SELECT / INSERT / UPDATE / DELETE | authenticated, unconditional |

`lab_access_members`, `lab_public_snapshot` and `lab_roster_drafts` have RLS enabled but no direct table policies. The policy list is not a complete access audit: grants, security-definer functions, service roles, other projects, views and API routes may provide additional access. Training Revenue is inside the JSON register, so it remains exposed through legacy paths. Do not invite a restricted user or advertise role enforcement until those paths are closed and the replacement clients and offline reconciliation are tested. The separate private-names project also requires review.

The connector exposes neither Supabase Auth admin user creation nor the Security Advisor; it also does not expose password minimum or leaked-password settings. A synthetic `.local` address cannot receive password recovery mail. Avoid directly writing Auth internals or replacing the existing enrolled administrator with an unverified duplicate. The established recovery address and MFA factor remain unchanged.
