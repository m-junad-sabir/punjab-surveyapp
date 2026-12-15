-- Add storage for encrypted respondent contact details and keyed blind indexes.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.respondents') IS NULL THEN
    RAISE EXCEPTION 'Apply self-registration migration 20 before migration 22';
  END IF;
END
$$;

ALTER TABLE public.respondents
  ADD COLUMN IF NOT EXISTS email_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS email_hash TEXT,
  ADD COLUMN IF NOT EXISTS phone_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS phone_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_resp_email_hash
  ON public.respondents (email_hash)
  WHERE email_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_resp_phone_hash
  ON public.respondents (phone_hash)
  WHERE phone_hash IS NOT NULL;

COMMIT;