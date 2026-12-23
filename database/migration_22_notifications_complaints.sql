-- Workplan 4, Phases 13 and 10: notifications, complaints, and complaint media.
BEGIN;

CREATE TABLE IF NOT EXISTS notifications (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type varchar(40) NOT NULL,
  title varchar(200) NOT NULL,
  body text,
  entity_type varchar(40),
  entity_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON notifications (user_id, read_at, created_at DESC);

CREATE SEQUENCE IF NOT EXISTS complaint_code_seq;

CREATE TABLE IF NOT EXISTS complaints (
  id uuid PRIMARY KEY,
  complaint_code varchar(12) NOT NULL UNIQUE
    DEFAULT ('PIC_' || lpad(nextval('complaint_code_seq')::text, 5, '0'))
    CHECK (complaint_code ~ '^PIC_[0-9]{5,}$'),
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  district_id integer NOT NULL REFERENCES districts(id),
  category varchar(30) NOT NULL
    CHECK (category IN ('ACCESS_DENIED', 'SAFETY', 'UNIT_CLOSED', 'HARASSMENT', 'TECHNICAL', 'OTHER')),
  message text NOT NULL CHECK (length(btrim(message)) > 0),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m double precision,
  location geometry(Point, 4326),
  status varchar(20) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  client_created_at timestamptz,
  resolved_at timestamptz
);
ALTER SEQUENCE complaint_code_seq OWNED BY complaints.complaint_code;

CREATE INDEX IF NOT EXISTS idx_complaints_district_status_created
  ON complaints (district_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_reporter_created
  ON complaints (reporter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_location
  ON complaints USING gist (location);

CREATE TABLE IF NOT EXISTS complaint_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  kind varchar(10) NOT NULL CHECK (kind IN ('PHOTO', 'AUDIO', 'VIDEO')),
  storage_key text NOT NULL,
  mime varchar(100) NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  duration_s numeric(6, 1),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_complaint_attachments_complaint
  ON complaint_attachments (complaint_id);

CREATE TABLE IF NOT EXISTS complaint_comments (
  id bigserial PRIMARY KEY,
  complaint_id uuid NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (length(btrim(body)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_complaint_comments_complaint_created
  ON complaint_comments (complaint_id, created_at);

INSERT INTO permissions (code, description) VALUES
  ('page.complaints.view', 'Open the Complaint Center.'),
  ('complaints.create', 'Report a complaint or field issue.'),
  ('complaints.view', 'View complaints in scope.'),
  ('complaints.manage', 'Change complaint status and comment on complaints.')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

INSERT INTO role_permissions (role_id, permission_id)
SELECT role.id, permission.id
  FROM roles role
  JOIN permissions permission
    ON permission.code = ANY(ARRAY[
      'page.complaints.view', 'complaints.create', 'complaints.view', 'complaints.manage'
    ])
 WHERE role.code IN ('ADMIN', 'SUPERVISOR')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT role.id, permission.id
  FROM roles role
  JOIN permissions permission ON permission.code = 'complaints.create'
 WHERE role.code = 'SURVEYOR'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
