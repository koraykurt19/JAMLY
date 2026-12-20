-- READ ONLY. Inspect before considering 20261210000400_music_commerce.sql.
-- This file does not apply migrations, repair purchases, or modify data.

select
  to_regprocedure('public.is_current_account_active()') is not null as active_actor_helper_present,
  to_regprocedure('public.admin_has(text)') is not null as capability_helper_present,
  exists(select 1 from pg_catalog.pg_trigger where tgrelid='public.order_requests'::regclass and tgname='protect_order_insert_authorization' and tgenabled<>'D') as order_insert_guard_enabled,
  exists(select 1 from pg_catalog.pg_policies where schemaname='public' and tablename='order_requests' and policyname='Active account required for insert' and permissive='RESTRICTIVE') as p0_active_actor_ceiling_present;

select id, public, file_size_limit, allowed_mime_types
from storage.buckets
where id in ('license-deliverables','audio-previews','listing-covers')
order by id;

-- No current-listing fallback or automatic backfill is safe. A snapshotless
-- historic purchase requires evidence of its originally purchased object.
select
  count(*) filter(where o.payment_status='paid') as orders_marked_paid,
  count(*) filter(where o.payment_status='paid' and o.delivery_path_snapshot is null and o.license_tier<>'service') as paid_products_without_snapshot,
  count(*) filter(where o.payment_status='paid' and not exists(
    select 1 from public.payments p where p.order_id=o.id and p.status='paid'
      and o.license_price>0 and p.amount_minor=round(o.license_price*100)::bigint and p.currency=o.currency
  )) as paid_flags_without_matching_settlement,
  count(*) filter(where o.delivery_path_snapshot is not null and o.delivery_path_snapshot !~ (
    '^' || o.creator_id::text || '/' || o.listing_id::text || '/(mp3|unlimited|exclusive|product)/[^/]+$'
  )) as malformed_delivery_snapshots
from public.order_requests o;

-- Flag inconsistent historical agreement identities without emitting buyer,
-- creator, object-path or license body values. Review privately with receipts.
select count(*) as historical_beat_agreements_requiring_review
from public.order_requests o
where o.license_tier in ('non_exclusive','unlimited','exclusive')
  and o.license_snapshot is not null
  and coalesce(o.license_snapshot->>'kind','product')='product'
  and coalesce(o.license_snapshot->>'category','beats')='beats'
  and (
    o.license_snapshot->>'listingId' is distinct from o.listing_id::text
    or o.license_snapshot->>'creatorId' is distinct from o.creator_id::text
    or o.license_snapshot->>'databaseTier' is distinct from o.license_tier::text
    or o.license_snapshot->>'currency' is distinct from o.currency
    or jsonb_typeof(o.license_snapshot->'price') is distinct from 'number'
    or case when jsonb_typeof(o.license_snapshot->'price')='number'
      then (o.license_snapshot->>'price')::numeric is distinct from o.license_price
      else true end
  );

select
  to_regclass('public.commerce_listing_details') is not null as commerce_metadata_already_present,
  to_regclass('public.listing_reviews') is not null as reviews_already_present,
  to_regprocedure('public.purchase_commerce_product(uuid,text,boolean,uuid)') is not null as scoped_product_purchase_already_present;

-- After an approved deployment, run EXPLAIN (ANALYZE, BUFFERS) for representative
-- filters on a disposable staging catalogue. Index presence does not prove the
-- planner will use it through the public security-barrier view or creator OR.
