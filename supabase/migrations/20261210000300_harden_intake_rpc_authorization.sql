-- REVIEW ONLY: not applied by the authorization implementation task.
-- Requires the waitlist, email-outbox and 20260828_waitlist_launch_signal migrations.
-- Deploy the matching server service-role callers before applying this migration.
-- No rows, table structures, public aggregate reads or JAM Match inputs are changed.

begin;

-- Fail before any privilege changes if this is not the expected baseline.
do $$
declare
  required_signature text;
begin
  foreach required_signature in array array[
    'public.join_waitlist(text,text,text,public.waitlist_persona,text[],text,text,jsonb,boolean,boolean,text,text)',
    'public.join_waitlist(text,text,text,public.waitlist_persona,text[],text,text,jsonb,boolean,boolean,text,text,jsonb)',
    'public.verify_waitlist_entry(text)',
    'public.enqueue_email(text,text,text,jsonb,text,text)',
    'public.get_waitlist_stats()'
  ] loop
    if to_regprocedure(required_signature) is null then
      raise exception 'Authorization migration prerequisite missing: %', required_signature;
    end if;
  end loop;

  -- An unexpected overload must be reviewed rather than left executable silently.
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('join_waitlist', 'verify_waitlist_entry', 'enqueue_email')
      and p.oid not in (
        'public.join_waitlist(text,text,text,public.waitlist_persona,text[],text,text,jsonb,boolean,boolean,text,text)'::regprocedure,
        'public.join_waitlist(text,text,text,public.waitlist_persona,text[],text,text,jsonb,boolean,boolean,text,text,jsonb)'::regprocedure,
        'public.verify_waitlist_entry(text)'::regprocedure,
        'public.enqueue_email(text,text,text,jsonb,text,text)'::regprocedure
      )
  ) then
    raise exception 'Unexpected intake RPC overload: review deployed signatures before applying';
  end if;
end;
$$;

-- A browser must not supply its own verification hash, prove an arbitrary inbox,
-- or enqueue mail. Public HTTP routes still validate/rate-limit requests and use
-- the server-only credential for these narrowly identified trusted operations.
revoke all on function public.join_waitlist(
  text, text, text, public.waitlist_persona, text[], text, text, jsonb,
  boolean, boolean, text, text
) from public, anon, authenticated;
revoke all on function public.join_waitlist(
  text, text, text, public.waitlist_persona, text[], text, text, jsonb,
  boolean, boolean, text, text, jsonb
) from public, anon, authenticated;
revoke all on function public.verify_waitlist_entry(text) from public, anon, authenticated;
revoke all on function public.enqueue_email(text, text, text, jsonb, text, text)
  from public, anon, authenticated;

grant execute on function public.join_waitlist(
  text, text, text, public.waitlist_persona, text[], text, text, jsonb,
  boolean, boolean, text, text
) to service_role;
grant execute on function public.join_waitlist(
  text, text, text, public.waitlist_persona, text[], text, text, jsonb,
  boolean, boolean, text, text, jsonb
) to service_role;
grant execute on function public.verify_waitlist_entry(text) to service_role;
grant execute on function public.enqueue_email(text, text, text, jsonb, text, text)
  to service_role;

-- Enqueue and delivery-state mutation belong to trusted producers only. Preserve
-- existing capability-gated admin SELECT and anonymous aggregate stats RPC.
revoke insert, update, delete, truncate, references, trigger on public.email_outbox
  from public, anon, authenticated;
grant select, insert, update on public.email_outbox to service_role;

-- A prior column-specific grant survives table-level REVOKE; remove that path
-- too while preserving the trusted sender's table privileges.
do $$
declare
  columns_sql text;
begin
  select string_agg(quote_ident(a.attname), ', ') into columns_sql
  from pg_catalog.pg_attribute a
  where a.attrelid = 'public.email_outbox'::regclass
    and a.attnum > 0 and not a.attisdropped;
  execute format(
    'revoke insert (%s), update (%s) on public.email_outbox from public, anon, authenticated',
    columns_sql, columns_sql
  );
end;
$$;

notify pgrst, 'reload schema';

commit;
