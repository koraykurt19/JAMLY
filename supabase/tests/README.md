# Authorization regression review artifacts

`legacy_authorization.sql` is prepared for review and **has not been executed**. It does not apply any migration. No database was contacted while preparing it.

The suite requires a disposable Supabase-compatible database containing the existing reviewed schema/migrations and the three new authorization migrations, with the actual intended grants and no existing auth users. Do not relax or add application grants inside the suite: a missing permission for a legitimate workflow should fail visibly. The database must be named `jamly_authz_test` or `jamly_authz_test_<suffix>` and the operator must explicitly pass `JAMLY_DISPOSABLE_AUTHZ_TEST=true`. This guards against accidental use of the default production/staging database. Use an owner with BYPASSRLS for fixture creation; individual assertions switch to `authenticated`/`anon` and use SECURITY INVOKER helpers.

Future execution, after migration review and separate authorization to apply them to a disposable target:

```sh
psql <explicit-disposable-target> \
  -v JAMLY_DISPOSABLE_AUTHZ_TEST=true \
  -v ON_ERROR_STOP=1 \
  -f supabase/tests/legacy_authorization.sql
```

The target placeholder must be an explicitly selected disposable connection. Do not place connection credentials in version control or logs. The suite seeds deterministic `example.invalid` users, catalogue records, service orders and conversations inside one transaction, and ends with `ROLLBACK`. No mail/storage HTTP API is called. `ON_ERROR_STOP` aborts on a failed assertion; disconnection rolls back an aborted transaction as well.

## Review matrix

| Boundary | Negative cases | Preserved positive cases |
| --- | --- | --- |
| Admin capabilities and legacy policies | Analyst direct role INSERT/UPDATE/DELETE and role RPC; analyst profile/listing moderation; other-user `is_admin` lookup; super-admin self-role change | Analyst `user.view`, admin roster read, self-admin predicate; super-admin manages another role through audited RPC |
| Profile status RPC | Legacy two-argument execution; analyst current RPC; missing restriction reason; self restriction; last-super-admin restriction | Moderator restrict/restore ordinary user with exact audit record |
| Profile and audit fields | Ordinary cooldown timestamp reset and forged audit entry | Ordinary bio editing |
| Report/support privacy and workflow | Own base-row reads/internal projection columns; forged status/internal-note INSERT | Safe own projections, legitimate report/ticket creation, capability-based internal staff reads |
| Service order INSERT | Forged paid/delivered status, arbitrary server-owned price/snapshot/payment timestamp | Buyer request defaults to unpaid/requested with no payment metadata |
| Legacy/current beat purchase | Text overload execution; suspended current-RPC execution | JSONB RPC derives price, creates unpaid attempt and leaves exclusive listing active |
| Listing lifecycle | Direct creator reset of exclusive sale state; suspended publish | Creator inactive read, republish, unpublish and continued management |
| Messaging | Nonparticipant read/send, recipient content rewrite, suspended participant send | Participant text send/read and recipient read-state update |
| Definer order status | Analyst override and suspended participant status mutation | Finance order.manage override remains available; broader state-machine/payment tests are separate |
| Trusted waitlist/email producers | Every join overload denies anon/auth; verify/enqueue deny anon/auth; anonymous direct verification/enqueue calls | Every producer signature grants service_role; public aggregate stats still execute |
| Public catalogue | Anonymous inactive unsold listing read | Anonymous active listing remains readable, preserving public discovery inputs |

## Limits and next checks

- SQL syntax/permissions/behavior still require execution against the reviewed disposable migration target. Source/static checks alone cannot certify PostgreSQL RLS or SECURITY DEFINER semantics.
- This suite intentionally does not apply migrations, call live Supabase, send email, settle payments, upload bytes, prune data, or change JAM Match fixtures/logic/routes/schema.
- Storage object upload/download paths, full collaboration member writes, badge operations, concurrent super-admin changes and provider settlement need additional targeted integration cases before deployment. Existing unit tests remain complementary.
- A rollback-based suite exercises normal authorization but is not a substitute for concurrent-session tests or PostgREST dispatch tests. Explicitly verify legacy/current RPC signatures through PostgREST after database-level tests pass.
- The legacy two-argument status invocation accepts either permission denial or overload ambiguity, because the retained three-argument signature has a default. A separate exact-signature ACL assertion still requires the obsolete two-argument function to be nonexecutable for authenticated callers; supported application callers supply all three arguments.
- Fresh-install and upgrade migration order must be reviewed outside this suite. Do not filename-sort and blindly replay historical migrations.
