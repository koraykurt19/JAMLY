-- P0 marketplace authorization hardening. PREPARED FOR REVIEW; NOT APPLIED.
-- Apply only after 20261210000100_harden_admin_authorization.sql and the
-- dependency-ordered existing migrations, including security hardening/payments.
-- No account, listing, order, payment, or storage object data is rewritten.
-- Public catalogue/profile reads and JAM Match inputs/logic remain unchanged.
-- Beta eligibility is intentionally not inferred here: this migration enforces
-- account suspension for writes, independent of deployment-host beta policy.

begin;

-- Fail before altering privileges if the expected hardened baseline is absent.
do $$
begin
  if to_regprocedure('public.admin_has(text)') is null
     or to_regprocedure('public.purchase_listing_license(uuid,public.license_tier,jsonb)') is null
     or to_regprocedure('public.purchase_listing_license(uuid,public.license_tier,text)') is null
     or to_regprocedure('public.set_order_status(uuid,public.order_status,public.order_status)') is null
     or not exists (
       select 1 from pg_catalog.pg_policies
       where schemaname = 'public' and tablename = 'admin_accounts'
         and policyname = 'Capability readers can read admin accounts'
     ) then
    raise exception 'P0 marketplace authorization requires the hardened baseline and P0 admin migration'
      using errcode = '55000';
  end if;
end;
$$;

-- Zero-argument/self-only predicate: no roster or other-account lookup surface.
-- Definer access prevents recursive profile RLS evaluation. It conveys no user
-- data and cannot be used to impersonate another principal.
create or replace function public.is_current_account_active()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.account_status = 'active'
  );
$$;
revoke all on function public.is_current_account_active() from public, anon, authenticated;
grant execute on function public.is_current_account_active() to authenticated;

-- Restrictive policies compose with existing owner/member policies using AND.
-- They never grant new access and do not filter SELECT/public discovery/history.
-- SECURITY DEFINER server commands retain their trusted owner context; service
-- role still bypasses RLS and must stay server-only.
do $$
declare
  target_table text;
  operation text;
  policy_name text;
begin
  foreach target_table in array array[
    'listings', 'order_requests', 'conversations', 'messages',
    'message_attachments', 'profile_follows', 'collab_projects',
    'collab_participants', 'collab_versions', 'collab_comments',
    'notifications', 'badge_awards'
  ] loop
    foreach operation in array array['INSERT', 'UPDATE', 'DELETE'] loop
      policy_name := 'Active account required for ' || lower(operation);
      execute format('drop policy if exists %I on public.%I', policy_name, target_table);
      execute format(
        'create policy %I on public.%I as restrictive for %s to authenticated %s',
        policy_name,
        target_table,
        operation,
        case operation
          when 'INSERT' then 'with check (public.is_current_account_active())'
          when 'UPDATE' then 'using (public.is_current_account_active()) with check (public.is_current_account_active())'
          else 'using (public.is_current_account_active())'
        end
      );
    end loop;
  end loop;

  -- A new authenticated account may need to create its missing profile, so do
  -- not require a pre-existing active profile for the INSERT/recovery path.
  foreach operation in array array['UPDATE', 'DELETE'] loop
    policy_name := 'Active account required for ' || lower(operation);
    execute format('drop policy if exists %I on public.profiles', policy_name);
    execute format(
      'create policy %I on public.profiles as restrictive for %s to authenticated %s',
      policy_name,
      operation,
      case operation
        when 'UPDATE' then 'using (public.is_current_account_active()) with check (public.is_current_account_active())'
        else 'using (public.is_current_account_active())'
      end
    );
  end loop;
end;
$$;

-- Restrict writes only in JAMLY's five buckets; unrelated project buckets keep
-- their existing policy semantics, and public downloads are unaffected.
drop policy if exists "Active account required for Jamly storage insert" on storage.objects;
create policy "Active account required for Jamly storage insert"
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id not in ('listing-covers', 'profile-media', 'audio-previews', 'license-deliverables', 'collab-files')
    or public.is_current_account_active()
  );
drop policy if exists "Active account required for Jamly storage update" on storage.objects;
create policy "Active account required for Jamly storage update"
  on storage.objects as restrictive for update to authenticated
  using (
    bucket_id not in ('listing-covers', 'profile-media', 'audio-previews', 'license-deliverables', 'collab-files')
    or public.is_current_account_active()
  )
  with check (
    bucket_id not in ('listing-covers', 'profile-media', 'audio-previews', 'license-deliverables', 'collab-files')
    or public.is_current_account_active()
  );
drop policy if exists "Active account required for Jamly storage delete" on storage.objects;
create policy "Active account required for Jamly storage delete"
  on storage.objects as restrictive for delete to authenticated
  using (
    bucket_id not in ('listing-covers', 'profile-media', 'audio-previews', 'license-deliverables', 'collab-files')
    or public.is_current_account_active()
  );

-- Owner SELECT is required to update/RETURNING an inactive listing and to
-- manage unpublished inventory. The public active-listing policy is unchanged.
drop policy if exists "Account owners can read their listings" on public.listings;
create policy "Account owners can read their listings"
  on public.listings for select to authenticated
  using (creator_id = auth.uid());

-- These are deliberately SECURITY INVOKER: current_user is the actual SQL
-- principal, unlike auth.role()/JWT/GUC values. Trusted definer commands run as
-- their owner and may establish purchase snapshots or settle sold state.
-- Review new custom JWT database roles separately before granting table writes.
create or replace function public.protect_order_insert_authorization()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if not public.is_current_account_active()
       or new.buyer_id is distinct from auth.uid()
       or new.license_tier is distinct from 'service'::public.license_tier
       or new.status is distinct from 'requested'::public.order_status
       or new.payment_status is distinct from 'unpaid'::public.payment_state
       or new.currency is distinct from 'USD'
       or new.license_price is not null
       or new.license_terms_version is not null
       or new.license_snapshot is not null
       or new.delivery_path_snapshot is not null
       or new.listing_title_snapshot is not null
       or new.paid_at is not null
       or new.delivered_at is not null then
      raise exception 'Only an unpaid service request may be created directly'
        using errcode = '42501';
    end if;
    -- Budget remains a proposed request value, never a settled payment amount.
    new.created_at := now();
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.protect_order_insert_authorization() from public, anon, authenticated;
drop trigger if exists protect_order_insert_authorization on public.order_requests;
create trigger protect_order_insert_authorization
  before insert on public.order_requests
  for each row execute function public.protect_order_insert_authorization();

create or replace function public.protect_listing_sale_authorization()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (tg_op = 'INSERT' and new.exclusive_sold)
       or (tg_op = 'UPDATE' and new.exclusive_sold is distinct from old.exclusive_sold) then
      raise exception 'Exclusive sale state is managed by payment commands'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.protect_listing_sale_authorization() from public, anon, authenticated;
drop trigger if exists protect_listing_sale_authorization on public.listings;
create trigger protect_listing_sale_authorization
  before insert or update on public.listings
  for each row execute function public.protect_listing_sale_authorization();

-- No repository caller uses p_message: checkout supplies p_license_snapshot.
-- Keep a rejecting invoker tombstone for dependency safety and remove every
-- exposed grant. Restoring a grant cannot restore the unsafe old body. Do not
-- forward legacy calls without their required agreed terms/snapshot. Review
-- external clients before a future deployment; they must use the supported RPC.
create or replace function public.purchase_listing_license(
  p_listing_id uuid,
  p_license_tier public.license_tier,
  p_message text default null
)
returns uuid
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Legacy purchase RPC is retired; use the license snapshot checkout'
    using errcode = '42501';
end;
$$;
revoke all on function public.purchase_listing_license(uuid, public.license_tier, text)
  from public, anon, authenticated, service_role;

-- Refresh the supported overload, preserving its unpaid order/price/snapshot
-- semantics, with an explicit active-actor check because definer RPCs bypass RLS.
create or replace function public.purchase_listing_license(
  p_listing_id uuid,
  p_license_tier public.license_tier,
  p_license_snapshot jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  selected_listing public.listings;
  buyer uuid := auth.uid();
  resolved_price numeric(10, 2);
  delivery_path text;
  new_order_id uuid;
begin
  if buyer is null or not public.is_current_account_active() then
    raise exception 'An active account is required' using errcode = '42501';
  end if;

  if p_license_tier not in ('non_exclusive', 'unlimited', 'exclusive') then
    raise exception 'Unsupported license tier' using errcode = '22023';
  end if;

  select * into selected_listing
  from public.listings
  where id = p_listing_id
  for update;

  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;

  if selected_listing.category <> 'Beat' then
    raise exception 'This listing is not licensable' using errcode = '22023';
  end if;

  if selected_listing.creator_id = buyer then
    raise exception 'You cannot license your own listing' using errcode = '22023';
  end if;

  if not selected_listing.is_active or selected_listing.exclusive_sold then
    raise exception 'This listing is no longer available' using errcode = '22023';
  end if;

  resolved_price := case p_license_tier
    when 'non_exclusive' then selected_listing.price_non_exclusive
    when 'unlimited' then selected_listing.price_unlimited
    when 'exclusive' then selected_listing.price_exclusive
  end;

  if resolved_price is null or resolved_price <= 0 then
    raise exception 'This license tier is not configured' using errcode = '22023';
  end if;

  delivery_path := case p_license_tier
    when 'non_exclusive' then selected_listing.delivery_mp3_path
    when 'unlimited' then selected_listing.delivery_unlimited_path
    when 'exclusive' then selected_listing.delivery_exclusive_path
  end;

  if delivery_path is null or length(trim(delivery_path)) = 0 then
    raise exception 'This license tier has no deliverable' using errcode = '22023';
  end if;

  -- One unpaid attempt per buyer/listing/tier keeps retries from piling up.
  select id into new_order_id
  from public.order_requests
  where listing_id = p_listing_id
    and buyer_id = buyer
    and license_tier = p_license_tier
    and payment_status in ('unpaid', 'requires_action', 'failed')
    and status = 'requested'
  limit 1;

  if new_order_id is not null then
    return new_order_id;
  end if;

  insert into public.order_requests (
    listing_id, buyer_id, creator_id, license_tier, license_price, budget,
    license_terms_version, status, payment_status, currency,
    license_snapshot, delivery_path_snapshot, listing_title_snapshot
  )
  values (
    selected_listing.id, buyer, selected_listing.creator_id, p_license_tier,
    resolved_price, resolved_price,
    coalesce(p_license_snapshot ->> 'version', '2026-07-07'),
    'requested', 'unpaid', 'USD',
    p_license_snapshot, delivery_path, selected_listing.title
  )
  returning id into new_order_id;

  -- NOTE: exclusivity is now claimed by settle_order_payment, never here.
  -- Reserving it pre-payment let anyone delete any listing for free.

  return new_order_id;
end;
$$;

revoke all on function public.purchase_listing_license(uuid, public.license_tier, jsonb) from public, anon, authenticated;
grant execute on function public.purchase_listing_license(uuid, public.license_tier, jsonb) to authenticated;


-- Preserve the existing state machine, but admin override means order.manage,
-- not membership in any admin role. Check ownership/capability before returning
-- an idempotent status or concurrency detail about a privately owned order.
create or replace function public.set_order_status(
  p_order_id uuid,
  p_next_status public.order_status,
  p_expected_status public.order_status default null
)
returns public.order_status
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_order public.order_requests;
  actor uuid := auth.uid();
  is_buyer boolean;
  is_creator boolean;
  can_manage boolean;
  allowed boolean := false;
begin
  if actor is null or not public.is_current_account_active() then
    raise exception 'An active account is required' using errcode = '42501';
  end if;

  select * into current_order
  from public.order_requests
  where id = p_order_id
  for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  is_buyer := actor = current_order.buyer_id;
  is_creator := actor = current_order.creator_id;
  can_manage := public.admin_has('order.manage');
  if not (is_buyer or is_creator or can_manage) then
    raise exception 'You cannot update this order' using errcode = '42501';
  end if;

  if p_expected_status is not null and current_order.status <> p_expected_status then
    raise exception 'Order status changed while you were working' using errcode = '40001';
  end if;
  if current_order.status = p_next_status then
    return current_order.status;
  end if;

  if current_order.status in ('delivered', 'cancelled') and not can_manage then
    raise exception 'This order is already closed' using errcode = '42501';
  end if;

  if can_manage then
    allowed := true;
  elsif is_creator then
    allowed := (current_order.status, p_next_status) in (
      ('requested', 'in_review'),
      ('requested', 'cancelled'),
      ('in_review', 'delivered'),
      ('in_review', 'cancelled')
    );
    if p_next_status = 'delivered' and current_order.payment_status <> 'paid' then
      raise exception 'Order cannot be delivered before payment settles' using errcode = '42501';
    end if;
  elsif is_buyer then
    allowed := p_next_status = 'cancelled'
      and current_order.status in ('requested', 'in_review');
  end if;

  if not allowed then
    raise exception 'Transition % -> % is not allowed for this role',
      current_order.status, p_next_status using errcode = '42501';
  end if;

  update public.order_requests
  set status = p_next_status,
      updated_at = now(),
      delivered_at = case when p_next_status = 'delivered' then now() else delivered_at end
  where id = p_order_id;

  if can_manage then
    perform public.record_admin_action(
      p_action => 'order.status_changed',
      p_target_type => 'order',
      p_target_id => p_order_id::text,
      p_before => jsonb_build_object('status', current_order.status),
      p_after => jsonb_build_object('status', p_next_status)
    );
  end if;
  return p_next_status;
end;
$$;
revoke all on function public.set_order_status(uuid, public.order_status, public.order_status)
  from public, anon, authenticated;
grant execute on function public.set_order_status(uuid, public.order_status, public.order_status)
  to authenticated;

-- Manual release stays a separate privileged command. Listing moderation is
-- the required capability; unrelated admin roles cannot clear a sold flag.
create or replace function public.admin_release_exclusive(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  previous boolean;
begin
  if not public.is_current_account_active()
     or not public.admin_has('listing.moderate') then
    raise exception 'Listing moderation permission is required' using errcode = '42501';
  end if;

  select exclusive_sold into previous from public.listings
  where id = p_listing_id for update;
  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  if not previous then
    return;
  end if;

  update public.listings set exclusive_sold = false where id = p_listing_id;
  perform public.record_admin_action(
    p_action => 'listing.exclusive_released',
    p_target_type => 'listing',
    p_target_id => p_listing_id::text,
    p_before => jsonb_build_object('exclusive_sold', previous),
    p_after => jsonb_build_object('exclusive_sold', false)
  );
end;
$$;
revoke all on function public.admin_release_exclusive(uuid) from public, anon, authenticated;
grant execute on function public.admin_release_exclusive(uuid) to authenticated;

commit;
