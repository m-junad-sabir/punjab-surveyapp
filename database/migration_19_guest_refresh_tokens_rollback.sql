-- Preserve refresh history and active session state; clear them intentionally first.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.guest_refresh_tokens') IS NULL THEN
    RAISE EXCEPTION 'Migration 19 table guest_refresh_tokens was not found';
  END IF;

  IF EXISTS (SELECT 1 FROM public.guest_refresh_tokens)
     OR EXISTS (
       SELECT 1
         FROM public.guest_sessions
        WHERE revoked_at IS NULL
     ) THEN
    RAISE EXCEPTION 'Cannot roll back migration 19 while refresh-token history or active guest sessions exist';
  END IF;
END
$$;

DROP TABLE public.guest_refresh_tokens;

COMMIT;
