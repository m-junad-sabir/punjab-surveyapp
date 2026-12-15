BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_respondents_email_normalized
  ON public.respondents (email_normalized);

CREATE INDEX IF NOT EXISTS idx_respondents_phone_e164
  ON public.respondents (phone_e164)
  WHERE phone_e164 IS NOT NULL;

COMMIT;
