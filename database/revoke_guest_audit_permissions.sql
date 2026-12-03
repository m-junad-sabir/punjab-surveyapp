-- Apply with: psql -v ON_ERROR_STOP=1 -v app_role=runtime_role -f this_file.sql
\set ON_ERROR_STOP on

BEGIN;

SELECT format(
  'DO $check$ BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname = %L AND NOT rolsuper
     ) THEN
       RAISE EXCEPTION ''app_role must exist and must not be a superuser'';
     END IF;
     IF EXISTS (
       SELECT 1
         FROM pg_catalog.pg_roles role_info
        WHERE role_info.rolname = %L
          AND role_info.oid = (
            SELECT relowner FROM pg_catalog.pg_class
             WHERE oid = %L::regclass
          )
     ) THEN
       RAISE EXCEPTION ''app_role must not own audit_logs'';
     END IF;
   END $check$;',
  :'app_role',
  :'app_role',
  'public.audit_logs'
) \gexec

SELECT format('REVOKE ALL PRIVILEGES ON TABLE public.audit_logs FROM %I', :'app_role') \gexec
SELECT format(
  'REVOKE ALL PRIVILEGES ON SEQUENCE %s FROM %I',
  pg_get_serial_sequence('public.audit_logs', 'sequence_no')::regclass,
  :'app_role'
) \gexec
SELECT format('GRANT SELECT, INSERT ON TABLE public.audit_logs TO %I', :'app_role') \gexec
SELECT format(
  'GRANT USAGE, SELECT ON SEQUENCE %s TO %I',
  pg_get_serial_sequence('public.audit_logs', 'sequence_no')::regclass,
  :'app_role'
) \gexec

SELECT format(
  'DO $check$ BEGIN
     IF has_table_privilege(%L, ''public.audit_logs'', ''UPDATE'')
        OR has_table_privilege(%L, ''public.audit_logs'', ''DELETE'')
        OR has_table_privilege(%L, ''public.audit_logs'', ''TRUNCATE'')
        OR has_sequence_privilege(%L, %L, ''UPDATE'') THEN
       RAISE EXCEPTION ''app_role still has mutation privileges via ownership or inherited role grants'';
     END IF;
   END $check$;',
  :'app_role',
  :'app_role',
  :'app_role',
  :'app_role',
  pg_get_serial_sequence('public.audit_logs', 'sequence_no')
) \gexec

COMMIT;
