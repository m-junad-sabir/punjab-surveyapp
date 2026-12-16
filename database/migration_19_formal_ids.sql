BEGIN;

ALTER TABLE districts
  ADD COLUMN IF NOT EXISTS short_code char(3);

CREATE TEMP TABLE phase5_district_codes (
  short_code text NOT NULL,
  name text NOT NULL
) ON COMMIT DROP;

INSERT INTO phase5_district_codes (short_code, name) VALUES
  ('ATG', 'Attock'),
  ('WGB', 'Bahawalnagar'),
  ('BHV', 'Bahawalpur'),
  ('BKR', 'Bhakkar'),
  ('CKW', 'Chakwal'),
  ('CNT', 'Chiniot'),
  ('DEA', 'Dera Ghazi Khan'),
  ('LYP', 'Faisalabad'),
  ('GRW', 'Gujranwala'),
  ('GRT', 'Gujrat'),
  ('HFD', 'Hafizabad'),
  ('JNG', 'Jhang'),
  ('JMR', 'Jhelum'),
  ('KUS', 'Kasur'),
  ('KWL', 'Khanewal'),
  ('KHB', 'Khushab'),
  ('LHE', 'Lahore'),
  ('LYH', 'Layyah'),
  ('LON', 'Lodhran'),
  ('MBD', 'Mandi Bahauddin'),
  ('MWD', 'Mianwali'),
  ('MUX', 'Multan'),
  ('MZJ', 'Muzaffargarh'),
  ('NNS', 'Nankana Sahib'),
  ('NRW', 'Narowal'),
  ('OKR', 'Okara'),
  ('PKN', 'Pakpattan'),
  ('RYK', 'Rahim Yar Khan'),
  ('RJP', 'Rajanpur'),
  ('RWP', 'Rawalpindi'),
  ('SWN', 'Sahiwal'),
  ('SGI', 'Sargodha'),
  ('SKP', 'Sheikhupura'),
  ('SKT', 'Sialkot'),
  ('TTS', 'Toba Tek Singh'),
  ('VHR', 'Vehari');

DO $$
DECLARE
  invalid_codes text;
  unmatched_districts text;
  conflicting_codes text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM phase5_district_codes
     WHERE short_code !~ '^[A-Z]{3}$'
  ) OR EXISTS (
    SELECT short_code FROM phase5_district_codes
     GROUP BY short_code HAVING COUNT(*) > 1
  ) OR EXISTS (
    SELECT lower(btrim(name)) FROM phase5_district_codes
     GROUP BY lower(btrim(name)) HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'District mapping contains invalid or duplicate short codes/names.';
  END IF;

  SELECT string_agg(format('%s (%s matches)', map.name, COALESCE(matches.match_count, 0)), ', ')
    INTO unmatched_districts
    FROM phase5_district_codes map
    LEFT JOIN (
      SELECT lower(btrim(name)) AS normalized_name, COUNT(*) AS match_count
        FROM districts
       GROUP BY lower(btrim(name))
    ) matches ON matches.normalized_name = lower(btrim(map.name))
   WHERE COALESCE(matches.match_count, 0) <> 1;
  IF unmatched_districts IS NOT NULL THEN
    RAISE EXCEPTION 'District mapping must match exactly one database district: %', unmatched_districts;
  END IF;

  SELECT string_agg(format('%s: database=%s, mapping=%s', map.name, district.short_code, map.short_code), ', ')
    INTO conflicting_codes
    FROM phase5_district_codes map
    JOIN districts district ON lower(btrim(district.name)) = lower(btrim(map.name))
   WHERE district.short_code IS NOT NULL
     AND btrim(district.short_code::text) <> map.short_code;
  IF conflicting_codes IS NOT NULL THEN
    RAISE EXCEPTION 'Existing district short codes conflict with the approved mapping: %', conflicting_codes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_districts_short_code_unique
  ON districts (short_code);

ALTER TABLE districts
  DROP CONSTRAINT IF EXISTS districts_short_code_format_check;
ALTER TABLE districts
  ADD CONSTRAINT districts_short_code_format_check
  CHECK (short_code IS NULL OR btrim(short_code::text) ~ '^[A-Z]{3}$');

UPDATE districts district
   SET short_code = map.short_code
  FROM phase5_district_codes map
 WHERE lower(btrim(district.name)) = lower(btrim(map.name))
   AND district.short_code IS NULL;

-- Hold the unit-table lock through the backfill and sequence restart so sync
-- cannot allocate another number in between.
ALTER TABLE industrial_units
  DROP CONSTRAINT IF EXISTS industrial_units_unit_code_format_check,
  ADD CONSTRAINT industrial_units_unit_code_format_check
  CHECK (unit_code IS NULL OR unit_code ~ '^PIU_[0-9A-Z]{1,6}_[A-Z]{3}_[0-9]{5,}$');

CREATE SEQUENCE IF NOT EXISTS industrial_unit_code_seq AS integer;

DO $$
DECLARE
  previous_no bigint;
  units_assigned bigint;
BEGIN
  IF EXISTS (
    SELECT 1
      FROM industrial_units unit
      JOIN districts district ON district.id = unit.district_id
      LEFT JOIN psic_classes psic ON psic.id = unit.psic_class_id
     WHERE unit.unit_code IS NULL
       AND district.short_code IS NOT NULL
       AND length(COALESCE(
         NULLIF(regexp_replace(COALESCE(psic.code, ''), '[^0-9]', '', 'g'), ''),
         NULLIF(regexp_replace(COALESCE(unit.psic_class_text, ''), '[^0-9]', '', 'g'), ''),
         '0000'
       )) NOT BETWEEN 1 AND 6
  ) THEN
    RAISE EXCEPTION 'A mapped industrial unit has a PSIC code that cannot fit the formal ID format.';
  END IF;

  SELECT GREATEST(
           last_value - CASE WHEN is_called THEN 0 ELSE 1 END,
           COALESCE((SELECT MAX(substring(unit_code FROM '([0-9]+)$')::bigint)
                       FROM industrial_units WHERE unit_code IS NOT NULL), 0)
         )
    INTO previous_no
    FROM industrial_unit_code_seq;

  WITH numbered AS (
    SELECT unit.id, btrim(district.short_code::text) AS district_code,
           COALESCE(
             NULLIF(regexp_replace(COALESCE(psic.code, ''), '[^0-9]', '', 'g'), ''),
             NULLIF(regexp_replace(COALESCE(unit.psic_class_text, ''), '[^0-9]', '', 'g'), ''),
             '0000'
           ) AS psic_digits,
           (previous_no + row_number() OVER (ORDER BY unit.created_at, unit.id))::text AS next_no
      FROM industrial_units unit
      JOIN districts district ON district.id = unit.district_id
      LEFT JOIN psic_classes psic ON psic.id = unit.psic_class_id
     WHERE unit.unit_code IS NULL
       AND district.short_code IS NOT NULL
  )
  UPDATE industrial_units unit
     SET unit_code = 'PIU_' || numbered.psic_digits || '_' || numbered.district_code || '_' ||
                     lpad(numbered.next_no, GREATEST(5, length(numbered.next_no)), '0')
    FROM numbered
   WHERE unit.id = numbered.id;

  GET DIAGNOSTICS units_assigned = ROW_COUNT;
  EXECUTE format('ALTER SEQUENCE industrial_unit_code_seq RESTART WITH %s', previous_no + units_assigned + 1);
END $$;

DO $$
DECLARE
  skipped_districts text;
BEGIN
  SELECT string_agg(format('%s (%s units)', district_name, unit_count), ', ')
    INTO skipped_districts
    FROM (
      SELECT COALESCE(district.name, unit.district_name, 'Unknown district') AS district_name,
             COUNT(*) AS unit_count
        FROM industrial_units unit
        LEFT JOIN districts district ON district.id = unit.district_id
       WHERE unit.unit_code IS NULL
       GROUP BY COALESCE(district.name, unit.district_name, 'Unknown district')
    ) skipped;
  RAISE NOTICE 'Formal unit ID backfill skipped unmapped districts: %',
    COALESCE(skipped_districts, 'none');
END $$;

ALTER TABLE survey_responses
  ADD COLUMN IF NOT EXISTS response_code varchar(12);

CREATE SEQUENCE IF NOT EXISTS survey_response_code_seq;

WITH max_code AS (
  SELECT COALESCE(MAX(substring(response_code FROM 5)::bigint), 0) AS last_no
    FROM survey_responses
   WHERE response_code ~ '^PIS_[0-9]{5,}$'
), numbered AS (
  SELECT response.id,
         max_code.last_no +
           row_number() OVER (ORDER BY COALESCE(response.submitted_at, response.started_at), response.id) AS next_no
    FROM survey_responses response
    CROSS JOIN max_code
   WHERE response.response_code IS NULL
)
UPDATE survey_responses response
   SET response_code = 'PIS_' || lpad(numbered.next_no::text, 5, '0')
  FROM numbered
 WHERE response.id = numbered.id;

SELECT setval(
  'survey_response_code_seq',
  COALESCE(MAX(substring(response_code FROM 5)::bigint), 1),
  COUNT(*) > 0
)
  FROM survey_responses
 WHERE response_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_survey_responses_response_code_unique
  ON survey_responses (response_code);

ALTER TABLE survey_responses
  DROP CONSTRAINT IF EXISTS survey_responses_response_code_format_check;
ALTER TABLE survey_responses
  ADD CONSTRAINT survey_responses_response_code_format_check
  CHECK (response_code IS NULL OR response_code ~ '^PIS_[0-9]{5,}$');

COMMIT;
