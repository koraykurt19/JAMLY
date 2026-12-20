-- REVIEW DRAFT ONLY: prepared 2026-12-10; not applied by the coding agent.
-- Apply after the complete August 2026 baseline (including RBAC, badges,
-- waitlist, beta and retention controls), before 20261210000200 and 00300.
-- This migration changes authorization, not catalogue/profile read contracts,
-- existing data, JAM Match code, or any JAM Match database structure.
-- Existing SECURITY DEFINER owners must be trusted non-browser roles.
-- Deploy the accompanying API changes together: status calls include p_reason;
-- badge RPCs now record their own audit entry atomically.

begin;

-- Fail atomically rather than silently installing only part of the boundary.
do $$
declare
  required_table text;
  required_function text;
begin
  foreach required_table in array array[
    'admin_accounts', 'profiles', 'listings', 'order_requests', 'reports',
    'support_tickets', 'platform_skills', 'platform_settings', 'admin_audit_log',
    'badge_definitions', 'badge_awards', 'waitlist_entries', 'waitlist_referrals',
    'waitlist_events', 'launch_invites', 'profile_beta_access', 'profile_retention_settings'
  ] loop
    if to_regclass('public.' || required_table) is null then
      raise exception 'Missing authorization prerequisite table: %', required_table;
    end if;
  end loop;
  foreach required_function in array array[
    'public.admin_has(text)', 'public.current_admin_role()',
    'public.admin_set_profile_status(uuid,public.account_status,text)',
    'public.admin_set_admin_role(uuid,public.admin_role,boolean,text)',
    'public.resolve_report(uuid,text,text,text)',
    'public.admin_set_waitlist_status(uuid,public.waitlist_status,text)',
    'public.admin_set_beta_access(uuid,boolean,text)',
    'public.admin_set_retention_plan(uuid,text,text)'
  ] loop
    if to_regprocedure(required_function) is null then
      raise exception 'Missing authorization prerequisite function: %', required_function;
    end if;
  end loop;
end;
$$;

-- Surviving historical policies may still call is_admin(auth.uid()). Keep that
-- self check executable, but never answer questions about arbitrary accounts.
create or replace function public.is_admin(p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(p_user_id = auth.uid(), false)
    and public.current_admin_role() is not null;
$$;
revoke all on function public.is_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_admin(uuid) to authenticated;

create or replace function public.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.current_admin_role() is not null;
$$;
revoke all on function public.is_current_user_admin() from public, anon, authenticated;
grant execute on function public.is_current_user_admin() to authenticated;

-- Table DML is not a substitute for the guarded role/status/fulfillment RPCs.
drop policy if exists "Admins can manage admin accounts" on public.admin_accounts;
drop policy if exists "Admins can read admin accounts" on public.admin_accounts;
drop policy if exists "Capability readers can read admin accounts" on public.admin_accounts;
create policy "Capability readers can read admin accounts"
  on public.admin_accounts for select to authenticated
  using (public.admin_has('user.view'));
-- TRUNCATE is not row-filtered by RLS either; browser roles need SELECT only.
revoke all on public.admin_accounts from public, anon, authenticated;
grant select on public.admin_accounts to authenticated;

drop policy if exists "Admins can update account status" on public.profiles;
drop policy if exists "Admins can moderate listings" on public.listings;
drop policy if exists "Admins can update request status" on public.order_requests;

-- Keep owner listing edits and all public/catalogue SELECT policies intact.
-- Privileged listing/order writes must use the capability-checked definer RPCs.
drop policy if exists "Admins can read all listings" on public.listings;
create policy "Admins can read all listings"
  on public.listings for select to authenticated
  using (public.admin_has('listing.moderate'));
drop policy if exists "Admins can read all requests" on public.order_requests;
create policy "Admins can read all requests"
  on public.order_requests for select to authenticated
  using (public.admin_has('order.manage'));

-- An ordinary API session, even an admin editing their own profile, cannot
-- change moderation state or reset the handle cooldown. SECURITY INVOKER is
-- deliberate: inside trusted definer RPCs current_user is the function owner;
-- it is not the browser's JWT or a caller-settable request/GUC flag.
create or replace function public.protect_profile_admin_fields()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.account_status is distinct from old.account_status then
      raise exception 'Use the audited account status RPC' using errcode = '42501';
    end if;
    if new.handle is not distinct from old.handle
       and new.handle_updated_at is distinct from old.handle_updated_at then
      raise exception 'Handle cooldown metadata is server-owned' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Replace broad configuration access with the existing capability contract.
drop policy if exists "Admins can manage platform skills" on public.platform_skills;
create policy "Admins can manage platform skills"
  on public.platform_skills for all to authenticated
  using (public.admin_has('config.manage'))
  with check (public.admin_has('config.manage'));
drop policy if exists "Admins can read platform settings" on public.platform_settings;
drop policy if exists "Admins can manage platform settings" on public.platform_settings;
create policy "Admins can manage platform settings"
  on public.platform_settings for all to authenticated
  using (public.admin_has('config.manage'))
  with check (public.admin_has('config.manage'));

-- Reporters/requesters use the intentionally projected views. A safe view does
-- not protect internal_notes if the same account can SELECT the base row.
drop policy if exists "Admins can read reports" on public.reports;
drop policy if exists "Reporters can read their own reports" on public.reports;
drop policy if exists "Report moderators read reports" on public.reports;
create policy "Report moderators read reports"
  on public.reports for select to authenticated
  using (public.admin_has('report.resolve'));
drop policy if exists "Admins can update reports" on public.reports;
revoke update, delete on public.reports from public, anon, authenticated;

create or replace view public.my_reports
with (security_barrier = true, security_invoker = false) as
  select id, target_type, target_id, category, status, created_at, resolved_at
  from public.reports
  where auth.uid() is not null and reported_by = auth.uid();
revoke all on public.my_reports from public, anon, authenticated;
grant select on public.my_reports to authenticated;

drop policy if exists "Requesters read their tickets" on public.support_tickets;
drop policy if exists "Support staff read tickets" on public.support_tickets;
create policy "Support staff read tickets"
  on public.support_tickets for select to authenticated
  using (public.admin_has('support.manage'));
create or replace view public.my_support_tickets
with (security_barrier = true, security_invoker = false) as
  select id, category, subject, body, order_id, status, priority, resolution,
         created_at, updated_at
  from public.support_tickets
  where auth.uid() is not null and requester_id = auth.uid();
revoke all on public.my_support_tickets from public, anon, authenticated;
grant select on public.my_support_tickets to authenticated;

-- Keep the existing report/ticket submission interface, but reject forged
-- internal workflow fields even if an installation granted table-wide INSERT.
create or replace function public.protect_intake_workflow_fields()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.assigned_to is not null or new.internal_notes is not null
       or new.resolution is not null then
      raise exception 'Internal workflow fields are server-owned' using errcode = '42501';
    end if;
    if tg_table_name = 'reports' then
      if new.status <> 'pending' or new.resolved_at is not null
         or new.resolution_action is not null then
        raise exception 'New reports must be pending' using errcode = '42501';
      end if;
      new.priority := case
        when new.category in ('harassment', 'fraud') then 'urgent'
        when new.category in ('copyright', 'stolen_content', 'impersonation') then 'high'
        else 'normal'
      end;
    elsif new.status <> 'open' or new.priority <> 'normal' then
      raise exception 'New support tickets must be open with normal priority' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_report_intake_fields on public.reports;
create trigger protect_report_intake_fields before insert on public.reports
  for each row execute function public.protect_intake_workflow_fields();
drop trigger if exists protect_support_intake_fields on public.support_tickets;
create trigger protect_support_intake_fields before insert on public.support_tickets
  for each row execute function public.protect_intake_workflow_fields();

drop policy if exists "Authenticated users can create reports" on public.reports;
create policy "Authenticated users can create reports"
  on public.reports for insert to authenticated
  with check (
    reported_by = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active')
  );
drop policy if exists "Members open tickets" on public.support_tickets;
create policy "Members open tickets"
  on public.support_tickets for insert to authenticated
  with check (
    requester_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active')
  );

-- Preserve invite creation performed by the existing admin endpoint. Status
-- changes use admin_set_waitlist_status; conversion uses the trusted server.
drop policy if exists "Admins read waitlist entries" on public.waitlist_entries;
create policy "Admins read waitlist entries"
  on public.waitlist_entries for select to authenticated
  using (public.admin_has('waitlist.manage'));
drop policy if exists "Admins manage waitlist entries" on public.waitlist_entries;
revoke update, delete on public.waitlist_entries from public, anon, authenticated;
drop policy if exists "Admins read waitlist referrals" on public.waitlist_referrals;
create policy "Admins read waitlist referrals"
  on public.waitlist_referrals for select to authenticated
  using (public.admin_has('waitlist.manage'));
drop policy if exists "Admins read waitlist events" on public.waitlist_events;
create policy "Admins read waitlist events"
  on public.waitlist_events for select to authenticated
  using (public.admin_has('waitlist.manage'));
drop policy if exists "Admins manage launch invites" on public.launch_invites;
drop policy if exists "Waitlist managers read launch invites" on public.launch_invites;
drop policy if exists "Waitlist managers create launch invites" on public.launch_invites;
create policy "Waitlist managers read launch invites"
  on public.launch_invites for select to authenticated
  using (public.admin_has('waitlist.manage'));
create policy "Waitlist managers create launch invites"
  on public.launch_invites for insert to authenticated
  with check (public.admin_has('waitlist.manage'));
revoke update, delete on public.launch_invites from public, anon, authenticated;

-- Beta and retention state may only be changed through their audited RPCs.
drop policy if exists "Admins manage beta access" on public.profile_beta_access;
drop policy if exists "Admins manage retention settings" on public.profile_retention_settings;
revoke insert, update, delete on public.profile_beta_access, public.profile_retention_settings
  from public, anon, authenticated;

-- Public badge reads remain public without invoking authenticated-only helpers.
drop policy if exists "Badge definitions are public" on public.badge_definitions;
create policy "Badge definitions are public"
  on public.badge_definitions for select to anon, authenticated using (is_active);
drop policy if exists "Admins manage badge definitions" on public.badge_definitions;
create policy "Admins manage badge definitions"
  on public.badge_definitions for all to authenticated
  using (public.admin_has('badge.manage'))
  with check (public.admin_has('badge.manage'));
drop policy if exists "Visible badge awards are public" on public.badge_awards;
create policy "Visible badge awards are public"
  on public.badge_awards for select to anon, authenticated
  using (revoked_at is null and is_visible);
drop policy if exists "Admins manage badge awards" on public.badge_awards;
drop policy if exists "Members and managers read badge awards" on public.badge_awards;
create policy "Members and managers read badge awards"
  on public.badge_awards for select to authenticated
  using (auth.uid() = profile_id or public.admin_has('badge.manage'));
revoke insert, delete on public.badge_awards from public, anon, authenticated;

-- Even a low-privilege admin restyling their own award cannot change provenance.
create or replace function public.protect_badge_award_fields()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (to_jsonb(new) - 'is_visible' - 'display_order')
       is distinct from (to_jsonb(old) - 'is_visible' - 'display_order') then
    raise exception 'Only badge visibility and ordering can be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;


create or replace function public.record_admin_action(
  p_action text,
  p_target_type text,
  p_target_id text default null,
  p_before jsonb default null,
  p_after jsonb default null,
  p_reason text default null,
  p_result text default 'success',
  p_correlation_id uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  new_id bigint;
begin
  if public.current_admin_role() is null then
    raise exception 'Active admin access required to record an action' using errcode = '42501';
  end if;

  insert into public.admin_audit_log (
    actor_id, actor_role, action, target_type, target_id,
    before_summary, after_summary, reason, result, correlation_id
  )
  values (
    auth.uid(), public.current_admin_role(), p_action, p_target_type, p_target_id,
    p_before, p_after, p_reason, coalesce(p_result, 'success'), p_correlation_id
  )
  returning id into new_id;

  return new_id;
end;
$$;

create or replace function public.admin_set_profile_status(
  p_profile_id uuid,
  p_status public.account_status,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  previous public.account_status;
  target_is_admin boolean;
  remaining_super integer;
begin
  if not public.admin_has('user.moderate') then
    raise exception 'You do not have permission to moderate accounts' using errcode = '42501';
  end if;

  if p_profile_id is null or p_status is null then
    raise exception 'Profile and status are required' using errcode = '22023';
  end if;

  -- Shared with role changes, so concurrent removals cannot count each other.
  perform pg_catalog.pg_advisory_xact_lock(178628628, 1);
  -- Recheck after waiting: another administrator may have revoked this actor.
  if not public.admin_has('user.moderate') then
    raise exception 'You do not have permission to moderate accounts' using errcode = '42501';
  end if;

  if p_profile_id = auth.uid() then
    raise exception 'You cannot change your own account status' using errcode = '42501';
  end if;

  select account_status into previous from public.profiles where id = p_profile_id;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  select exists (
    select 1 from public.admin_accounts
    where user_id = p_profile_id and is_active and role = 'super_admin'
  ) into target_is_admin;

  -- Never let the platform lock itself out.
  if target_is_admin and p_status <> 'active' then
    select count(*) into remaining_super
    from public.admin_accounts a
    join public.profiles p on p.id = a.user_id
    where a.is_active and a.role = 'super_admin' and p.account_status = 'active';

    if remaining_super <= 1 then
      raise exception 'Cannot restrict the last active super admin' using errcode = '42501';
    end if;
  end if;

  -- Restricting an account requires a written reason.
  if p_status <> 'active' and (p_reason is null or length(trim(p_reason)) < 3) then
    raise exception 'A reason is required to restrict an account' using errcode = '22023';
  end if;

  update public.profiles set account_status = p_status where id = p_profile_id;

  perform public.record_admin_action(
    'user.status_change', 'profile', p_profile_id::text,
    jsonb_build_object('account_status', previous),
    jsonb_build_object('account_status', p_status),
    p_reason
  );
end;
$$;

-- Keep the old signature as a non-browser compatibility shim. The new API
-- always supplies p_reason, avoiding PostgREST overload/default ambiguity.
create or replace function public.admin_set_profile_status(
  p_profile_id uuid,
  p_status public.account_status
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.admin_set_profile_status(p_profile_id, p_status, null::text);
end;
$$;
revoke all on function public.admin_set_profile_status(uuid, public.account_status)
  from public, anon, authenticated;
revoke all on function public.admin_set_profile_status(uuid, public.account_status, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_profile_status(uuid, public.account_status, text)
  to authenticated;


create or replace function public.admin_set_admin_role(
  p_profile_id uuid,
  p_role public.admin_role,
  p_is_active boolean default true,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  previous_role public.admin_role;
  remaining_super integer;
begin
  if not public.admin_has('admin.manage') then
    raise exception 'Only a super admin can manage admin accounts' using errcode = '42501';
  end if;

  if p_profile_id is null or p_role is null or p_is_active is null then
    raise exception 'Profile, role and active state are required' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(178628628, 1);
  if not public.admin_has('admin.manage') then
    raise exception 'Only a super admin can manage admin accounts' using errcode = '42501';
  end if;

  if p_profile_id = auth.uid() then
    raise exception 'You cannot change your own admin role' using errcode = '42501';
  end if;

  select role into previous_role from public.admin_accounts where user_id = p_profile_id;

  if previous_role = 'super_admin' and (p_role <> 'super_admin' or not p_is_active) then
    select count(*) into remaining_super
    from public.admin_accounts a
    join public.profiles p on p.id = a.user_id
    where a.is_active and a.role = 'super_admin' and p.account_status = 'active';

    if remaining_super <= 1 then
      raise exception 'Cannot remove the last active super admin' using errcode = '42501';
    end if;
  end if;

  insert into public.admin_accounts (user_id, role, is_active, created_by)
  values (p_profile_id, p_role, p_is_active, auth.uid())
  on conflict (user_id) do update set
    role = excluded.role,
    is_active = excluded.is_active,
    updated_at = now();

  perform public.record_admin_action(
    'admin.role_change', 'profile', p_profile_id::text,
    jsonb_build_object('role', previous_role),
    jsonb_build_object('role', p_role, 'is_active', p_is_active),
    p_reason
  );
end;
$$;

create or replace function public.grant_badge(
  p_profile_id uuid,
  p_badge_key text,
  p_reason text default null,
  p_source public.badge_award_source default 'manual',
  p_eligibility_source jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  definition public.badge_definitions;
  award_id uuid;
begin
  if not public.admin_has('badge.manage') then
    raise exception 'Badge manage capability is required' using errcode = '42501';
  end if;

  select * into definition from public.badge_definitions where key = p_badge_key;
  if not found then
    raise exception 'Unknown badge' using errcode = 'P0002';
  end if;
  if not definition.is_active then
    raise exception 'This badge is not active' using errcode = '22023';
  end if;

  insert into public.badge_awards (
    profile_id, badge_key, source, eligibility_source, award_reason, awarded_by
  )
  values (p_profile_id, p_badge_key, p_source, p_eligibility_source, p_reason, auth.uid())
  on conflict (profile_id, badge_key) do update set
    revoked_at = null,
    revoked_by = null,
    revoke_reason = null,
    award_reason = coalesce(excluded.award_reason, public.badge_awards.award_reason),
    awarded_at = now()
  returning id into award_id;

  perform public.record_admin_action(
    'badge.grant', 'profile', p_profile_id::text, null,
    jsonb_build_object('badge_key', p_badge_key, 'source', p_source), p_reason
  );
  return award_id;
end;
$$;

create or replace function public.revoke_badge(
  p_profile_id uuid,
  p_badge_key text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  definition public.badge_definitions;
begin
  if not public.admin_has('badge.manage') then
    raise exception 'Badge manage capability is required' using errcode = '42501';
  end if;

  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A revoke reason is required' using errcode = '22023';
  end if;

  select * into definition from public.badge_definitions where key = p_badge_key;
  if not found then
    raise exception 'Unknown badge' using errcode = 'P0002';
  end if;

  if not definition.revocable then
    raise exception 'This badge cannot be revoked' using errcode = '42501';
  end if;

  update public.badge_awards
  set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = p_reason
  where profile_id = p_profile_id and badge_key = p_badge_key and revoked_at is null;

  if not found then
    raise exception 'Award not found' using errcode = 'P0002';
  end if;

  perform public.record_admin_action(
    'badge.revoke', 'profile', p_profile_id::text, null,
    jsonb_build_object('badge_key', p_badge_key), p_reason
  );
end;
$$;

create or replace function public.get_admin_overview()
returns table (
  total_users bigint,
  active_users bigint,
  suspended_users bigint,
  banned_users bigint,
  admin_users bigint,
  artist_count bigint,
  buyer_count bigint,
  listing_count bigint,
  active_listing_count bigint,
  inactive_listing_count bigint,
  order_count bigint,
  open_order_count bigint,
  reported_content_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.admin_has('user.view') then
    raise exception 'Admin access required'
      using errcode = '42501';
  end if;

  return query
  select
    (select count(*) from public.profiles),
    (select count(*) from public.profiles where account_status = 'active'),
    (select count(*) from public.profiles where account_status = 'suspended'),
    (select count(*) from public.profiles where account_status = 'banned'),
    (select count(*) from public.admin_accounts),
    (select count(*) from public.profiles where role = 'creator'),
    (select count(*) from public.profiles where role = 'buyer'),
    (select count(*) from public.listings),
    (select count(*) from public.listings where is_active = true),
    (select count(*) from public.listings where is_active = false),
    (select count(*) from public.order_requests),
    (select count(*) from public.order_requests where status in ('requested', 'in_review')),
    (select count(*) from public.reports where status in ('pending', 'reviewing'));
end;
$$;

create or replace function public.get_admin_overview_v2()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  result jsonb;
begin
  if not public.admin_has('user.view') then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'active', (select count(*) from public.profiles where account_status = 'active'),
      'suspended', (select count(*) from public.profiles where account_status = 'suspended'),
      'banned', (select count(*) from public.profiles where account_status = 'banned'),
      'creators', (select count(*) from public.profiles where role = 'creator'),
      'buyers', (select count(*) from public.profiles where role = 'buyer'),
      'new_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from public.profiles where created_at > now() - interval '30 days')
    ),
    'waitlist', (
      select jsonb_build_object(
        'total', count(*) filter (where status <> 'blocked'),
        'verified', count(*) filter (where status in ('verified', 'invited', 'converted')),
        'invited', count(*) filter (where status = 'invited'),
        'converted', count(*) filter (where status = 'converted'),
        'flagged', count(*) filter (where array_length(risk_flags, 1) > 0),
        'new_7d', count(*) filter (where created_at > now() - interval '7 days')
      )
      from public.waitlist_entries
    ),
    'listings', jsonb_build_object(
      'total', (select count(*) from public.listings),
      'active', (select count(*) from public.listings where is_active),
      'inactive', (select count(*) from public.listings where not is_active),
      'exclusive_sold', (select count(*) from public.listings where exclusive_sold)
    ),
    'orders', jsonb_build_object(
      'total', (select count(*) from public.order_requests),
      'open', (select count(*) from public.order_requests where status in ('requested', 'in_review')),
      'delivered', (select count(*) from public.order_requests where status = 'delivered'),
      'cancelled', (select count(*) from public.order_requests where status = 'cancelled'),
      'awaiting_payment', (select count(*) from public.order_requests where payment_status = 'unpaid')
    ),
    'finance', jsonb_build_object(
      'gmv', (
        select coalesce(sum(coalesce(license_price, budget, 0)), 0)
        from public.order_requests
        where payment_status = 'paid'
      ),
      'gmv_30d', (
        select coalesce(sum(coalesce(license_price, budget, 0)), 0)
        from public.order_requests
        where payment_status = 'paid' and paid_at > now() - interval '30 days'
      ),
      'refunded', (
        select count(*) from public.order_requests
        where payment_status in ('refunded', 'partially_refunded')
      ),
      'disputed', (
        select count(*) from public.order_requests
        where payment_status in ('disputed', 'chargeback')
      )
    ),
    'moderation', jsonb_build_object(
      'reports_open', (select count(*) from public.reports where status in ('pending', 'reviewing')),
      'reports_urgent', (select count(*) from public.reports where priority = 'urgent' and status <> 'resolved'),
      'tickets_open', (select count(*) from public.support_tickets where status in ('open', 'in_progress')),
      'badges_awarded', (select count(*) from public.badge_awards where revoked_at is null)
    ),
    'admins', jsonb_build_object(
      'total', (select count(*) from public.admin_accounts where is_active),
      'super_admins', (select count(*) from public.admin_accounts where is_active and role = 'super_admin')
    ),
    'generated_at', now()
  ) into result;

  -- Counts remain useful to permitted operators without exposing unrelated
  -- financial, waitlist or roster summaries to every user.view role.
  if not public.admin_has('finance.view') then result := result - 'finance'; end if;
  if not public.admin_has('waitlist.manage') then result := result - 'waitlist'; end if;
  if not public.admin_has('admin.manage') then result := result - 'admins'; end if;
  if not public.admin_has('report.resolve') then
    result := jsonb_set(result, '{moderation}', (result -> 'moderation') - 'reports_open' - 'reports_urgent');
  end if;
  if not public.admin_has('support.manage') then
    result := jsonb_set(result, '{moderation}', (result -> 'moderation') - 'tickets_open');
  end if;
  if not public.admin_has('badge.manage') then
    result := jsonb_set(result, '{moderation}', (result -> 'moderation') - 'badges_awarded');
  end if;
  return result;
end;
$$;

-- Reset browser grants explicitly; CREATE OR REPLACE retains preexisting ACLs.
revoke all on function public.record_admin_action(text, text, text, jsonb, jsonb, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.record_admin_action(text, text, text, jsonb, jsonb, text, text, uuid)
  to authenticated;
revoke all on function public.admin_set_admin_role(uuid, public.admin_role, boolean, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_admin_role(uuid, public.admin_role, boolean, text)
  to authenticated;
revoke all on function public.grant_badge(uuid, text, text, public.badge_award_source, jsonb)
  from public, anon, authenticated;
grant execute on function public.grant_badge(uuid, text, text, public.badge_award_source, jsonb)
  to authenticated;
revoke all on function public.revoke_badge(uuid, text, text) from public, anon, authenticated;
grant execute on function public.revoke_badge(uuid, text, text) to authenticated;
revoke all on function public.get_admin_overview() from public, anon, authenticated;
grant execute on function public.get_admin_overview() to authenticated;
revoke all on function public.get_admin_overview_v2() from public, anon, authenticated;
grant execute on function public.get_admin_overview_v2() to authenticated;

-- Also remove column-level DML grants, which table-level REVOKE alone does not
-- cancel. Owner/definer/service-role operations retain their existing access.
do $$
declare
  table_name text;
  columns_sql text;
begin
  foreach table_name in array array[
    'admin_accounts', 'profile_beta_access', 'profile_retention_settings'
  ] loop
    select string_agg(quote_ident(a.attname), ', ') into columns_sql
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.' || table_name)
      and a.attnum > 0 and not a.attisdropped;
    execute format('revoke insert (%s), update (%s) on public.%I from public, anon, authenticated',
      columns_sql, columns_sql, table_name);
  end loop;
  foreach table_name in array array['reports', 'waitlist_entries', 'launch_invites'] loop
    select string_agg(quote_ident(a.attname), ', ') into columns_sql
    from pg_catalog.pg_attribute a
    where a.attrelid = to_regclass('public.' || table_name)
      and a.attnum > 0 and not a.attisdropped;
    execute format('revoke update (%s) on public.%I from public, anon, authenticated',
      columns_sql, table_name);
  end loop;
end;
$$;

-- Trigger-only functions do not need browser RPC privileges. Existing triggers
-- still execute them; no trigger or historical data is removed.
revoke all on function public.protect_profile_admin_fields() from public, anon, authenticated;
revoke all on function public.protect_intake_workflow_fields() from public, anon, authenticated;
revoke all on function public.protect_badge_award_fields() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
