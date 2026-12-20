-- OPTIONAL READ-ONLY REVIEW QUERIES. Not executed by the coding agent.
-- No row data, environment values, tokens or function bodies are returned.
-- Use an explicitly selected target and keep the resulting metadata private.
begin read only;

-- Verify the deployed policy inventory, including unexpected permissive paths.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_catalog.pg_policies
where (schemaname = 'public' and tablename in (
  'admin_accounts', 'profiles', 'listings', 'order_requests', 'reports',
  'support_tickets', 'platform_settings', 'platform_skills', 'badge_definitions',
  'badge_awards', 'waitlist_entries', 'waitlist_referrals', 'waitlist_events',
  'launch_invites', 'profile_beta_access', 'profile_retention_settings',
  'messages', 'conversations', 'collab_projects', 'collab_participants',
  'collab_versions', 'collab_comments', 'notifications', 'email_outbox'
)) or (schemaname = 'storage' and tablename = 'objects')
order by schemaname, tablename, policyname;

-- All overloads and their effective browser/server EXECUTE privileges. Confirm
-- SECURITY DEFINER owners are trusted, and review any custom exposed DB roles.
select p.oid::regprocedure as signature, pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer, p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_execute
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'is_admin', 'is_current_user_admin', 'current_admin_role', 'admin_has',
  'is_current_account_active', 'admin_set_profile_status', 'admin_set_admin_role',
  'admin_set_listing_state', 'admin_release_exclusive', 'set_order_status',
  'purchase_listing_license', 'record_admin_action', 'resolve_report',
  'grant_badge', 'revoke_badge', 'get_admin_overview', 'get_admin_overview_v2',
  'join_waitlist', 'verify_waitlist_entry', 'enqueue_email', 'get_waitlist_stats'
)
order by p.proname, p.oid::regprocedure::text;

-- Table-level REVOKE does not revoke preexisting column grants.
select grantee, table_schema, table_name, privilege_type
from information_schema.table_privileges
where grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
  and table_schema = 'public'
  and table_name in (
    'admin_accounts', 'reports', 'support_tickets', 'profile_beta_access',
    'profile_retention_settings', 'waitlist_entries', 'launch_invites', 'email_outbox',
    'my_reports', 'my_support_tickets'
  )
order by table_name, grantee, privilege_type;

select grantee, table_schema, table_name, column_name, privilege_type
from information_schema.column_privileges
where grantee in ('PUBLIC', 'anon', 'authenticated')
  and table_schema = 'public'
  and table_name in (
    'admin_accounts', 'reports', 'support_tickets', 'profile_beta_access',
    'profile_retention_settings', 'waitlist_entries', 'launch_invites', 'email_outbox'
  )
order by table_name, grantee, privilege_type, column_name;

select n.nspname as schema_name, c.relname, pg_get_userbyid(c.relowner) as owner,
       c.relrowsecurity, c.relforcerowsecurity, c.reloptions
from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in (
  'admin_accounts', 'profiles', 'listings', 'order_requests',
  'my_reports', 'my_support_tickets', 'reports', 'support_tickets'
)
order by c.relname;

select t.tgrelid::regclass as table_name, t.tgname,
       t.tgfoid::regprocedure as trigger_function, t.tgenabled
from pg_catalog.pg_trigger t
where not t.tgisinternal and t.tgrelid in (
  'public.profiles'::regclass, 'public.listings'::regclass,
  'public.order_requests'::regclass, 'public.reports'::regclass,
  'public.support_tickets'::regclass, 'public.badge_awards'::regclass
)
order by t.tgrelid::regclass::text, t.tgname;

rollback;
