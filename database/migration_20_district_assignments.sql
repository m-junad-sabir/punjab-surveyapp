BEGIN;

CREATE TABLE IF NOT EXISTS user_district_assignments (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  district_id integer NOT NULL REFERENCES districts(id) ON DELETE RESTRICT,
  assignment_role varchar(20) NOT NULL
    CHECK (assignment_role IN ('SUPERVISOR', 'SURVEYOR')),
  supervisor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_to timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  CONSTRAINT user_district_assignments_supervisor_role_check
    CHECK (assignment_role = 'SURVEYOR' OR supervisor_id IS NULL),
  CONSTRAINT user_district_assignments_validity_check
    CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CONSTRAINT user_district_assignments_active_validity_check
    CHECK (NOT is_active OR valid_to IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_district_assignments_active_user_district
  ON user_district_assignments (user_id, district_id)
  WHERE is_active;

CREATE INDEX IF NOT EXISTS idx_user_district_assignments_active_district_role
  ON user_district_assignments (district_id, assignment_role)
  WHERE is_active;

CREATE INDEX IF NOT EXISTS idx_user_district_assignments_active_supervisor
  ON user_district_assignments (supervisor_id, district_id)
  WHERE is_active AND supervisor_id IS NOT NULL;

ALTER TABLE survey_responses
  ADD COLUMN IF NOT EXISTS district_id integer REFERENCES districts(id);

UPDATE survey_responses response
   SET district_id = unit.district_id
  FROM industrial_units unit
 WHERE unit.id = response.unit_id
   AND response.district_id IS NULL
   AND unit.district_id IS NOT NULL;

UPDATE survey_responses response
   SET assigned_supervisor_id = COALESCE(
     (
       SELECT assignment.supervisor_id
         FROM user_district_assignments assignment
         JOIN user_district_assignments lead
           ON lead.user_id = assignment.supervisor_id
          AND lead.district_id = assignment.district_id
          AND lead.assignment_role = 'SUPERVISOR'
          AND lead.is_active
        WHERE assignment.user_id = response.surveyor_id
          AND assignment.district_id = response.district_id
          AND assignment.assignment_role = 'SURVEYOR'
          AND assignment.is_active
          AND assignment.supervisor_id IS NOT NULL
        ORDER BY assignment.valid_from DESC, assignment.id DESC
        LIMIT 1
     ),
     (
       SELECT legacy.supervisor_id
         FROM users surveyor
         JOIN users legacy ON legacy.id = surveyor.supervisor_id AND legacy.is_active
         JOIN roles role ON role.id = legacy.role_id AND role.code = 'SUPERVISOR'
         JOIN user_district_assignments lead
           ON lead.user_id = legacy.id
          AND lead.district_id = response.district_id
          AND lead.assignment_role = 'SUPERVISOR'
          AND lead.is_active
        WHERE surveyor.id = response.surveyor_id
        LIMIT 1
     ),
     (
       SELECT lead.user_id
         FROM user_district_assignments lead
         JOIN users supervisor ON supervisor.id = lead.user_id AND supervisor.is_active
         JOIN roles role ON role.id = supervisor.role_id AND role.code = 'SUPERVISOR'
        WHERE lead.district_id = response.district_id
          AND lead.assignment_role = 'SUPERVISOR'
          AND lead.is_active
        ORDER BY lead.valid_from, lead.user_id
        LIMIT 1
     )
   )
 WHERE response.assigned_supervisor_id IS NULL
   AND response.district_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_survey_responses_district_status
  ON survey_responses (district_id, status);

CREATE INDEX IF NOT EXISTS idx_survey_responses_assigned_supervisor_status
  ON survey_responses (assigned_supervisor_id, status)
  WHERE assigned_supervisor_id IS NOT NULL;

COMMIT;
