-- Speeds up the signed-in surveyor's newest-first approved survey list.
BEGIN;

CREATE INDEX IF NOT EXISTS idx_survey_responses_surveyor_confirmed
  ON survey_responses (surveyor_id, confirmed_at DESC NULLS LAST, id DESC)
  WHERE status = 'CONFIRMED';

COMMIT;
