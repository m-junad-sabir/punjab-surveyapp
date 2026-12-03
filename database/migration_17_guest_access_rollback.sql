-- Roll back migration 17 only after migration 18 has been rolled back.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.guest_migration_state') IS NOT NULL
     OR to_regclass('public.guest_submissions') IS NOT NULL
     OR to_regclass('public.guest_answers') IS NOT NULL
     OR to_regclass('public.form_assignments') IS NOT NULL THEN
    RAISE EXCEPTION 'Roll back migration 18 before migration 17';
  END IF;

  IF EXISTS (SELECT 1 FROM public.audit_logs)
     OR EXISTS (SELECT 1 FROM public.guest_invitations)
     OR EXISTS (SELECT 1 FROM public.guest_sessions)
     OR EXISTS (SELECT 1 FROM public.guest_devices)
     OR EXISTS (SELECT 1 FROM public.respondent_assignments)
     OR EXISTS (SELECT 1 FROM public.respondents) THEN
    RAISE EXCEPTION 'Cannot roll back migration 17 while guest or audit data exists; export/remove it intentionally first';
  END IF;
END
$$;

DROP TRIGGER IF EXISTS trg_guest_audit_logs_hash_insert ON public.audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_update_delete ON public.audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_no_truncate ON public.audit_logs;
DROP TRIGGER IF EXISTS trg_guest_audit_logs_serialize_inserts ON public.audit_logs;

REVOKE ALL ON TABLE public.audit_logs FROM guest_audit_writer;
REVOKE ALL ON SEQUENCE public.audit_logs_id_seq FROM guest_audit_writer;

DROP TABLE public.audit_logs;
DROP TABLE public.guest_invitations;
DROP TABLE public.guest_sessions;
DROP TABLE public.guest_devices;
DROP TABLE public.respondent_assignments;
DROP TABLE public.respondents;

DROP FUNCTION IF EXISTS public.set_guest_audit_log_hashes();
DROP FUNCTION IF EXISTS public.reject_guest_audit_log_mutation();
DROP FUNCTION IF EXISTS public.lock_guest_audit_log_inserts();

DROP ROLE guest_audit_writer;

COMMIT;
