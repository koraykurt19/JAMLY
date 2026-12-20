-- REVIEW ONLY. Do not apply automatically.
-- Requires the reviewed P0 authorization migrations 20261210000100..00300,
-- the existing security_hardening/payment/badge migrations, and PG15+.
-- Additive: no rows, buckets or historical functions are removed.
begin;

-- Refuse deployment on a baseline that still allows legacy actor spoofing.
-- Historical paid/snapshot integrity must additionally be reviewed separately.
do $$ begin
  if to_regprocedure('public.is_current_account_active()') is null
     or to_regprocedure('public.admin_has(text)') is null
     or not exists(select 1 from pg_catalog.pg_trigger where tgrelid='public.order_requests'::regclass and tgname='protect_order_insert_authorization' and tgenabled<>'D')
     or not exists(select 1 from pg_catalog.pg_policies where schemaname='public' and tablename='order_requests' and policyname='Active account required for insert' and permissive='RESTRICTIVE') then
    raise exception 'Music commerce requires the reviewed P0 authorization baseline' using errcode='55000';
  end if;
end $$;

create table if not exists public.commerce_listing_details (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  kind text not null check (kind in ('product', 'service')),
  category text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  updated_at timestamptz not null default now()
);
create table if not exists public.listing_reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete restrict,
  order_id uuid not null unique references public.order_requests(id) on delete restrict,
  reviewer_id uuid not null references public.profiles(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  body text not null check (length(trim(body)) between 10 and 5000),
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists commerce_listing_discovery_idx on public.commerce_listing_details(kind, category, status);
create index if not exists commerce_listing_details_gin_idx on public.commerce_listing_details using gin(details);
create index if not exists listings_commerce_discovery_idx on public.listings(created_at desc, id) where is_active and not exclusive_sold;
create index if not exists listings_commerce_price_idx on public.listings(price, id) where is_active;
create index if not exists profiles_commerce_search_idx on public.profiles using gin(to_tsvector('simple',coalesce(handle,'') || ' ' || coalesce(full_name,''))) where account_status='active';
create index if not exists listings_commerce_bpm_idx on public.listings(bpm) where is_active;
create index if not exists listings_commerce_search_idx on public.listings using gin(to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(description,'') || ' ' || coalesce(genre,'')));
create index if not exists listing_reviews_aggregate_idx on public.listing_reviews(listing_id, created_at desc) where is_published;
create index if not exists orders_commerce_snapshot_idx on public.order_requests(delivery_path_snapshot) where delivery_path_snapshot is not null;
create index if not exists orders_commerce_completed_idx on public.order_requests(listing_id, buyer_id) where payment_status = 'paid' and status = 'delivered';


-- Internal proof predicate: not a browser RPC. A mutable historical order flag
-- alone is never evidence of settlement. Service-owned payment records must
-- match the immutable order price and currency exactly.
create or replace function public.commerce_order_has_settled_payment(p_order_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.order_requests o join public.payments p on p.order_id=o.id
 where o.id=p_order_id and o.payment_status='paid' and o.status<>'cancelled'
 and o.license_price>0 and p.status='paid' and p.amount_minor=round(o.license_price*100)::bigint and p.currency=o.currency);
$$;
revoke all on function public.commerce_order_has_settled_payment(uuid) from public,anon,authenticated;

alter table public.commerce_listing_details enable row level security;
alter table public.listing_reviews enable row level security;
revoke all on public.commerce_listing_details, public.listing_reviews from public, anon, authenticated;
grant select on public.commerce_listing_details to anon, authenticated;
grant select(id,listing_id,reviewer_id,rating,body,is_published,created_at) on public.listing_reviews to anon, authenticated;
create policy "Commerce metadata follows listing visibility" on public.commerce_listing_details for select to anon, authenticated
using (exists(select 1 from public.listings l join public.profiles p on p.id=l.creator_id where l.id=listing_id and ((l.is_active and not l.exclusive_sold and p.account_status='active' and status='published') or l.creator_id=auth.uid())));

-- Public review reads use the same current settlement proof as aggregates.
-- The predicate accepts a public review ID, never exposes the private order ID.
create or replace function public.commerce_review_visible(p_review_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select exists(select 1 from public.listing_reviews r join public.listings l on l.id=r.listing_id join public.profiles p on p.id=l.creator_id left join public.commerce_listing_details d on d.listing_id=l.id where r.id=p_review_id and r.is_published and p.account_status='active' and ((l.is_active and coalesce(d.status,'published')='published') or l.creator_id=auth.uid()) and public.commerce_order_has_settled_payment(r.order_id));
$$;
revoke all on function public.commerce_review_visible(uuid) from public;
grant execute on function public.commerce_review_visible(uuid) to anon,authenticated;

create policy "Genuine published reviews are readable" on public.listing_reviews for select to anon, authenticated
using (public.commerce_review_visible(id));

create or replace function public.music_commerce_legacy_category(p_category public.listing_category)
returns text language sql immutable set search_path=pg_catalog,public as $$
  select case p_category when 'Beat' then 'beats' when 'Mixing' then 'mixing-mastering' when 'Mastering' then 'mixing-mastering' when 'Songwriting' then 'songwriting' when 'Lyrics' then 'songwriting' when 'Vocal Feature' then 'vocal-recording' when 'Jingle' then 'jingles' when 'Guitar' then 'session-musicians' else 'music-production' end;
$$;
revoke all on function public.music_commerce_legacy_category(public.listing_category) from public;
grant execute on function public.music_commerce_legacy_category(public.listing_category) to anon,authenticated;

-- Public projection deliberately omits every private object path and every
-- payment/buyer identity. Only published listings from active creators appear.
create or replace view public.music_commerce_catalog with (security_barrier=true) as
select l.id, l.creator_id, l.title, l.genre, l.bpm, least(l.price,coalesce((select min((item->>'price')::numeric) from jsonb_array_elements(coalesce(d.details->'packages','[]')) item),l.price),case when l.category='Beat' and coalesce(d.category,'beats')='beats' then least(coalesce(l.price_non_exclusive,l.price),coalesce(l.price_unlimited,l.price),coalesce(l.price_exclusive,l.price)) else l.price end) as price, l.created_at, l.description, to_tsvector('simple',coalesce(l.title,'') || ' ' || coalesce(l.description,'') || ' ' || coalesce(l.genre,'')) as search_document,
  coalesce(d.kind, case when l.category='Beat' then 'product' else 'service' end) as kind,
  coalesce(d.category, public.music_commerce_legacy_category(l.category)) as category,
  coalesce(d.status, case when l.is_active then 'published' else 'draft' end) as status,
  p.handle as creator_handle, p.full_name as creator_name, p.avatar_url as creator_avatar_url, coalesce(p.location,'') as creator_location,
  (to_jsonb(l) - array['delivery_mp3_path','delivery_unlimited_path','delivery_exclusive_path']) as base,
  coalesce(d.details, jsonb_build_object('version',1,'kind',case when l.category='Beat' then 'product' else 'service' end,'category',public.music_commerce_legacy_category(l.category),'status',case when l.is_active then 'published' else 'draft' end,'subgenre','','musicalKey','','vocalType','','fileFormats','[]'::jsonb,'deliveryDays',case when l.category='Beat' then 0 else null end,'revisions',null,'licenseName',l.license_type,'licenseTerms','','packages','[]'::jsonb,'faq','[]'::jsonb))
  || jsonb_build_object('creatorVerified',exists(select 1 from public.badge_awards a join public.badge_definitions b on b.key=a.badge_key where a.profile_id=p.id and b.category='verification' and b.is_active and a.revoked_at is null and (a.expires_at is null or a.expires_at>now())), 'creatorLocation',coalesce(p.location,''),'rating',r.rating,'reviewCount',coalesce(r.review_count,0),'completedOrders',coalesce(o.completed_orders,0),'popularity',coalesce(o.completed_orders,0)) as commerce
from public.listings l join public.profiles p on p.id=l.creator_id
left join public.commerce_listing_details d on d.listing_id=l.id
left join lateral(select round(avg(rating)::numeric,2) as rating,count(*)::int as review_count from public.listing_reviews where listing_id=l.id and is_published and exists(select 1 from public.order_requests reviewed_order join public.payments proof on proof.order_id=reviewed_order.id where reviewed_order.id=listing_reviews.order_id and reviewed_order.payment_status='paid' and reviewed_order.status='delivered' and reviewed_order.license_price>0 and proof.status='paid' and proof.amount_minor=round(reviewed_order.license_price*100)::bigint and proof.currency=reviewed_order.currency)) r on true
left join lateral(select count(*)::int as completed_orders from public.order_requests where listing_id=l.id and payment_status='paid' and status='delivered' and exists(select 1 from public.payments proof where proof.order_id=order_requests.id and proof.status='paid' and order_requests.license_price>0 and proof.amount_minor=round(order_requests.license_price*100)::bigint and proof.currency=order_requests.currency)) o on true
where p.account_status='active' and l.is_active and not l.exclusive_sold and coalesce(d.status,'published')='published';
revoke all on public.music_commerce_catalog from public;
grant select on public.music_commerce_catalog to anon,authenticated;

create or replace function public.search_music_marketplace(p_filters jsonb default '{}'::jsonb,p_page integer default 1,p_page_size integer default 24)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public as $$
declare result jsonb; page_number integer := greatest(1,least(coalesce(p_page,1),10000)); page_size integer := greatest(1,least(coalesce(p_page_size,24),48)); filter_key text; filter_number numeric; temporary_number numeric;
begin
  p_filters:=coalesce(p_filters,'{}'::jsonb);
  if jsonb_typeof(p_filters)<>'object' then raise exception 'Invalid filters' using errcode='22023'; end if;
  foreach filter_key in array array['q','type','category','genre','subgenre','key','location','vocalType','format','license','sort'] loop
    if p_filters->filter_key is not null and jsonb_typeof(p_filters->filter_key) not in ('string','null') then raise exception 'Invalid text filter: %',filter_key using errcode='22023'; end if;
    if jsonb_typeof(p_filters->filter_key)='string' then p_filters:=jsonb_set(p_filters,array[filter_key],to_jsonb(left(trim(p_filters->>filter_key),case when filter_key='q' then 200 else 100 end))); end if;
  end loop;
  foreach filter_key in array array['minPrice','maxPrice','minBpm','maxBpm','maxDelivery','minRating'] loop
    if p_filters->filter_key is null or jsonb_typeof(p_filters->filter_key)='null' then continue; end if;
    if jsonb_typeof(p_filters->filter_key) not in ('number','string') then raise exception 'Invalid numeric filter: %',filter_key using errcode='22023'; end if;
    begin filter_number:=(p_filters->>filter_key)::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Invalid numeric filter: %',filter_key using errcode='22023'; end;
    if filter_number<0 or filter_number>99999999.99 then raise exception 'Numeric filter is out of bounds: %',filter_key using errcode='22023'; end if;
    if filter_key in ('minBpm','maxBpm') then filter_number:=floor(least(filter_number,240));
    elsif filter_key='maxDelivery' then filter_number:=floor(least(filter_number,365));
    elsif filter_key='minRating' then filter_number:=round(least(filter_number,5),2);
    else filter_number:=round(filter_number,2); end if;
    p_filters:=jsonb_set(p_filters,array[filter_key],to_jsonb(filter_number));
  end loop;
  if jsonb_typeof(p_filters->'verified') not in ('boolean','null') then raise exception 'Verified filter must be boolean' using errcode='22023'; end if;
  if (p_filters->>'minPrice')::numeric>(p_filters->>'maxPrice')::numeric then temporary_number:=(p_filters->>'minPrice')::numeric; p_filters:=jsonb_set(jsonb_set(p_filters,'{minPrice}',p_filters->'maxPrice'),'{maxPrice}',to_jsonb(temporary_number)); end if;
  if (p_filters->>'minBpm')::numeric>(p_filters->>'maxBpm')::numeric then temporary_number:=(p_filters->>'minBpm')::numeric; p_filters:=jsonb_set(jsonb_set(p_filters,'{minBpm}',p_filters->'maxBpm'),'{maxBpm}',to_jsonb(temporary_number)); end if;

  with filtered as (
    select c.*, case when coalesce(p_filters->>'q','')='' then 0 else ts_rank(c.search_document,plainto_tsquery('simple',left(p_filters->>'q',200))) end as relevance
    from public.music_commerce_catalog c where
      (coalesce(p_filters->>'q','')='' or c.search_document @@ plainto_tsquery('simple',left(p_filters->>'q',200)) or to_tsvector('simple',coalesce(c.creator_handle,'') || ' ' || coalesce(c.creator_name,'')) @@ plainto_tsquery('simple',left(p_filters->>'q',200)) or strpos(lower(coalesce(c.base->>'category','')),lower(p_filters->>'q'))>0 or strpos(replace(c.category,'-',' '),lower(p_filters->>'q'))>0)
      and (coalesce(p_filters->>'type','')='' or c.kind=p_filters->>'type')
      and (coalesce(p_filters->>'category','')='' or c.category=p_filters->>'category')
      and (coalesce(p_filters->>'genre','')='' or lower(c.genre)=lower(p_filters->>'genre'))
      and (coalesce(p_filters->>'subgenre','')='' or strpos(lower(c.commerce->>'subgenre'),lower(p_filters->>'subgenre'))>0)
      and (p_filters->>'minPrice' is null or c.price>=(p_filters->>'minPrice')::numeric)
      and (p_filters->>'maxPrice' is null or c.price<=(p_filters->>'maxPrice')::numeric)
      and (p_filters->>'minBpm' is null or c.bpm>=(p_filters->>'minBpm')::integer)
      and (p_filters->>'maxBpm' is null or c.bpm<=(p_filters->>'maxBpm')::integer)
      and (coalesce(p_filters->>'key','')='' or c.commerce->>'musicalKey'=p_filters->>'key')
      and (p_filters->>'maxDelivery' is null or (c.commerce->>'deliveryDays')::integer<=(p_filters->>'maxDelivery')::integer)
      and (p_filters->>'minRating' is null or (c.commerce->>'rating')::numeric>=(p_filters->>'minRating')::numeric)
      and (coalesce(p_filters->>'location','')='' or strpos(lower(c.creator_location),lower(left(p_filters->>'location',100)))>0)
      and (coalesce(p_filters->>'vocalType','')='' or c.commerce->>'vocalType'=p_filters->>'vocalType')
      and (coalesce(p_filters->>'format','')='' or c.commerce->'fileFormats' ? (p_filters->>'format'))
      and (coalesce(p_filters->>'license','')='' or strpos(lower(c.commerce->>'licenseName'),lower(p_filters->>'license'))>0 or strpos(lower(c.base->>'license_type'),lower(p_filters->>'license'))>0)
      and (coalesce((p_filters->>'verified')::boolean,false)=false or (c.commerce->>'creatorVerified')::boolean)
  ), ordered as (
    select * from filtered order by
      case when p_filters->>'sort'='price_asc' then price end asc nulls last,
      case when p_filters->>'sort'='price_desc' then price end desc nulls last,
      case when p_filters->>'sort'='rating' then (commerce->>'rating')::numeric end desc nulls last,
      case when p_filters->>'sort'='popular' then (commerce->>'popularity')::integer end desc nulls last,
      case when coalesce(p_filters->>'sort','relevance')='relevance' then relevance end desc,
      created_at desc,id
    limit page_size offset (page_number-1)*page_size
  ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(x)-array['relevance','search_document','description']) from ordered x),'[]'::jsonb),'total',(select count(*) from filtered),'page',page_number,'pageSize',page_size) into result;
  return result;
end;
$$;
revoke all on function public.search_music_marketplace(jsonb,integer,integer) from public;
grant execute on function public.search_music_marketplace(jsonb,integer,integer) to anon,authenticated;

create or replace function public.save_commerce_listing(p_listing_id uuid,p_listing jsonb,p_commerce jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,storage as $$
declare actor uuid:=auth.uid(); old_listing public.listings; old_details public.commerce_listing_details;
  kind text:=p_commerce->>'kind'; category text:=p_commerce->>'category'; state text:=p_commerce->>'status';
  legacy_category public.listing_category; base_price numeric; mp3 text; unlimited text; exclusive text; product_path text; details jsonb; item jsonb; seen_ids text[]:='{}';
begin
  if actor is null or not public.is_current_account_active() then raise exception 'An active account is required' using errcode='42501'; end if;
  if (p_listing->>'expected_creator_id')::uuid is distinct from actor then raise exception 'Account changed before listing save' using errcode='42501'; end if;
  if p_listing_id is null or jsonb_typeof(p_listing)<>'object' or jsonb_typeof(p_commerce)<>'object' then raise exception 'Invalid listing payload' using errcode='22023'; end if;
  if kind not in ('product','service') or kind is null or state not in ('draft','published','archived') or state is null then raise exception 'Invalid listing model' using errcode='22023'; end if;
  if (kind='product' and category not in ('beats','sample-packs','loops','instrumentals','midi','recorded-vocals')) or (kind='service' and category not in ('mixing-mastering','custom-beats','vocal-recording','songwriting','jingles','session-musicians','sound-design','music-production')) or category is null then raise exception 'Category does not match listing type' using errcode='22023'; end if;
  select * into old_listing from public.listings where id=p_listing_id for update;
  if found and old_listing.creator_id<>actor then raise exception 'Only the owner may edit this listing' using errcode='42501'; end if;
  select * into old_details from public.commerce_listing_details where listing_id=p_listing_id;
  if old_listing.id is not null and exists(select 1 from public.order_requests where listing_id=p_listing_id) and kind<>coalesce(old_details.kind,case when old_listing.category='Beat' then 'product' else 'service' end) then raise exception 'A listing with orders cannot change its commercial model' using errcode='22023'; end if;
  if old_listing.exclusive_sold and state='published' then raise exception 'An exclusively sold listing cannot be republished' using errcode='22023'; end if;
  if length(coalesce(p_listing->>'title',''))>160 or length(coalesce(p_listing->>'description',''))>20000 or length(coalesce(p_listing->>'genre',''))>100 then raise exception 'Listing text is too long' using errcode='22023'; end if;
  base_price:=coalesce((p_listing->>'price')::numeric,0);
  if base_price<0 or base_price>99999999.99 or base_price<>round(base_price,2) or (state='published' and base_price<=0) then raise exception 'Invalid price' using errcode='22023'; end if;
  if p_listing->>'bpm' is not null and ((p_listing->>'bpm')::integer<40 or (p_listing->>'bpm')::integer>240) then raise exception 'Invalid BPM' using errcode='22023'; end if;
  if jsonb_typeof(coalesce(p_commerce->'packages','[]'))<>'array' or jsonb_array_length(coalesce(p_commerce->'packages','[]'))>3 or jsonb_typeof(coalesce(p_commerce->'faq','[]'))<>'array' or jsonb_array_length(coalesce(p_commerce->'faq','[]'))>12 or jsonb_typeof(coalesce(p_commerce->'fileFormats','[]'))<>'array' then raise exception 'Invalid package, FAQ or file format list' using errcode='22023'; end if;
  for item in select value from jsonb_array_elements(coalesce(p_commerce->'packages','[]')) loop
    if jsonb_typeof(item)<>'object' or coalesce(item->>'id','')!~'^[a-z0-9-]{1,40}$' or item->>'id'=any(seen_ids) or (state='published' and length(trim(coalesce(item->>'name','')))=0) or coalesce((item->>'price')::numeric,0)<0 or (state='published' and coalesce((item->>'price')::numeric,0)=0) or (item->>'price')::numeric<>round((item->>'price')::numeric,2) or (item->>'price')::numeric>99999999.99 then raise exception 'Invalid package' using errcode='22023'; end if;
    if length(item->>'name')>100 or length(coalesce(item->>'description',''))>2000 or jsonb_typeof(coalesce(item->'features','[]'))<>'array' or jsonb_array_length(coalesce(item->'features','[]'))>30 or exists(select 1 from jsonb_array_elements(coalesce(item->'features','[]')) f where jsonb_typeof(f)<>'string' or length(f#>>'{}')>300) then raise exception 'Invalid package details' using errcode='22023'; end if;
    seen_ids:=array_append(seen_ids,item->>'id');
    if item->>'deliveryDays' is not null and ((item->>'deliveryDays')::integer<0 or (item->>'deliveryDays')::integer>365) then raise exception 'Invalid package delivery' using errcode='22023'; end if;
    if item->>'revisions' is not null and ((item->>'revisions')::integer<0 or (item->>'revisions')::integer>100) then raise exception 'Invalid package revisions' using errcode='22023'; end if;
  end loop;
  for item in select value from jsonb_array_elements(coalesce(p_commerce->'faq','[]')) loop
    if jsonb_typeof(item)<>'object' or (state='published' and length(trim(coalesce(item->>'question','')))=0) or length(item->>'question')>300 or (state='published' and length(trim(coalesce(item->>'answer','')))=0) or length(item->>'answer')>3000 then raise exception 'Invalid FAQ' using errcode='22023'; end if;
  end loop;
  if p_commerce->>'deliveryDays' is not null and ((p_commerce->>'deliveryDays')::integer<0 or (p_commerce->>'deliveryDays')::integer>365) then raise exception 'Invalid delivery duration' using errcode='22023'; end if;
  if p_commerce->>'revisions' is not null and ((p_commerce->>'revisions')::integer<0 or (p_commerce->>'revisions')::integer>100) then raise exception 'Invalid revisions' using errcode='22023'; end if;
  if length(coalesce(p_commerce->>'subgenre',''))>100 or length(coalesce(p_commerce->>'licenseName',''))>200 or length(coalesce(p_commerce->>'licenseTerms',''))>10000 then raise exception 'Commerce text is too long' using errcode='22023'; end if;
  if coalesce(p_commerce->>'musicalKey','')<>'' and p_commerce->>'musicalKey'!~'^(C|C#|D|D#|E|F|F#|G|G#|A|A#|B) (major|minor)$' then raise exception 'Invalid musical key' using errcode='22023'; end if;
  if coalesce(p_commerce->>'vocalType','')<>'' and p_commerce->>'vocalType' not in ('Soprano','Mezzo-soprano','Alto','Tenor','Baritone','Bass','Rap','Choir','Spoken word') then raise exception 'Invalid vocal type' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(p_commerce->'fileFormats','[]')) f where jsonb_typeof(f)<>'string' or f#>>'{}' not in ('WAV','MP3','FLAC','AIFF','MIDI','ZIP','Stems')) then raise exception 'Invalid file format' using errcode='22023'; end if;
  if jsonb_typeof(coalesce(p_listing->'tags','[]'))<>'array' or jsonb_array_length(coalesce(p_listing->'tags','[]'))>30 or exists(select 1 from jsonb_array_elements(coalesce(p_listing->'tags','[]')) t where jsonb_typeof(t)<>'string' or length(t#>>'{}')>80) then raise exception 'Invalid listing tags' using errcode='22023'; end if;
  if state='published' and (length(trim(coalesce(p_listing->>'title','')))<5 or length(trim(coalesce(p_listing->>'description','')))<30 or length(trim(coalesce(p_listing->>'genre','')))=0 or length(coalesce(p_listing->>'audio_preview_url',''))=0 or length(coalesce(p_listing->>'cover_image_url',''))=0) then raise exception 'Publishing requires complete listing details and public preview media' using errcode='22023'; end if;
  if state='published' and kind='service' and coalesce((p_commerce->>'deliveryDays')::integer,0)<1 then raise exception 'Services require delivery duration' using errcode='22023'; end if;
  if state='published' and kind='product' and (length(trim(coalesce(p_commerce->>'licenseName','')))=0 or length(trim(coalesce(p_commerce->>'licenseTerms','')))=0 or jsonb_array_length(coalesce(p_commerce->'fileFormats','[]'))=0) then raise exception 'Products require explicit license terms and file formats' using errcode='22023'; end if;
  if state='published' and kind='product' and category='beats' and (coalesce((p_listing->>'price_non_exclusive')::numeric,0)<=0 or coalesce((p_listing->>'price_unlimited')::numeric,0)<=0 or coalesce((p_listing->>'price_exclusive')::numeric,0)<=0) then raise exception 'All beat license prices must be positive' using errcode='22023'; end if;
  if kind='product' and category='beats' and exists(select 1 from unnest(array[(p_listing->>'price_non_exclusive')::numeric,(p_listing->>'price_unlimited')::numeric,(p_listing->>'price_exclusive')::numeric]) v where v is not null and v<>round(v,2)) then raise exception 'License prices must use whole currency minor units' using errcode='22023'; end if;
  -- New media URLs must be this owner's public preview/cover, never originals.
  if coalesce(p_listing->>'audio_preview_url','')<>'' and (old_listing.audio_preview_url is null or p_listing->>'audio_preview_url'<>old_listing.audio_preview_url) and ((p_listing->>'audio_preview_url')!~('^https?://[^/?#]+/storage/v1/object/public/audio-previews/' || actor::text || '/[^?#]+$') or strpos(p_listing->>'audio_preview_url','..')>0 or not exists(select 1 from storage.objects where bucket_id='audio-previews' and owner=actor and name=split_part(p_listing->>'audio_preview_url','/storage/v1/object/public/audio-previews/',2))) then raise exception 'Preview must be an owned public audio preview' using errcode='22023'; end if;
  if coalesce(p_listing->>'cover_image_url','')<>'' and (old_listing.cover_image_url is null or p_listing->>'cover_image_url'<>old_listing.cover_image_url) and ((p_listing->>'cover_image_url')!~('^https?://[^/?#]+/storage/v1/object/public/listing-covers/' || actor::text || '/[^?#]+$') or strpos(p_listing->>'cover_image_url','..')>0 or not exists(select 1 from storage.objects where bucket_id='listing-covers' and owner=actor and name=split_part(p_listing->>'cover_image_url','/storage/v1/object/public/listing-covers/',2))) then raise exception 'Cover must be owned public listing artwork' using errcode='22023'; end if;
  mp3:=coalesce(nullif(p_listing->>'delivery_mp3_path',''),old_listing.delivery_mp3_path);
  unlimited:=coalesce(nullif(p_listing->>'delivery_unlimited_path',''),old_listing.delivery_unlimited_path);
  exclusive:=coalesce(nullif(p_listing->>'delivery_exclusive_path',''),old_listing.delivery_exclusive_path);
  product_path:=coalesce(nullif(p_listing->>'product_delivery_path',''),mp3);
  if kind='product' and category<>'beats' then mp3:=product_path; unlimited:=product_path; exclusive:=product_path; end if;
  foreach product_path in array array[mp3,unlimited,exclusive] loop
    if product_path is not null and (product_path!~('^' || actor::text || '/' || p_listing_id::text || '/(mp3|unlimited|exclusive|product)/[^/]+$') or product_path like '%..%' or not exists(select 1 from storage.objects where bucket_id='license-deliverables' and name=product_path and owner=actor)) then raise exception 'Delivery package must be an existing immutable private object owned by the creator' using errcode='42501'; end if;
  end loop;
  if state='published' and kind='product' and (mp3 is null or unlimited is null or exclusive is null) then raise exception 'Publishing requires private delivery packages' using errcode='22023'; end if;
  legacy_category:=case when kind='product' then 'Beat'::public.listing_category when category='mixing-mastering' then 'Mixing'::public.listing_category when category='vocal-recording' then 'Vocal Feature'::public.listing_category when category='songwriting' then 'Songwriting'::public.listing_category when category='jingles' then 'Jingle'::public.listing_category when category='session-musicians' then 'Guitar'::public.listing_category else 'Custom Production'::public.listing_category end;
  if old_listing.id is not null and public.music_commerce_legacy_category(old_listing.category)=category then legacy_category:=old_listing.category; end if;
  details:=jsonb_build_object('version',1,'kind',kind,'category',category,'status',state,'subgenre',coalesce(p_commerce->>'subgenre',''),'musicalKey',coalesce(p_commerce->>'musicalKey',''),'vocalType',coalesce(p_commerce->>'vocalType',''),'fileFormats',coalesce(p_commerce->'fileFormats','[]'),'deliveryDays',p_commerce->'deliveryDays','revisions',p_commerce->'revisions','licenseName',coalesce(p_commerce->>'licenseName',''),'licenseTerms',coalesce(p_commerce->>'licenseTerms',''),'packages',coalesce((select jsonb_agg(jsonb_build_object('id',value->>'id','name',value->>'name','description',coalesce(value->>'description',''),'price',(value->>'price')::numeric,'deliveryDays',value->'deliveryDays','revisions',value->'revisions','features',coalesce(value->'features','[]'))) from jsonb_array_elements(coalesce(p_commerce->'packages','[]'))),'[]'),'faq',coalesce((select jsonb_agg(jsonb_build_object('question',value->>'question','answer',value->>'answer')) from jsonb_array_elements(coalesce(p_commerce->'faq','[]'))),'[]'));
  insert into public.listings(id,creator_id,title,category,genre,bpm,price,description,audio_preview_url,cover_image_url,license_type,turnaround,tags,is_active,price_non_exclusive,price_unlimited,price_exclusive,delivery_mp3_path,delivery_unlimited_path,delivery_exclusive_path)
  values(p_listing_id,actor,coalesce(nullif(trim(p_listing->>'title'),''),'Untitled draft'),legacy_category,coalesce(p_listing->>'genre',''),(p_listing->>'bpm')::integer,base_price,coalesce(p_listing->>'description',''),coalesce(p_listing->>'audio_preview_url',''),coalesce(p_listing->>'cover_image_url',''),case when kind='product' then 'Basic Lease'::public.license_type else 'Service'::public.license_type end,case when kind='product' then 'Instant download' when p_commerce->>'deliveryDays' is not null then p_commerce->>'deliveryDays' || ' days' else '' end,array(select jsonb_array_elements_text(coalesce(p_listing->'tags','[]'))),state='published',case when kind='product' then greatest(0.01,case when category='beats' then coalesce((p_listing->>'price_non_exclusive')::numeric,base_price) else base_price end) end,case when kind='product' then greatest(0.01,case when category='beats' then coalesce((p_listing->>'price_unlimited')::numeric,base_price) else base_price end) end,case when kind='product' then greatest(0.01,case when category='beats' then coalesce((p_listing->>'price_exclusive')::numeric,base_price) else base_price end) end,mp3,unlimited,exclusive)
  on conflict(id) do update set title=excluded.title,category=excluded.category,genre=excluded.genre,bpm=excluded.bpm,price=excluded.price,description=excluded.description,audio_preview_url=excluded.audio_preview_url,cover_image_url=excluded.cover_image_url,license_type=excluded.license_type,turnaround=excluded.turnaround,tags=excluded.tags,is_active=excluded.is_active,price_non_exclusive=excluded.price_non_exclusive,price_unlimited=excluded.price_unlimited,price_exclusive=excluded.price_exclusive,delivery_mp3_path=excluded.delivery_mp3_path,delivery_unlimited_path=excluded.delivery_unlimited_path,delivery_exclusive_path=excluded.delivery_exclusive_path where public.listings.creator_id=actor;
  if not found then raise exception 'Only the owner may edit this listing' using errcode='42501'; end if;
  insert into public.commerce_listing_details(listing_id,kind,category,status,details) values(p_listing_id,kind,category,state,details) on conflict(listing_id) do update set kind=excluded.kind,category=excluded.category,status=excluded.status,details=excluded.details,updated_at=now();
  return p_listing_id;
end;
$$;
revoke all on function public.save_commerce_listing(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_commerce_listing(uuid,jsonb,jsonb) to authenticated;

create or replace function public.set_commerce_listing_status(p_listing_id uuid,p_status text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.listings; d public.commerce_listing_details;
begin
  if auth.uid() is null or not public.is_current_account_active() then raise exception 'An active account is required' using errcode='42501'; end if;
  select * into l from public.listings where id=p_listing_id for update;
  if not found or l.creator_id<>auth.uid() then raise exception 'Only the owner may manage this listing' using errcode='42501'; end if;
  if p_status not in ('draft','published','archived') or p_status is null then raise exception 'Invalid listing status' using errcode='22023'; end if;
  select * into d from public.commerce_listing_details where listing_id=l.id;
  if p_status='published' then
    if l.exclusive_sold then raise exception 'An exclusively sold listing cannot be republished' using errcode='22023'; end if;
    if d.details->>'version' is not null then
      perform public.save_commerce_listing(l.id,to_jsonb(l)||jsonb_build_object('expected_creator_id',auth.uid()),d.details || jsonb_build_object('version',1,'kind',d.kind,'category',d.category,'status','published'));
      return;
    end if;
    -- Legacy rows keep their existing base-table publish contract. Advanced
    -- metadata is validated once they are upgraded through the new editor.
    update public.listings set is_active=true where id=l.id;
    if d.listing_id is not null then update public.commerce_listing_details set status='published',details=details||jsonb_build_object('status','published'),updated_at=now() where listing_id=l.id; end if;
    return;
  end if;
  insert into public.commerce_listing_details(listing_id,kind,category,status,details) values(l.id,coalesce(d.kind,case when l.category='Beat' then 'product' else 'service' end),coalesce(d.category,public.music_commerce_legacy_category(l.category)),p_status,coalesce(d.details,'{}'::jsonb)||jsonb_build_object('status',p_status)) on conflict(listing_id) do update set status=excluded.status,details=excluded.details,updated_at=now();
  update public.listings set is_active=false where id=l.id;
end;
$$;
revoke all on function public.set_commerce_listing_status(uuid,text) from public,anon;
grant execute on function public.set_commerce_listing_status(uuid,text) to authenticated;

create or replace function public.purchase_commerce_product(p_listing_id uuid,p_package_id text default null,p_accepted_terms boolean default false,p_expected_buyer uuid default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.listings; d public.commerce_listing_details; selected_package jsonb; amount numeric; order_id uuid; terms jsonb;
begin
  if auth.uid() is null or not public.is_current_account_active() then raise exception 'An active account is required' using errcode='42501'; end if;
  if p_expected_buyer is distinct from auth.uid() then raise exception 'Account changed before purchase' using errcode='42501'; end if;
  if p_accepted_terms is distinct from true then raise exception 'License acceptance is required' using errcode='22023'; end if;
  select * into l from public.listings where id=p_listing_id for update;
  select * into d from public.commerce_listing_details where listing_id=p_listing_id;
  if l.id is null or d.kind is distinct from 'product' or d.category='beats' or d.status<>'published' or not l.is_active or l.exclusive_sold or l.creator_id=auth.uid() or not exists(select 1 from public.profiles where id=l.creator_id and account_status='active') then raise exception 'Product is not available for purchase' using errcode='42501'; end if;
  if p_package_id is not null then
    select value into selected_package from jsonb_array_elements(coalesce(d.details->'packages','[]')) where value->>'id'=p_package_id;
    if selected_package is null then raise exception 'Package not found' using errcode='22023'; end if;
  end if;
  amount:=coalesce((selected_package->>'price')::numeric,l.price);
  if amount<=0 or l.delivery_mp3_path is null then raise exception 'Product is incomplete' using errcode='22023'; end if;
  terms:=jsonb_build_object('version','music-commerce-v1','kind','product','category',d.category,'licenseName',d.details->>'licenseName','licenseTerms',d.details->>'licenseTerms','fileFormats',d.details->'fileFormats','package',selected_package);
  select id into order_id from public.order_requests where listing_id=l.id and buyer_id=auth.uid() and payment_status in ('unpaid','requires_action','failed') and status='requested' and license_snapshot=terms and license_price=amount and delivery_path_snapshot=l.delivery_mp3_path order by created_at desc limit 1;
  if order_id is not null then return order_id; end if;
  insert into public.order_requests(listing_id,buyer_id,creator_id,message,budget,license_tier,license_price,license_terms_version,status,payment_status,currency,license_snapshot,delivery_path_snapshot,listing_title_snapshot)
  values(l.id,auth.uid(),l.creator_id,'',amount,'non_exclusive',amount,'music-commerce-v1','requested','unpaid','USD',terms,l.delivery_mp3_path,l.title) returning id into order_id;
  return order_id;
end;
$$;
revoke all on function public.purchase_commerce_product(uuid,text,boolean,uuid) from public,anon;
grant execute on function public.purchase_commerce_product(uuid,text,boolean,uuid) to authenticated;

create or replace function public.get_commerce_order_delivery(p_order_id uuid)
returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare o public.order_requests; path text;
begin
  if auth.uid() is null or not public.is_current_account_active() then raise exception 'An active account is required' using errcode='42501'; end if;
  select * into o from public.order_requests where id=p_order_id;
  if not found or (o.buyer_id<>auth.uid() and o.creator_id<>auth.uid()) then raise exception 'Order not found' using errcode='42501'; end if;
  if not public.commerce_order_has_settled_payment(o.id) then raise exception 'A settled non-cancelled purchase is required' using errcode='42501'; end if;
  path:=o.delivery_path_snapshot;
  -- Snapshotless historical orders fail closed; review and repair them explicitly.
  -- Never infer a past purchase from today's mutable listing delivery path.
  if path is null or path!~('^' || o.creator_id::text || '/' || o.listing_id::text || '/(mp3|unlimited|exclusive|product)/[^/]+$') then raise exception 'Delivery is not available' using errcode='P0002'; end if;
  return path;
end;
$$;
revoke all on function public.get_commerce_order_delivery(uuid) from public,anon;
grant execute on function public.get_commerce_order_delivery(uuid) to authenticated;

create or replace function public.submit_listing_review(p_order_id uuid,p_rating integer,p_body text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.order_requests;
begin
  if auth.uid() is null or not public.is_current_account_active() then raise exception 'An active account is required' using errcode='42501'; end if;
  select * into o from public.order_requests where id=p_order_id for update;
  if not found or o.buyer_id<>auth.uid() or o.creator_id=auth.uid() or o.payment_status<>'paid' or o.status<>'delivered' or not public.commerce_order_has_settled_payment(o.id) then raise exception 'Reviews require your own paid, delivered order' using errcode='42501'; end if;
  if p_rating is null or p_rating<1 or p_rating>5 or length(trim(coalesce(p_body,'')))<10 or length(p_body)>5000 then raise exception 'Review requires 1–5 stars and 10–5000 characters' using errcode='22023'; end if;
  insert into public.listing_reviews(listing_id,order_id,reviewer_id,rating,body) values(o.listing_id,o.id,auth.uid(),p_rating,trim(p_body));
end;
$$;
revoke all on function public.submit_listing_review(uuid,integer,text) from public,anon;
grant execute on function public.submit_listing_review(uuid,integer,text) to authenticated;


create or replace function public.commerce_review_eligibility(p_listing_id uuid)
returns table(order_id uuid,listing_title text) language sql stable security definer set search_path=pg_catalog,public as $$
  select o.id,coalesce(o.listing_title_snapshot,l.title)
  from public.order_requests o join public.listings l on l.id=o.listing_id
  where auth.uid() is not null and public.is_current_account_active() and o.listing_id=p_listing_id and o.buyer_id=auth.uid() and o.creator_id<>auth.uid() and o.payment_status='paid' and o.status='delivered' and public.commerce_order_has_settled_payment(o.id) and not exists(select 1 from public.listing_reviews r where r.order_id=o.id)
  order by o.created_at desc limit 50;
$$;
revoke all on function public.commerce_review_eligibility(uuid) from public,anon;
grant execute on function public.commerce_review_eligibility(uuid) to authenticated;


-- Defense in depth: even a later accidental table INSERT grant cannot invent
-- a verified review or attach it to somebody else's order.
create or replace function public.protect_genuine_listing_review()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare o public.order_requests;
begin
  if tg_op='UPDATE' then
    if (to_jsonb(new)-'is_published') is distinct from (to_jsonb(old)-'is_published') then raise exception 'Verified review content is immutable' using errcode='42501'; end if;
    return new;
  end if;
  select * into o from public.order_requests where id=new.order_id;
  if auth.uid() is null or new.reviewer_id is distinct from auth.uid() or new.reviewer_id is distinct from o.buyer_id or new.listing_id is distinct from o.listing_id or o.creator_id=auth.uid() or o.status is distinct from 'delivered'::public.order_status or not public.commerce_order_has_settled_payment(new.order_id) then raise exception 'Reviews require your own settled delivered purchase' using errcode='42501'; end if;
  new.created_at:=now();
  new.is_published:=true;
  return new;
end;
$$;
revoke all on function public.protect_genuine_listing_review() from public,anon,authenticated;
create trigger protect_genuine_listing_review before insert or update on public.listing_reviews for each row execute function public.protect_genuine_listing_review();

-- A public bucket endpoint bypasses read policies: enforce private bucket state.
update storage.buckets set public=false, file_size_limit=524288000, allowed_mime_types=array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','application/zip','application/x-zip-compressed'] where id='license-deliverables';
update storage.buckets set file_size_limit=26214400, allowed_mime_types=array['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/webm'] where id='audio-previews';

create or replace function public.can_read_commerce_delivery(p_name text)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select auth.uid() is not null and public.is_current_account_active() and (
  split_part(p_name,'/',1)=auth.uid()::text or exists(
   select 1 from public.order_requests o join public.listings l on l.id=o.listing_id where o.buyer_id=auth.uid() and o.payment_status='paid' and o.status<>'cancelled' and public.commerce_order_has_settled_payment(o.id) and o.delivery_path_snapshot=p_name
  )
 );
$$;
revoke all on function public.can_read_commerce_delivery(text) from public,anon;
grant execute on function public.can_read_commerce_delivery(text) to anon,authenticated;
create policy "Commerce paid snapshot readers" on storage.objects for select to authenticated using(bucket_id='license-deliverables' and public.can_read_commerce_delivery(name));
-- Restrictive policies cap every surviving legacy permissive storage policy.
create policy "Commerce delivery snapshot ceiling" on storage.objects as restrictive for select to anon,authenticated using(bucket_id<>'license-deliverables' or public.can_read_commerce_delivery(name));
create policy "Commerce delivery immutable objects" on storage.objects as restrictive for update to anon,authenticated using(bucket_id<>'license-deliverables') with check(bucket_id<>'license-deliverables');
create policy "Commerce delivery owner insert ceiling" on storage.objects as restrictive for insert to anon,authenticated with check(bucket_id<>'license-deliverables' or (public.is_current_account_active() and owner=auth.uid() and split_part(name,'/',1)=auth.uid()::text and name!~'(^|/)\.\.(/|$)'));
create policy "Commerce delivery preserve referenced objects" on storage.objects as restrictive for delete to anon,authenticated using(bucket_id<>'license-deliverables' or (public.is_current_account_active() and owner=auth.uid() and split_part(name,'/',1)=auth.uid()::text and not exists(select 1 from public.listings where name in (delivery_mp3_path,delivery_unlimited_path,delivery_exclusive_path)) and not exists(select 1 from public.order_requests where delivery_path_snapshot=name)));


-- Existing public base-table reads must not reveal new draft/archived records.
-- Definer helper avoids a listings -> details -> listings RLS recursion.
create or replace function public.commerce_listing_visible(p_id uuid,p_creator uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select p_creator=auth.uid() or exists(select 1 from public.order_requests where listing_id=p_id and (buyer_id=auth.uid() or creator_id=auth.uid())) or not exists(select 1 from public.commerce_listing_details where listing_id=p_id and status<>'published');
$$;
revoke all on function public.commerce_listing_visible(uuid,uuid) from public;
grant execute on function public.commerce_listing_visible(uuid,uuid) to anon,authenticated;
create policy "Commerce listing visibility ceiling" on public.listings as restrictive for select to anon,authenticated using(public.commerce_listing_visible(id,creator_id));


-- Versioned standard beat terms mirror the unchanged application templates.
-- The accepted agreement is validated, then rebuilt on the trusted side; a
-- buyer cannot replace MP3 terms with fabricated unlimited/exclusive rights.
create or replace function public.commerce_standard_beat_license(p_tier public.license_tier)
returns jsonb language sql immutable set search_path=pg_catalog,public as $$
 select $music_license_templates${
  "non_exclusive": {
    "version": "2026-07-07",
    "tier": "nonExclusive",
    "databaseTier": "non_exclusive",
    "removesFromMarket": false,
    "copy": {
      "tr": {
        "name": "MP3 Lisansı",
        "qualifier": "Non-Exclusive",
        "summary": "2.500 stream veya kopyaya kadar temel yayın lisansı.",
        "files": [
          "MP3"
        ],
        "terms": [
          "2.500 stream / 2.500 kopya",
          "1 monetize edilmemiş video",
          "Radyo yayınına kapalı",
          "Non-exclusive kullanım",
          "Kredi zorunlu: Prod. by [Üretici adı]"
        ],
        "deliveryLabel": "MP3 teslim paketi"
      },
      "en": {
        "name": "MP3 License",
        "qualifier": "Non-Exclusive",
        "summary": "Entry license for up to 2,500 streams or copies.",
        "files": [
          "MP3"
        ],
        "terms": [
          "2,500 streams / 2,500 copies",
          "1 non-monetized video",
          "No radio use",
          "Non-exclusive use",
          "Credit required: Prod. by [Creator name]"
        ],
        "deliveryLabel": "MP3 delivery package"
      }
    },
    "legalNotice": {
      "tr": "Lisans şartları standart şablon niteliğindedir; nihai kullanım için hukuki inceleme önerilir.",
      "en": "License terms are provided as a standard template; legal review is recommended for final use."
    }
  },
  "unlimited": {
    "version": "2026-07-07",
    "tier": "unlimited",
    "databaseTier": "unlimited",
    "removesFromMarket": false,
    "copy": {
      "tr": {
        "name": "WAV + Trackout Lisansı",
        "qualifier": "Unlimited",
        "summary": "Sınırsız dijital dağıtım ve profesyonel miks için trackout erişimi.",
        "files": [
          "WAV",
          "MP3",
          "Trackout ZIP"
        ],
        "terms": [
          "Sınırsız stream ve kopya",
          "Monetize video serbest",
          "Sınırlı radyo hakkı",
          "Non-exclusive kullanım",
          "Kredi opsiyonel"
        ],
        "deliveryLabel": "WAV + MP3 + Trackout paketi"
      },
      "en": {
        "name": "WAV + Trackout License",
        "qualifier": "Unlimited",
        "summary": "Unlimited digital distribution with trackouts for a professional mix.",
        "files": [
          "WAV",
          "MP3",
          "Trackout ZIP"
        ],
        "terms": [
          "Unlimited streams and copies",
          "Monetized video allowed",
          "Limited radio rights",
          "Non-exclusive use",
          "Credit optional"
        ],
        "deliveryLabel": "WAV + MP3 + Trackout package"
      }
    },
    "legalNotice": {
      "tr": "Lisans şartları standart şablon niteliğindedir; nihai kullanım için hukuki inceleme önerilir.",
      "en": "License terms are provided as a standard template; legal review is recommended for final use."
    }
  },
  "exclusive": {
    "version": "2026-07-07",
    "tier": "exclusive",
    "databaseTier": "exclusive",
    "removesFromMarket": true,
    "copy": {
      "tr": {
        "name": "Exclusive Lisans",
        "qualifier": "Tam Haklar",
        "summary": "Tüm teslim dosyaları, sınırsız kullanım ve ilanın satıştan kaldırılması.",
        "files": [
          "WAV",
          "MP3",
          "Trackout ZIP",
          "Varsa proje dosyası"
        ],
        "terms": [
          "Sınırsız kullanım ve dağıtım",
          "Tüm mevcut prodüksiyon dosyaları",
          "Satıştan sonra ilan kapanır",
          "Diğer lisans satışları durur",
          "Kredi opsiyonel"
        ],
        "deliveryLabel": "Exclusive tam dosya paketi"
      },
      "en": {
        "name": "Exclusive License",
        "qualifier": "Full Rights",
        "summary": "Every available production file, unlimited use, and marketplace removal.",
        "files": [
          "WAV",
          "MP3",
          "Trackout ZIP",
          "Project file when available"
        ],
        "terms": [
          "Unlimited use and distribution",
          "All available production files",
          "Listing closes after purchase",
          "All other license sales stop",
          "Credit optional"
        ],
        "deliveryLabel": "Exclusive full-file package"
      }
    },
    "legalNotice": {
      "tr": "Lisans şartları standart şablon niteliğindedir; nihai kullanım için hukuki inceleme önerilir.",
      "en": "License terms are provided as a standard template; legal review is recommended for final use."
    }
  }
}$music_license_templates$::jsonb -> p_tier::text;
$$;
revoke all on function public.commerce_standard_beat_license(public.license_tier) from public,anon,authenticated;

-- Keep the supported beat RPC behavior, while preventing a generic product
-- from being purchased through the legacy beat-license terms path.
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
  canonical_snapshot jsonb;
  standard_template jsonb;
begin
  if buyer is null or not public.is_current_account_active() then
    raise exception 'An active account is required' using errcode = '42501';
  end if;

  if p_license_snapshot->>'expectedBuyerId' is not null and p_license_snapshot->>'expectedBuyerId'<>buyer::text then raise exception 'Account changed before license purchase' using errcode='42501'; end if;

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

  if exists(select 1 from public.commerce_listing_details where listing_id=p_listing_id and (kind<>'product' or category<>'beats' or status<>'published')) then
    raise exception 'Use this product’s commerce checkout' using errcode='22023';
  end if;

  if selected_listing.category <> 'Beat' then
    raise exception 'This listing is not licensable' using errcode = '22023';
  end if;

  if selected_listing.creator_id = buyer then
    raise exception 'You cannot license your own listing' using errcode = '22023';
  end if;

  if not selected_listing.is_active or selected_listing.exclusive_sold or not exists(select 1 from public.profiles where id=selected_listing.creator_id and account_status='active') then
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

  standard_template:=public.commerce_standard_beat_license(p_license_tier);
  if jsonb_typeof(p_license_snapshot)<>'object' or p_license_snapshot is null or standard_template is null then raise exception 'Accept the current standard license terms' using errcode='22023'; end if;
  if jsonb_typeof(p_license_snapshot->'price') is distinct from 'number' then raise exception 'Invalid license quote' using errcode='22023'; end if;
  if p_license_snapshot->>'version' is distinct from standard_template->>'version'
    or p_license_snapshot->>'listingId' is distinct from selected_listing.id::text
    or p_license_snapshot->>'creatorId' is distinct from selected_listing.creator_id::text
    or p_license_snapshot->>'listingTitle' is distinct from selected_listing.title
    or p_license_snapshot->>'tier' is distinct from standard_template->>'tier'
    or p_license_snapshot->>'databaseTier' is distinct from p_license_tier::text
    or (p_license_snapshot->>'price')::numeric is distinct from resolved_price
    or p_license_snapshot->>'currency' is distinct from 'USD'
    or p_license_snapshot->'removesFromMarket' is distinct from standard_template->'removesFromMarket'
    or p_license_snapshot->'copy' is distinct from standard_template->'copy'
    or p_license_snapshot->'legalNotice' is distinct from standard_template->'legalNotice' then
    raise exception 'License quote or terms changed; refresh checkout and accept again' using errcode='22023';
  end if;
  canonical_snapshot:=standard_template || jsonb_build_object('kind','product','category','beats','price',resolved_price,'currency','USD','listingId',selected_listing.id,'listingTitle',selected_listing.title,'creatorId',selected_listing.creator_id,'capturedAt',now(),'expectedBuyerId',buyer);

  -- One unpaid attempt per buyer/listing/tier keeps retries from piling up.
  select id into new_order_id
  from public.order_requests
  where listing_id = p_listing_id
    and buyer_id = buyer
    and license_tier = p_license_tier
    and payment_status in ('unpaid', 'requires_action', 'failed')
    and status = 'requested'
    and license_price = resolved_price
    and delivery_path_snapshot = delivery_path
    and (license_snapshot - 'capturedAt') is not distinct from (canonical_snapshot - 'capturedAt')
    and listing_title_snapshot = selected_listing.title
    and currency = 'USD'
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
    standard_template ->> 'version',
    'requested', 'unpaid', 'USD',
    canonical_snapshot, delivery_path, selected_listing.title
  )
  returning id into new_order_id;

  -- NOTE: exclusivity is now claimed by settle_order_payment, never here.
  -- Reserving it pre-payment let anyone delete any listing for free.

  return new_order_id;
end;
$$;

revoke all on function public.purchase_listing_license(uuid, public.license_tier, jsonb) from public, anon, authenticated;
grant execute on function public.purchase_listing_license(uuid, public.license_tier, jsonb) to authenticated;

commit;
