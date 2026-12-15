# Proposal: Drop plaintext respondent contact columns

**Status: proposal only. Do not apply.** This is not a numbered migration and does not
authorize dropping `respondents.email_normalized` or `respondents.phone_e164`.

## Proposed scope

A future, separately approved migration may drop only these two plaintext columns:

- `public.respondents.email_normalized`
- `public.respondents.phone_e164`

Keep `email_encrypted`, `email_hash`, `phone_encrypted`, and `phone_hash`. This proposal
does not drop the separate `email` column, change API payloads, or change encryption
keys.

## Preconditions for a future migration

1. Apply migration 22 and complete the respondent encryption backfill.
2. Deploy and verify the hash-based registration writer.
3. Apply migration 23 so uniqueness and indexes no longer depend on plaintext columns.
4. Search the full repository and deployed consumers for reads, writes, constraints,
   reports, exports, or operational scripts using either plaintext column. Update and
   deploy every remaining consumer.
5. Back up the database and verify the encrypted values can be decrypted with the
   retained `DATA_ENCRYPTION_KEY`; verify the blind indexes with the retained
   `BLIND_INDEX_KEY`. Do not log contact values during these checks.
6. Run the completeness check below and require both missing-value counts to be zero.
   Schedule the future DDL for a maintenance window.

```sql
SELECT
  count(*) FILTER (
    WHERE email_normalized IS NOT NULL
      AND (email_encrypted IS NULL OR email_hash IS NULL)
  ) AS email_rows_missing_encryption_or_hash,
  count(*) FILTER (
    WHERE phone_e164 IS NOT NULL
      AND (phone_encrypted IS NULL OR phone_hash IS NULL)
  ) AS phone_rows_missing_encryption_or_hash
FROM public.respondents;
```

## Draft operation (not approved for execution)

The future migration should run transactionally, take an exclusive lock on
`public.respondents`, recheck the preconditions while holding the lock, and only then
drop the two plaintext columns. PostgreSQL will remove constraints and indexes that
depend on those columns. Migration 23 should already have removed the legacy contact
indexes.

```sql
BEGIN;

LOCK TABLE public.respondents IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.respondents
     WHERE (email_normalized IS NOT NULL
            AND (email_encrypted IS NULL OR email_hash IS NULL))
        OR (phone_e164 IS NOT NULL
            AND (phone_encrypted IS NULL OR phone_hash IS NULL))
  ) THEN
    RAISE EXCEPTION
      'Respondent encryption backfill is incomplete; plaintext columns were not dropped';
  END IF;
END
$$;

ALTER TABLE public.respondents
  DROP COLUMN email_normalized,
  DROP COLUMN phone_e164;

COMMIT;
```

## Rollback considerations

A schema-only rollback cannot restore the plaintext values. A future rollback must
re-add the columns, decrypt the corresponding encrypted values using the retained
encryption key, verify the restored data, and recreate any required legacy constraints
and indexes. That rollback needs its own tested, separately approved procedure; do not
discard encryption keys or encrypted backups while rollback or retention needs remain.
