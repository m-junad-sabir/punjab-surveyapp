-- Allow self-registered respondents to remain unassigned to an organization.
-- Existing organization-linked respondents continue to have org_code synchronized.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.respondents') IS NULL
     OR NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.respondents'::regclass
          AND attname = 'organization_id'
          AND NOT attisdropped
     )
     OR NOT EXISTS (
       SELECT 1
         FROM pg_attribute
        WHERE attrelid = 'public.respondents'::regclass
          AND attname = 'org_code'
          AND NOT attisdropped
     ) THEN
    RAISE EXCEPTION 'Apply guest and self-registration migrations before migration 21';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.sync_respondent_org_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.organization_id IS NULL THEN
    NEW.org_code := NULL;
    RETURN NEW;
  END IF;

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
