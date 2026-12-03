-- Restore the pre-migration-21 organization requirement.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.respondents
     WHERE organization_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot roll back while respondents are unassigned to an organization';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.sync_respondent_org_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  SELECT organization.org_code
    INTO NEW.org_code
    FROM public.organizations organization
   WHERE organization.id = NEW.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Respondent organization does not exist'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END
$$;

COMMIT;
