-- Persist hashed refresh-token history so reuse of any rotated token is detectable.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.guest_sessions') IS NULL THEN
    RAISE EXCEPTION 'Apply guest-access migrations 17 and 18 before migration 19';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS guest_refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL
    REFERENCES guest_sessions(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE
    CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CONSTRAINT guest_refresh_tokens_expiry_check
    CHECK (expires_at > created_at),
  CONSTRAINT guest_refresh_tokens_consumed_check
    CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);

CREATE INDEX IF NOT EXISTS idx_guest_refresh_tokens_session_id
  ON guest_refresh_tokens (session_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_guest_refresh_tokens_active_session
  ON guest_refresh_tokens (session_id)
  WHERE consumed_at IS NULL;

INSERT INTO guest_refresh_tokens (session_id, token_hash, created_at, expires_at)
SELECT id, refresh_token_hash, created_at, refresh_expires_at
  FROM guest_sessions
ON CONFLICT (token_hash) DO NOTHING;

COMMIT;
