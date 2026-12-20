# P0 authorization fixes — prepared for review

Prepared: 2026-12-10. **No database was contacted and no migration was applied.** These changes are not active database protections until reviewed, tested in an explicitly authorized disposable target, and deployed together with the compatible application changes.

The historical [codebase audit](CODEBASE_AUDIT.md) remains an assessment of its recorded revision. This document describes the proposed fixes and their verification limits.

## Review artifacts and order

| Order | Artifact | Purpose |
| --- | --- | --- |
| Preflight | [Read-only metadata queries](../supabase/review/p0_authorization_preflight.sql) | Inspect effective policies, all relevant overloads, function/view owners, table/column grants and triggers without reading user rows or function bodies |
| 1 | [Admin authorization migration](../supabase/migrations/20261210000100_harden_admin_authorization.sql) | Capability boundaries, guarded admin commands, internal-field privacy and removal of broad legacy write paths |
| 2 | [Marketplace authorization migration](../supabase/migrations/20261210000200_harden_marketplace_authorization.sql) | Retired purchase RPC, active-account write restrictions, safe service inserts and protected exclusive-sale fields |
| 3 | [Intake RPC authorization migration](../supabase/migrations/20261210000300_harden_intake_rpc_authorization.sql) | Restrict waitlist proof issuance/verification and email enqueue to the trusted server credential |
| Validation | [Prepared SQL regression suite](../supabase/tests/legacy_authorization.sql), [test instructions](../supabase/tests/README.md) | Disposable-target role/grant/behavior assertions; rollback-only fixtures; not executed during this implementation |

The three migrations use explicit transactions and recreate their own named policies/triggers safely. They do not rewrite existing user/order/payment/storage data, delete tables, remove function signatures, change catalogue/profile fields, or apply historical backfills. Do not filename-sort and replay the old migration directory.

## Changes and preserved behavior

### Administrative policies and RPCs

- Removes the legacy admin-account `FOR ALL` policy. Browser roles get SELECT only, guarded by `user.view`; table and column write grants are revoked. This also removes table-level TRUNCATE privileges, which RLS would not filter.
- Replaces broad listing/order/config/badge/waitlist administrative policies with the existing capability contract. Privileged role/status/listing/order changes go through guarded RPCs. Existing own-profile edits, badge styling, public active listings, and public badge reads remain available.
- Changes `is_admin(uuid)` into a self-only compatibility predicate, preserving policies that call `is_admin(auth.uid())` without exposing another account's admin membership through that function.
- Revokes browser execution of the two-argument status RPC and makes its remaining body delegate to the guarded three-argument command. The supported API explicitly supplies `p_reason`, avoiding overload/default dispatch ambiguity.
- Keeps reason, self-action, capability and last-super-admin checks in the authoritative status/role commands. A shared transaction advisory lock serializes role/status removals, with permission rechecks after waiting. These concurrency semantics still require database testing.
- Prevents direct browser changes to profile moderation status, handle cooldown metadata and badge provenance. Invoker-context guards preserve trusted definer commands and automatic rule operations.
- Requires `badge.manage` for badge grant/revoke and records the audit row in the same database transaction; duplicate application audit calls were removed.
- Restricts base report/support reads to authorized staff. Existing `my_reports` and `my_support_tickets` projections retain explicit own-user predicates and SELECT-only grants, excluding internal notes. Ordinary report/ticket creation remains possible; caller-supplied internal workflow fields are rejected.
- Preserves waitlist-manager invitation insertion and the trusted conversion workflow; direct status/access changes use their existing audited commands.

The admin API now requires `user.view`, `listing.moderate`, `order.manage`, or `config.manage` as appropriate. The dashboard obtains the server-checked role, skips forbidden panel requests, hides unavailable actions, and collects a written restriction reason in a focus-stable dialog. Restricted operators receive null retention metadata and a blank plan display rather than fabricated standard-plan defaults; super-admin plan reads and management remain available.

### Marketplace and participant writes

- Revokes the obsolete text purchase overload from PUBLIC, anonymous, authenticated and service roles and replaces its old unsafe body with a rejecting invoker function. It cannot mark a listing sold even if somebody later mistakenly restores execution. No current repository caller uses this signature; external legacy callers must migrate to snapshot checkout.
- Preserves the supported JSONB checkout's price/snapshot/unpaid-order behavior and adds an explicit active-account check because SECURITY DEFINER bypasses ordinary RLS.
- Adds restrictive active-account checks to ordinary marketplace, messaging, following, collaboration, notification/badge writes and writes within the five JAMLY storage buckets. Public/history SELECT behavior remains unchanged. Missing-profile recovery INSERT remains possible.
- Rejects direct paid/delivered service inserts and caller-owned price/payment/snapshot fields while retaining the ordinary requested/unpaid service brief/budget path. It does not implement service checkout or convert a proposed budget into settled revenue.
- Prevents direct browser creation/reset of `exclusive_sold`; trusted settlement and the capability-checked audited release RPC retain their owner-context paths.
- Adds creator-owner SELECT for inactive listings so management and update/RETURNING can work after unpublishing. Public active-listing predicates remain unchanged.
- Uses `order.manage` for privileged order transitions and `listing.moderate` for manual exclusive release. Actor authorization precedes no-op/concurrency status responses, and privileged changes write an audit record atomically.

### Trusted waitlist/email producers

- Restricts both known `join_waitlist` overloads, `verify_waitlist_entry`, and `enqueue_email` to `service_role`. An unexpected intake overload fails the preflight instead of silently leaving a bypass.
- Updates public HTTP submission/verification and server email enqueue to use `createServiceRoleClient`. There is no anonymous credential fallback for those writes. Missing server configuration returns unavailable/no enqueue rather than using the legacy public RPC grant.
- Retains HTTP rate limits, validation, server-generated random proof, hashed storage and raw-token email delivery. Submission rejects nonobject JSON and string-valued consent; malformed referral fields no longer trigger an uncaught string operation.
- Preserves anonymous aggregate stats and existing email rendering/inline delivery behavior. Outbox table/column mutation privileges are also removed from browser roles; trusted delivery-state updates retain service access.

## Review prerequisites and deployment compatibility

1. **Verify the existing baseline.** These are incremental migrations for the repository's complete August baseline: schema plus security hardening, rate limits, waitlist, badges, admin RBAC, email outbox, payments/amount validation, and August 28 beta/retention/waitlist updates. Migration 1 checks required tables/functions; migration 2 checks the admin-policy marker and supported RPCs; migration 3 checks every known intake signature. Their checks are not a full schema checksum.
2. **Inspect actual grants and extra policies.** The fixes address repository-defined legacy names/signatures and explicit browser roles `anon`/`authenticated`. Additional deployment-specific roles, permissive policies, exposed functions or inherited grants require review. Verify RLS is enabled and owner/BYPASSRLS behavior matches the intended Supabase deployment.
3. **Verify trusted ownership.** SECURITY DEFINER functions and the own-user projected views must be owned by trusted nonbrowser roles. Invoker triggers deliberately use the actual SQL `current_user`, not caller-controlled JWT/GUC flags, to allow trusted commands while rejecting direct browser writes. Custom JWT database roles need an explicit review before receiving table privileges.
4. **Provision the existing server credential.** `SUPABASE_SERVICE_ROLE_KEY` is now required for waitlist join/verify and enqueue as well as existing settlement/status work. Keep it server-only; do not add a public prefix, log its value, or put it in the image/source. Public stats still require only the public client. No environment values were changed or displayed in this implementation.
5. **Treat the application and migrations as a coordinated release.** Explicit three-argument status calls are already compatible with the existing hardened overload. Waitlist service callers need the reviewed service-role grants in migration 3; badge application audits have moved into migration 1. Do not independently deploy the new application against an unverified old database and assume all flows/audits remain available. Use a maintenance/deployment plan that stages the reviewed artifacts together after disposable testing.
6. **Review legacy consumers.** Current application purchase calls use JSONB snapshots. Any external text-purchase/two-argument status clients must be updated; intentionally bypassing the revoked grants is not a supported compatibility strategy. Verify named arguments through PostgREST as well as SQL.

No migration command was run. The read-only preflight and regression suite are artifacts for a later authorized review/test step, not a request to run them against production now.

## Validation evidence

| Check | Result |
| --- | --- |
| TypeScript, no incremental output | Passed after application/test changes |
| ESLint, no automatic fixes | Passed |
| Existing pure/source tests | 58 passed, including both existing JAM Match cases |
| Route authorization tests | 13 passed, using actual handlers with mocked boundary clients; no network or email |
| Email stream/MIME tests | 6 passed; no SMTP delivery |
| Patch whitespace check | Passed |
| Protected files | JAM Match components, route, logic, shared runtime catalogue/configuration inputs and historical SQL checked unchanged |
| Prepared SQL role assertions | Not executed; 76 assertions prepared with disposable-name/empty-auth-user/explicit-acknowledgement guards and final rollback |
| PostgreSQL SQL/PLpgSQL parsing and runtime | Not verified; no parser/server available and no migration/database execution authorized |
| Production build/browser QA | Not rerun; prior audit build was blocked by local native SWC code signing; UI reviewed in source only |

The route tests cover denied capabilities, restriction reasons, explicit overload arguments, trusted-client fail-closed behavior, server-issued proof, unchanged public aggregates and truthful retention visibility. They do not certify RLS, function-owner semantics, grants, concurrency, storage API authorization or PostgREST overload dispatch. The prepared SQL suite and further concurrent-session/HTTP tests remain required before migration approval/deployment.

## Remaining scope and risks

- **JAM Match is untouched.** No matching logic, questions, routes, APIs, signal configuration, shared runtime mappers or database structures were changed. Public catalogue/profile reads are intentionally preserved.
- **Beta eligibility is unchanged.** Database write restrictions enforce suspension/ban through active account status. They do not infer host-dependent beta allowlists. A separate product/access decision is required before converting the host gate into universal DB beta restrictions.
- **Public profile minimization is not changed.** Existing public profile read fields remain as audited to preserve the shared catalogue contract. Broader privacy changes need a separate projection/schema/caller review.
- **Payment correctness remains separate.** This does not fix the webhook fallback signing secret, exclusive settlement race, late payment events, service checkout, immutable historical delivery, refunds, payouts or collaborator accounting. The changes prevent the specified legacy authorization bypasses; they are not a live-commerce readiness certificate.
- **Onboarding recovery remains separate.** The changes close arbitrary proof/enqueue RPC access but do not add a retry worker/resend flow or change the existing HTTP known-email response semantics.
- **Do not roll back by restoring insecure grants.** If future deployment verification fails, roll back the transaction or correct a scoped compatibility issue. Re-enabling the old purchase/body or broad admin policy reopens the audited bypass. A release rollback plan must account for the application/database dependency pair.
