BEGIN;

ALTER TABLE survey_responses
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS assigned_supervisor_id uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS rejection_section_code char(1),
  ADD COLUMN IF NOT EXISTS answers_snapshot jsonb;

UPDATE survey_responses sr
   SET rejection_reason = COALESCE(
         NULLIF(BTRIM(sr.rejection_reason), ''),
         (
           SELECT NULLIF(BTRIM(log.remarks), '')
             FROM unit_approval_log log
            WHERE log.response_id = sr.id
              AND log.action = 'REJECTED'
            ORDER BY log.acted_at DESC, log.id DESC
            LIMIT 1
         ),
         'Legacy rejection'
       ),
       rejected_by = COALESCE(
         sr.rejected_by,
         (
           SELECT log.acted_by
             FROM unit_approval_log log
            WHERE log.response_id = sr.id
              AND log.action = 'REJECTED'
            ORDER BY log.acted_at DESC, log.id DESC
            LIMIT 1
         )
       ),
       rejected_at = COALESCE(
         sr.rejected_at,
         (
           SELECT log.acted_at
             FROM unit_approval_log log
            WHERE log.response_id = sr.id
              AND log.action = 'REJECTED'
            ORDER BY log.acted_at DESC, log.id DESC
            LIMIT 1
         )
       )
 WHERE sr.status = 'REJECTED';

ALTER TABLE survey_responses
  DROP CONSTRAINT IF EXISTS survey_responses_status_check;
ALTER TABLE survey_responses
  ADD CONSTRAINT survey_responses_status_check
  CHECK (status IN ('DRAFT', 'PENDING_CONFIRMATION', 'SUBMITTED', 'CONFIRMED', 'RETURNED', 'REJECTED'));

ALTER TABLE survey_responses
  DROP CONSTRAINT IF EXISTS survey_responses_rejection_reason_check;
ALTER TABLE survey_responses
  ADD CONSTRAINT survey_responses_rejection_reason_check
  CHECK (status <> 'REJECTED' OR NULLIF(BTRIM(rejection_reason), '') IS NOT NULL);

ALTER TABLE unit_approval_log
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS section_code char(1);

ALTER TABLE unit_approval_log
  DROP CONSTRAINT IF EXISTS unit_approval_log_section_code_check;
ALTER TABLE unit_approval_log
  ADD CONSTRAINT unit_approval_log_section_code_check
  CHECK (section_code IS NULL OR section_code ~ '^[A-L]$');

ALTER TABLE survey_responses
  DROP CONSTRAINT IF EXISTS survey_responses_rejection_section_code_check;
ALTER TABLE survey_responses
  ADD CONSTRAINT survey_responses_rejection_section_code_check
  CHECK (rejection_section_code IS NULL OR rejection_section_code ~ '^[A-L]$');

ALTER TABLE survey_attachments
  ADD COLUMN IF NOT EXISTS source_photo_id uuid;

UPDATE industrial_units
   SET approval_status = 'RETURNED'
 WHERE approval_status = 'REJECTED';

CREATE INDEX IF NOT EXISTS idx_survey_responses_returned
  ON survey_responses (surveyor_id, rejected_at DESC, id DESC)
  WHERE status = 'REJECTED';

COMMIT;
