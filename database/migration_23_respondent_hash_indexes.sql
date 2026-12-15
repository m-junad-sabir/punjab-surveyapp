-- Remove plaintext contact indexes after the hash-based writer is deployed.
BEGIN;

LOCK TABLE public.respondents IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF to_regclass('public.respondents') IS NULL THEN
    RAISE EXCEPTION 'Apply self-registration migration 20 before migration 23';
  END IF;

  IF to_regclass('public.ux_resp_email_hash') IS NULL THEN
    RAISE EXCEPTION 'Apply migration 22 before migration 23';
  END IF;

  IF NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.respondents'::regclass
          AND attname = 'email_encrypted'
          AND NOT attisdropped
     )
     OR NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.respondents'::regclass
          AND attname = 'email_hash'
          AND NOT attisdropped
     )
     OR NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.respondents'::regclass
          AND attname = 'phone_encrypted'
          AND NOT attisdropped
     )
     OR NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.respondents'::regclass
          AND attname = 'phone_hash'
          AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'Apply migration 22 before migration 23';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.respondents
     WHERE (email_normalized IS NOT NULL
            AND (email_encrypted IS NULL OR email_hash IS NULL))
        OR (phone_e164 IS NOT NULL
            AND (phone_encrypted IS NULL OR phone_hash IS NULL))
  ) THEN
    RAISE EXCEPTION 'Run the respondent encryption backfill before migration 23';
  END IF;
END
$$;

DROP INDEX IF EXISTS public.uq_respondents_email_normalized;
DROP INDEX IF EXISTS public.idx_respondents_phone_e164;

COMMIT;
