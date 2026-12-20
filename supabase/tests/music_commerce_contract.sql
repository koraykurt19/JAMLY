-- READ-ONLY CATALOG ASSERTIONS, PREPARED BUT NOT EXECUTED.
-- Run only after reviewing/deploying the commerce migration to a staging DB.
-- These assertions do not replace authenticated role/row-isolation tests.
do $$
begin
  if exists(select 1 from storage.buckets where id='license-deliverables' and public) then
    raise exception 'Paid delivery bucket must remain private';
  end if;
  if not exists(select 1 from pg_catalog.pg_class where oid='public.commerce_listing_details'::regclass and relrowsecurity)
     or not exists(select 1 from pg_catalog.pg_class where oid='public.listing_reviews'::regclass and relrowsecurity) then
    raise exception 'Commerce metadata and reviews require RLS';
  end if;
  if has_table_privilege('authenticated','public.commerce_listing_details','INSERT')
     or has_table_privilege('authenticated','public.listing_reviews','INSERT')
     or has_table_privilege('authenticated','public.listing_reviews','UPDATE')
     or has_column_privilege('anon','public.listing_reviews','order_id','SELECT') then
    raise exception 'Browser roles cannot forge metadata/reviews or read private review order IDs';
  end if;
  if has_function_privilege('anon','public.save_commerce_listing(uuid,jsonb,jsonb)','EXECUTE')
     or has_function_privilege('anon','public.purchase_commerce_product(uuid,text,boolean,uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.commerce_order_has_settled_payment(uuid)','EXECUTE') then
    raise exception 'Trusted commands or internal settlement proof have unsafe grants';
  end if;
  if not has_function_privilege('authenticated','public.save_commerce_listing(uuid,jsonb,jsonb)','EXECUTE')
     or not has_function_privilege('authenticated','public.purchase_commerce_product(uuid,text,boolean,uuid)','EXECUTE') then
    raise exception 'Authenticated commerce command grants are missing';
  end if;
  if not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='Commerce delivery snapshot ceiling' and permissive='RESTRICTIVE')
     or not exists(select 1 from pg_catalog.pg_policies where schemaname='storage' and tablename='objects' and policyname='Commerce delivery immutable objects' and permissive='RESTRICTIVE') then
    raise exception 'Legacy storage policies require restrictive delivery ceilings';
  end if;
  if position('delivery_mp3_path' in pg_get_functiondef('public.get_commerce_order_delivery(uuid)'::regprocedure))>0
     or position('delivery_unlimited_path' in pg_get_functiondef('public.get_commerce_order_delivery(uuid)'::regprocedure))>0 then
    raise exception 'Order delivery must not infer old entitlements from mutable listing files';
  end if;
end $$;
