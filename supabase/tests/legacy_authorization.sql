-- UNEXECUTED review artifact. This file does not apply migrations.
-- Requires a fully migrated, disposable Supabase-compatible database named
-- jamly_authz_test or jamly_authz_test_<suffix>, including the three
-- 20261210 authorization migrations. Use psql as the database owner:
-- psql <explicit-disposable-target> -v JAMLY_DISPOSABLE_AUTHZ_TEST=true \
--   -v ON_ERROR_STOP=1 -f supabase/tests/legacy_authorization.sql
-- Never run against production, staging with real users, or the default DB.
-- All fixture data and helper functions roll back. No mail or storage API is
-- called. Failure aborts the transaction; psql disconnect also rolls it back.

\set ON_ERROR_STOP on
\if :{?JAMLY_DISPOSABLE_AUTHZ_TEST}
\else
  \echo 'Refusing: explicitly acknowledge a disposable target with -v JAMLY_DISPOSABLE_AUTHZ_TEST=true.'
  \quit 3
\endif
\if :JAMLY_DISPOSABLE_AUTHZ_TEST
\else
  \echo 'Refusing: JAMLY_DISPOSABLE_AUTHZ_TEST must be true.'
  \quit 3
\endif

begin;
set local statement_timeout = '20s';
set local lock_timeout = '3s';

do $$
begin
  if current_database() !~ '^jamly_authz_test(_[a-z0-9]+)?$' then
    raise exception 'Refusing non-disposable database name';
  end if;
  if not exists (
    select 1 from pg_roles where rolname = current_user and (rolsuper or rolbypassrls)
  ) then
    raise exception 'Run fixtures as the disposable database owner with BYPASSRLS';
  end if;
  if to_regprocedure('public.is_current_account_active()') is null then
    raise exception 'Marketplace authorization migration has not been reviewed/applied to this disposable target';
  end if;
  if to_regprocedure('public.admin_set_profile_status(uuid,public.account_status,text)') is null then
    raise exception 'Admin authorization prerequisites are missing';
  end if;
  if exists (select 1 from public.profiles where handle like 'authz-test-%') then
    raise exception 'Fixture namespace already exists; use a fresh disposable target';
  end if;
  if exists (select 1 from auth.users) then
    raise exception 'Use a fresh disposable target with no existing auth users';
  end if;
end;
$$;

-- Helpers are SECURITY INVOKER: each statement runs as the role under test,
-- rather than accidentally bypassing RLS as the fixture owner.
create temporary table authz_test_namespace (unused boolean);

create function pg_temp.assert_true(p_condition boolean, p_label text)
returns void language plpgsql security invoker as $$
begin
  if p_condition is distinct from true then
    raise exception 'FAIL: %', p_label;
  end if;
  raise notice 'PASS: %', p_label;
end;
$$;

create function pg_temp.expect_error(p_statement text, p_states text[], p_label text)
returns void language plpgsql security invoker as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlstate = any(p_states) then
      raise notice 'PASS: % (SQLSTATE %)', p_label, sqlstate;
      return;
    end if;
    raise exception 'FAIL: % (unexpected SQLSTATE %)', p_label, sqlstate;
  end;
  raise exception 'FAIL: % (operation unexpectedly succeeded)', p_label;
end;
$$;

-- UPDATE/DELETE denial may be a 42501 error or an RLS-filtered zero-row result.
-- Both are safe; a statement that changes even one row fails the whole suite.
create function pg_temp.expect_no_change(p_statement text, p_label text)
returns void language plpgsql security invoker as $$
declare
  affected bigint;
begin
  begin
    execute p_statement;
    get diagnostics affected = row_count;
  exception when insufficient_privilege then
    raise notice 'PASS: % (SQLSTATE 42501)', p_label;
    return;
  end;
  if affected <> 0 then
    raise exception 'FAIL: % (% rows changed)', p_label, affected;
  end if;
  raise notice 'PASS: % (zero rows)', p_label;
end;
$$;

create function pg_temp.actor(p_id uuid)
returns void language plpgsql security invoker as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_id::text, ''), true);
  perform set_config('request.jwt.claim.role', current_user, true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_id, 'role', current_user
  )::text, true);
end;
$$;

do $$
declare
  temp_schema name;
begin
  select nspname into strict temp_schema from pg_namespace where oid = pg_my_temp_schema();
  execute format('grant usage on schema %I to anon, authenticated, service_role', temp_schema);
  execute format('grant execute on all functions in schema %I to anon, authenticated, service_role', temp_schema);
end;
$$;

-- Fixed IDs/names are intentionally local fixtures, never production actors.
insert into auth.users (
  id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  'authenticated', 'authenticated', 'authz-test-' || name || '@example.invalid',
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('handle', 'authz-test-' || name, 'full_name', 'Authorization Test ' || name),
  now(), now()
from (values
  (1, 'super'), (2, 'moderator'), (3, 'analyst'), (4, 'seller'),
  (5, 'buyer'), (6, 'other'), (7, 'support'), (8, 'finance'), (9, 'suspended')
) as actors(n, name);

select pg_temp.assert_true(
  (select count(*) = 9 from public.profiles where handle like 'authz-test-%'),
  'auth user trigger creates all fixture profiles'
);

insert into public.admin_accounts (user_id, role, is_active)
values
  ('a0000000-0000-4000-8000-000000000001', 'super_admin', true),
  ('a0000000-0000-4000-8000-000000000002', 'moderator', true),
  ('a0000000-0000-4000-8000-000000000003', 'analyst', true),
  ('a0000000-0000-4000-8000-000000000007', 'support', true),
  ('a0000000-0000-4000-8000-000000000008', 'finance', true);

select pg_temp.actor('a0000000-0000-4000-8000-000000000001');
update public.profiles set account_status = 'suspended'
where id = 'a0000000-0000-4000-8000-000000000009';

insert into public.listings (
  id, creator_id, title, category, genre, price, description,
  audio_preview_url, cover_image_url, license_type, is_active,
  price_non_exclusive, price_unlimited, price_exclusive,
  delivery_mp3_path, delivery_unlimited_path, delivery_exclusive_path, exclusive_sold
)
values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004',
   'Authorization test service', 'Mixing', 'Test', 120, 'Disposable service fixture',
   '/authz-test/preview.mp3', '/authz-test/cover.png', 'Service', true,
   null, null, null, null, null, null, false),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004',
   'Authorization test beat', 'Beat', 'Test', 49, 'Disposable beat fixture',
   '/authz-test/preview.mp3', '/authz-test/cover.png', 'Basic Lease', true,
   49, 99, 199, 'authz-test/mp3/file.mp3', 'authz-test/unlimited/file.zip', 'authz-test/exclusive/file.zip', false),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004',
   'Authorization test inactive service', 'Mixing', 'Test', 120, 'Disposable inactive fixture',
   '/authz-test/preview.mp3', '/authz-test/cover.png', 'Service', false,
   null, null, null, null, null, null, false),
  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004',
   'Authorization test sold beat', 'Beat', 'Test', 49, 'Disposable sold fixture',
   '/authz-test/preview.mp3', '/authz-test/cover.png', 'Basic Lease', false,
   49, 99, 199, 'authz-test/mp3/file.mp3', 'authz-test/unlimited/file.zip', 'authz-test/exclusive/file.zip', true);

insert into public.conversations (id, buyer_id, artist_id, listing_id)
values
  ('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000009',
   'a0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000001');

insert into public.order_requests (id, listing_id, buyer_id, creator_id, message, budget)
values ('d0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
  'a0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000004',
  'Suspended account existing order fixture', 120);

insert into public.reports (id, reported_by, target_type, target_id, reason, internal_notes)
values ('f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005',
  'user', 'a0000000-0000-4000-8000-000000000004', 'Disposable report fixture', 'Internal fixture note');
insert into public.support_tickets (id, requester_id, category, subject, body, internal_notes)
values ('f0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000005',
  'technical', 'Disposable ticket', 'Disposable support-ticket fixture', 'Internal support fixture note');

-- ACL invariants cover every overload, rather than only the current HTTP path.
select pg_temp.assert_true(
  (select count(*) >= 2 and bool_and(
    not has_function_privilege('anon', p.oid, 'execute')
    and not has_function_privilege('authenticated', p.oid, 'execute')
    and has_function_privilege('service_role', p.oid, 'execute')
  ) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'join_waitlist'),
  'all join_waitlist overloads require service role'
);
select pg_temp.assert_true(
  (select count(*) >= 2 and bool_and(
    not has_function_privilege('anon', p.oid, 'execute')
    and not has_function_privilege('authenticated', p.oid, 'execute')
    and has_function_privilege('service_role', p.oid, 'execute')
  ) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('verify_waitlist_entry', 'enqueue_email')),
  'verification and email producers require service role'
);
select pg_temp.assert_true(
  not has_function_privilege('authenticated',
    'public.purchase_listing_license(uuid,public.license_tier,text)', 'execute')
  and not has_function_privilege('anon',
    'public.purchase_listing_license(uuid,public.license_tier,text)', 'execute'),
  'legacy text purchase signature cannot execute from either browser role'
);
select pg_temp.assert_true(
  not has_function_privilege('authenticated',
    'public.admin_set_profile_status(uuid,public.account_status)', 'execute'),
  'legacy two-argument status signature cannot bypass reason or audit workflow'
);

-- Analyst: valid read capabilities remain, but admin escalation/moderation fail.
set local role authenticated;
select pg_temp.actor('a0000000-0000-4000-8000-000000000001');
select pg_temp.expect_error($sql$
  select public.admin_set_admin_role('a0000000-0000-4000-8000-000000000001', 'admin', true, 'Self role change rejected')
$sql$, array['42501'], 'super-admin cannot change its own role');
select public.admin_set_admin_role(
  'a0000000-0000-4000-8000-000000000008', 'finance', true, 'Confirm disposable finance role'
);
select pg_temp.assert_true(
  (select role = 'finance' and is_active from public.admin_accounts
    where user_id = 'a0000000-0000-4000-8000-000000000008'),
  'super-admin can manage another account through guarded RPC'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.admin_audit_log
    where action = 'admin.role_change' and actor_id = auth.uid()
      and target_id = 'a0000000-0000-4000-8000-000000000008'
      and reason = 'Confirm disposable finance role'),
  'role RPC appends an atomic matching audit record'
);
select pg_temp.actor('a0000000-0000-4000-8000-000000000003');
select pg_temp.assert_true(public.admin_has('user.view'), 'analyst retains user.view');
select pg_temp.assert_true(not public.admin_has('admin.manage'), 'analyst lacks admin.manage');
select pg_temp.assert_true(not public.admin_has('user.moderate'), 'analyst lacks user.moderate');
select pg_temp.assert_true(public.is_admin(auth.uid()), 'legacy self-admin check still works');
select pg_temp.assert_true(not public.is_admin('a0000000-0000-4000-8000-000000000001'),
  'is_admin cannot enumerate another admin');
select pg_temp.assert_true(
  (select count(*) > 0 from public.admin_accounts), 'analyst retains permitted admin roster reads'
);
select pg_temp.expect_no_change($sql$
  update public.admin_accounts set role = 'super_admin'
  where user_id = 'a0000000-0000-4000-8000-000000000003'
$sql$, 'analyst cannot promote itself by direct UPDATE');
select pg_temp.expect_no_change($sql$
  delete from public.admin_accounts where user_id = 'a0000000-0000-4000-8000-000000000003'
$sql$, 'analyst cannot delete its admin account');
select pg_temp.expect_error($sql$
  insert into public.admin_accounts (user_id, role)
  values ('a0000000-0000-4000-8000-000000000006', 'super_admin')
$sql$, array['42501'], 'analyst cannot grant a role by direct INSERT');
select pg_temp.expect_error($sql$
  select public.admin_set_admin_role('a0000000-0000-4000-8000-000000000006', 'super_admin', true, 'Not authorized')
$sql$, array['42501'], 'analyst cannot grant roles by RPC');
select pg_temp.expect_error($sql$
  select public.admin_set_profile_status('a0000000-0000-4000-8000-000000000006', 'suspended', 'Not authorized')
$sql$, array['42501'], 'analyst cannot moderate through current RPC');
select pg_temp.expect_error($sql$
  select public.admin_set_profile_status('a0000000-0000-4000-8000-000000000006'::uuid, 'suspended'::public.account_status)
$sql$, array['42501', '42725'], 'legacy status call is denied or rejected as ambiguous before execution');
select pg_temp.expect_no_change($sql$
  update public.profiles set account_status = 'suspended'
  where id = 'a0000000-0000-4000-8000-000000000006'
$sql$, 'analyst cannot bypass moderation through profile UPDATE');
select pg_temp.expect_no_change($sql$
  update public.listings set is_active = false
  where id = 'b0000000-0000-4000-8000-000000000001'
$sql$, 'analyst cannot moderate a listing through legacy policy');
select pg_temp.expect_error($sql$
  select public.set_order_status('d0000000-0000-4000-8000-000000000002', 'in_review', 'requested')
$sql$, array['42501'], 'analyst admin membership cannot override order status');

-- Moderator: intended status operation works and records audit atomically.
select pg_temp.actor('a0000000-0000-4000-8000-000000000002');
select pg_temp.expect_error($sql$
  select public.admin_set_profile_status('a0000000-0000-4000-8000-000000000006', 'suspended', null)
$sql$, array['22023'], 'restriction requires a reason');
select pg_temp.expect_error($sql$
  select public.admin_set_profile_status('a0000000-0000-4000-8000-000000000002', 'suspended', 'Self restriction rejected')
$sql$, array['42501'], 'moderator cannot restrict itself');
select pg_temp.expect_error($sql$
  select public.admin_set_profile_status('a0000000-0000-4000-8000-000000000001', 'suspended', 'Last super-admin rejected')
$sql$, array['42501'], 'last active super-admin cannot be restricted');
select public.admin_set_profile_status(
  'a0000000-0000-4000-8000-000000000006', 'suspended', 'Authorization regression fixture'
);
select pg_temp.assert_true(
  (select account_status = 'suspended' from public.profiles
    where id = 'a0000000-0000-4000-8000-000000000006'),
  'moderator can restrict another ordinary account with a reason'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.admin_audit_log
    where actor_id = auth.uid() and action = 'user.status_change'
      and target_id = 'a0000000-0000-4000-8000-000000000006'
      and reason = 'Authorization regression fixture'),
  'status change appends one matching audit record'
);
select public.admin_set_profile_status(
  'a0000000-0000-4000-8000-000000000006', 'active', 'Restore disposable fixture'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.reports where id = 'f0000000-0000-4000-8000-000000000001'
    and internal_notes = 'Internal fixture note'),
  'report.resolve capability retains internal moderation reads'
);

-- Buyer: normal service creation and the JSONB license RPC remain usable.
select pg_temp.actor('a0000000-0000-4000-8000-000000000005');
select pg_temp.assert_true(public.is_current_account_active(), 'ordinary active account accepted');
select pg_temp.expect_error($sql$
  select public.record_admin_action('test.forge', 'profile', auth.uid()::text)
$sql$, array['42501'], 'ordinary account cannot forge an admin audit record');
select pg_temp.expect_error($sql$
  select public.verify_waitlist_entry('caller-selected-proof')
$sql$, array['42501'], 'authenticated caller cannot verify a chosen proof directly');
select pg_temp.expect_error($sql$
  select public.enqueue_email('waitlist_verification', 'authz-test@example.invalid', 'Not authorized')
$sql$, array['42501'], 'authenticated caller cannot enqueue arbitrary email');
select pg_temp.expect_error($sql$
  select * from public.join_waitlist(
    p_email => 'authz-test-proof@example.invalid', p_accepted_terms => true,
    p_verification_token_hash => 'caller-selected-proof', p_launch_signal => '{}'::jsonb
  )
$sql$, array['42501'], 'authenticated caller cannot issue waitlist verification proof');
select pg_temp.assert_true(
  (select count(*) = 0 from public.reports where id = 'f0000000-0000-4000-8000-000000000001'),
  'reporter cannot read base report rows containing internal notes'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.my_reports where id = 'f0000000-0000-4000-8000-000000000001'),
  'reporter can track its report through the safe projection'
);
select pg_temp.expect_error($sql$
  select internal_notes from public.my_reports
$sql$, array['42703'], 'report projection does not expose internal notes');
select pg_temp.assert_true(
  (select count(*) = 0 from public.support_tickets where id = 'f0000000-0000-4000-8000-000000000002'),
  'requester cannot read base support rows containing internal notes'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.my_support_tickets where id = 'f0000000-0000-4000-8000-000000000002'),
  'requester can read its safe ticket projection'
);
select pg_temp.expect_error($sql$
  select internal_notes from public.my_support_tickets
$sql$, array['42703'], 'support projection does not expose internal notes');
select pg_temp.expect_error($sql$
  insert into public.reports (reported_by, target_type, target_id, reason, status, internal_notes)
  values (auth.uid(), 'user', 'a0000000-0000-4000-8000-000000000004',
    'Caller-owned workflow rejected', 'resolved', 'Caller-owned internal note')
$sql$, array['42501'], 'reporter cannot seed resolved workflow/internal fields');
insert into public.reports (id, reported_by, target_type, target_id, reason)
values ('f0000000-0000-4000-8000-000000000003', auth.uid(), 'user',
  'a0000000-0000-4000-8000-000000000004', 'Legitimate new report fixture');
select pg_temp.assert_true(
  (select status = 'pending' from public.my_reports where id = 'f0000000-0000-4000-8000-000000000003'),
  'ordinary report creation remains available with safe workflow defaults'
);
select pg_temp.expect_error($sql$
  insert into public.support_tickets (requester_id, category, subject, body, status, internal_notes)
  values (auth.uid(), 'technical', 'Forged ticket', 'Caller-owned workflow rejected',
    'resolved', 'Caller-owned internal note')
$sql$, array['42501'], 'requester cannot seed support workflow/internal fields');
insert into public.support_tickets (id, requester_id, category, subject, body)
values ('f0000000-0000-4000-8000-000000000004', auth.uid(), 'technical',
  'Legitimate ticket', 'Legitimate new support-ticket fixture');
select pg_temp.assert_true(
  (select status = 'open' from public.my_support_tickets where id = 'f0000000-0000-4000-8000-000000000004'),
  'ordinary support creation remains available with safe workflow defaults'
);
select pg_temp.expect_error($sql$
  update public.profiles set handle_updated_at = now() - interval '1 year' where id = auth.uid()
$sql$, array['42501'], 'ordinary account cannot reset its handle cooldown timestamp');
update public.profiles set bio = 'Legitimate profile edit fixture' where id = auth.uid();
select pg_temp.assert_true(
  (select bio = 'Legitimate profile edit fixture' from public.profiles where id = auth.uid()),
  'ordinary profile content editing remains available'
);
insert into public.order_requests (id, listing_id, buyer_id, creator_id, message, budget)
values ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  auth.uid(), 'a0000000-0000-4000-8000-000000000004', 'Legitimate service request', 120);
select pg_temp.assert_true(
  (select status = 'requested' and payment_status = 'unpaid' and license_tier = 'service'
      and license_price is null and paid_at is null and delivered_at is null
   from public.order_requests where id = 'd0000000-0000-4000-8000-000000000001'),
  'service request starts unpaid/requested with no forged payment metadata'
);
select pg_temp.expect_error($sql$
  insert into public.order_requests (listing_id, buyer_id, creator_id, status, payment_status, budget)
  values ('b0000000-0000-4000-8000-000000000001', auth.uid(),
    'a0000000-0000-4000-8000-000000000004', 'delivered', 'paid', 999999)
$sql$, array['42501'], 'buyer cannot insert paid/delivered service history');
select pg_temp.expect_error($sql$
  insert into public.order_requests (listing_id, buyer_id, creator_id, license_price, license_snapshot, paid_at)
  values ('b0000000-0000-4000-8000-000000000001', auth.uid(),
    'a0000000-0000-4000-8000-000000000004', 999, '{"version":"forged"}', now())
$sql$, array['42501'], 'buyer cannot insert server-owned price/snapshot/payment timestamp');
select pg_temp.expect_error($sql$
  select public.purchase_listing_license('b0000000-0000-4000-8000-000000000002', 'exclusive', 'legacy message'::text)
$sql$, array['42501'], 'legacy text purchase cannot take down a beat');
select public.purchase_listing_license(
  'b0000000-0000-4000-8000-000000000002', 'exclusive', '{"version":"authz-test"}'::jsonb
);
select pg_temp.assert_true(
  (select is_active and not exclusive_sold from public.listings
    where id = 'b0000000-0000-4000-8000-000000000002'),
  'current exclusive purchase creates an attempt without closing the listing'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.order_requests
    where buyer_id = auth.uid() and listing_id = 'b0000000-0000-4000-8000-000000000002'
      and license_tier = 'exclusive' and license_price = 199 and payment_status = 'unpaid'),
  'current purchase derives the listing price and stays unpaid'
);
insert into public.messages (id, conversation_id, sender_id, body)
values ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
  auth.uid(), 'Authorized buyer message');
select pg_temp.assert_true(
  (select count(*) = 1 from public.messages where id = 'e0000000-0000-4000-8000-000000000001'),
  'conversation participant can send and read a message'
);

-- Seller: inactive listings stay manageable, but sold state is server-owned.
select pg_temp.actor('a0000000-0000-4000-8000-000000000004');
select pg_temp.assert_true(
  (select count(*) = 1 from public.listings where id = 'b0000000-0000-4000-8000-000000000003'),
  'creator can read its inactive unsold listing'
);
update public.listings set is_active = true where id = 'b0000000-0000-4000-8000-000000000003';
select pg_temp.assert_true(
  (select is_active from public.listings where id = 'b0000000-0000-4000-8000-000000000003'),
  'creator can republish its inactive unsold listing'
);
update public.listings set is_active = false where id = 'b0000000-0000-4000-8000-000000000003';
select pg_temp.assert_true(
  (select not is_active from public.listings where id = 'b0000000-0000-4000-8000-000000000003'),
  'creator can unpublish and still read its listing'
);
select pg_temp.expect_error($sql$
  update public.listings set exclusive_sold = false, is_active = true
  where id = 'b0000000-0000-4000-8000-000000000004'
$sql$, array['42501'], 'creator cannot reset exclusive sale state');
update public.messages set is_read = true where id = 'e0000000-0000-4000-8000-000000000001';
select pg_temp.assert_true(
  (select is_read from public.messages where id = 'e0000000-0000-4000-8000-000000000001'),
  'recipient can mark a message read'
);
select pg_temp.expect_error($sql$
  update public.messages set body = 'Tampered body' where id = 'e0000000-0000-4000-8000-000000000001'
$sql$, array['42501', 'P0001'], 'recipient cannot rewrite message content');

-- Nonparticipant cannot read/send in someone else's conversation.
select pg_temp.actor('a0000000-0000-4000-8000-000000000006');
select pg_temp.assert_true(
  (select count(*) = 0 from public.messages where conversation_id = 'c0000000-0000-4000-8000-000000000001'),
  'nonparticipant sees no private messages'
);
select pg_temp.expect_error($sql$
  insert into public.messages (conversation_id, sender_id, body)
  values ('c0000000-0000-4000-8000-000000000001', auth.uid(), 'Not a participant')
$sql$, array['42501'], 'nonparticipant cannot send into a private conversation');

-- Suspended identities keep deliberately permitted reads but lose writes/RPCs.
select pg_temp.actor('a0000000-0000-4000-8000-000000000009');
select pg_temp.assert_true(not public.is_current_account_active(), 'suspended account rejected by active helper');
select pg_temp.expect_error($sql$
  insert into public.messages (conversation_id, sender_id, body)
  values ('c0000000-0000-4000-8000-000000000002', auth.uid(), 'Suspended participant write')
$sql$, array['42501'], 'suspended participant cannot send messages');
select pg_temp.expect_error($sql$
  insert into public.listings (creator_id, title, category, genre, price, description,
    audio_preview_url, cover_image_url, license_type)
  values (auth.uid(), 'Suspended listing', 'Mixing', 'Test', 120, 'Should be rejected',
    '/authz-test/preview.mp3', '/authz-test/cover.png', 'Service')
$sql$, array['42501'], 'suspended account cannot publish a listing');
select pg_temp.expect_error($sql$
  insert into public.order_requests (listing_id, buyer_id, creator_id, message, budget)
  values ('b0000000-0000-4000-8000-000000000001', auth.uid(),
    'a0000000-0000-4000-8000-000000000004', 'Suspended request', 120)
$sql$, array['42501'], 'suspended account cannot create a service request');
select pg_temp.expect_error($sql$
  select public.purchase_listing_license('b0000000-0000-4000-8000-000000000002', 'non_exclusive', '{}'::jsonb)
$sql$, array['42501'], 'suspended account cannot use the current license RPC');
select pg_temp.expect_error($sql$
  select public.set_order_status('d0000000-0000-4000-8000-000000000002', 'cancelled', 'requested')
$sql$, array['42501'], 'suspended participant cannot mutate order status through definer RPC');

-- Intended lower-privilege operational capabilities remain available.
select pg_temp.actor('a0000000-0000-4000-8000-000000000007');
select pg_temp.assert_true(
  (select count(*) = 1 from public.support_tickets where id = 'f0000000-0000-4000-8000-000000000002'
    and internal_notes = 'Internal support fixture note'),
  'support.manage capability retains internal support reads'
);
select pg_temp.actor('a0000000-0000-4000-8000-000000000008');
select pg_temp.assert_true(public.admin_has('order.manage'), 'finance retains intended order.manage capability');
select public.set_order_status('d0000000-0000-4000-8000-000000000001', 'in_review', 'requested');
select pg_temp.assert_true(
  (select status = 'in_review' from public.order_requests where id = 'd0000000-0000-4000-8000-000000000001'),
  'order.manage capability retains intended order override'
);

-- Anonymous public catalogue and aggregate reads must survive hardening.
reset role;
set local role anon;
select pg_temp.actor(null);
select pg_temp.assert_true(
  (select count(*) = 1 from public.listings where id = 'b0000000-0000-4000-8000-000000000002'),
  'anonymous active catalogue read remains available'
);
select pg_temp.assert_true(
  (select count(*) = 0 from public.listings where id = 'b0000000-0000-4000-8000-000000000003'),
  'anonymous catalogue cannot read inactive unsold listing'
);
select pg_temp.assert_true(
  (select count(*) = 1 from public.get_waitlist_stats()),
  'public aggregate waitlist statistics remain available'
);
select pg_temp.expect_error($sql$
  select public.verify_waitlist_entry('caller-selected-proof')
$sql$, array['42501'], 'anonymous caller cannot verify a chosen proof directly');
select pg_temp.expect_error($sql$
  select public.enqueue_email('waitlist_verification', 'authz-test@example.invalid', 'Not authorized')
$sql$, array['42501'], 'anonymous caller cannot enqueue arbitrary email');
select pg_temp.expect_error($sql$
  select * from public.join_waitlist(
    p_email => 'authz-test-proof@example.invalid', p_accepted_terms => true,
    p_verification_token_hash => 'caller-selected-proof', p_launch_signal => '{}'::jsonb
  )
$sql$, array['42501'], 'anonymous caller cannot issue waitlist verification proof');

reset role;
rollback;
\echo 'Authorization regression suite passed; fixtures and helpers rolled back.'
