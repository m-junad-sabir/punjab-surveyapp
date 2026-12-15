BEGIN;

LOCK TABLE public.respondents IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.respondents
     WHERE (email_normalized IS NULL
            AND (email_encrypted IS NOT NULL OR email_hash IS NOT NULL))
        OR (phone_e164 IS NULL
            AND (phone_encrypted IS NOT NULL OR phone_hash IS NOT NULL))
  ) THEN
    RAISE EXCEPTION
      'Cannot roll back migration 22 while encrypted-only respondent contacts exist';
  END IF;
END
$$;

DROP INDEX IF EXISTS public.ux_resp_email_hash;
DROP INDEX IF EXISTS public.ix_resp_phone_hash;

ALTER TABLE public.respondents
  DROP COLUMN IF EXISTS email_encrypted,
  DROP COLUMN IF EXISTS email_hash,
  DROP COLUMN IF EXISTS phone_encrypted,
  DROP COLUMN IF EXISTS phone_hash;

COMMIT;