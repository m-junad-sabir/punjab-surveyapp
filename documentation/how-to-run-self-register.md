# Run the Self-Registration App

This is a separate, passwordless member-facing app. Its API uses the same PostgreSQL
database and survey form data as the existing project, but it does not use the staff
login gateway. The staff app and its authentication are unchanged.

## Requirements

- Node.js 20 or newer and npm.
- PostgreSQL containing the survey application schema and active survey form.
- SMTP credentials for delivering email verification codes.
- Backend and frontend dependencies installed with `npm install` in each folder.

## 1. Prepare PostgreSQL

Take a backup before changing the schema. Do not edit or rerun already-applied
migrations. A fresh database needs migrations 17–21, applied in order. Check the
migration files and database migration history first, then apply any missing migrations
using the project's database deployment process.

Migrations 17–19 create the guest identity, audit, submission, and refresh-token schema.
Before applying migration 20, review the conflict query below. Migration 20 adds
registration fields and OTP/rate-limit tables; migration 21 updates the organization
sync trigger so self-registered respondents can initially have no assigned organization.
Keep the rollback files for emergency use; do not run them during setup.

Before creating the new unique `(form_id, respondent_id)` index, check for collisions:

```sql
SELECT form_id, respondent_id, count(*) AS submission_count
FROM public.guest_submissions
GROUP BY form_id, respondent_id
HAVING count(*) > 1;
```

Resolve any returned rows with the project owner before applying migration 20. The
migration also aborts if it detects duplicates. Migrations 17–21 have been applied to
the restored local database used during this setup; a different database still needs
its own migration-history check.

The API uses the same connection settings as the backend `.env` file:

```dotenv
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your-local-password
DB_DATABASE=your-restored-database
```

If `DATABASE_URL` is set, it takes precedence over the individual `DB_*` values.
For a local restored PostgreSQL database, leave `DATABASE_URL` unset/commented so the
API uses `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, and `DB_DATABASE`. Do not
copy production credentials into a local configuration or commit `.env`.

## 2. Apply respondent encryption migration and backfill

After confirming migration 20 is applied, apply migration 22:

```powershell
psql -X -v ON_ERROR_STOP=1 -d your-restored-database -f database\migration_22_field_encryption.sql
```

Generate two independent 32-byte random keys, for example by running this command
twice from PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Store them securely in `backend/.env` as `DATA_ENCRYPTION_KEY` and
`BLIND_INDEX_KEY`. After setting the database connection and keys, run the backfill
once during a maintenance window with registration writes stopped, before deploying
code that writes encrypted values:

```powershell
cd backend
npm run backfill:respondent-encryption
```

The script fills only missing encrypted values and hashes in one transaction, can be
rerun safely, and does not remove or alter the plaintext columns. It does not print
contact values or encryption keys.

After deploying the hash-based registration writer, apply migration 23 to remove the
legacy plaintext indexes. It refuses to run until all non-null plaintext values have
their encrypted values and hashes. The plaintext columns remain in the database.

```powershell
psql -X -v ON_ERROR_STOP=1 -d your-restored-database -f database\migration_23_respondent_hash_indexes.sql
```

To roll back the index change, apply `migration_23_respondent_hash_indexes_rollback.sql`
first. Migration 22 rollback then refuses to discard encrypted-only contact values;
restore corresponding plaintext values before attempting it.

## 3. Configure backend secrets and email

Add these values to `backend/.env`. Use separate random secrets, at least 32 bytes
each; do not reuse the staff `JWT_SECRET`.

```dotenv
GUEST_JWT_SECRET=replace-with-a-random-secret-at-least-32-bytes
OTP_HMAC_SECRET=replace-with-a-different-random-secret-at-least-32-bytes
DATA_ENCRYPTION_KEY=replace-with-64-hex-characters
BLIND_INDEX_KEY=replace-with-a-different-64-hex-characters
SELF_REGISTER_PORT=3003
SELF_REGISTER_CORS_ORIGIN=http://127.0.0.1:5174
SELF_REGISTER_LOCAL_DEMO_SKIP_OTP=true

SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
SMTP_FROM=Punjab Industries <no-reply@example.com>
```

For a TLS-wrapped SMTP connection, set `SMTP_SECURE=true` and use the port required by
your mail provider. The local demo flag is optional and must only be used with
`NODE_ENV=development`: it skips email OTP, issues a guest session after registration,
and binds the API and frontend to `127.0.0.1`. The API refuses to start with this flag
outside development or with a non-local CORS origin. Unset the flag when SMTP is ready
to restore email OTP. Never enable it on a shared or public deployment. Do not use real
member details while testing email delivery.

To support repeated localhost testing, demo mode allows up to 20 registration attempts
per email per hour and 50 per email per day; the per-IP hourly limit remains 20. Normal
email-OTP mode keeps the stricter five-per-email hourly and daily limits.

## 4. Start the API

In a terminal:

```powershell
cd backend
npm install
npm run start:self-register:dev
```

With local demo mode enabled, the API listens only at `http://127.0.0.1:3003/guest/v1`.
The production-style command
builds the isolated API first:

```powershell
cd backend
npm run start:self-register
```

## 5. Start the registration and survey page

In another terminal:

```powershell
cd frontend
npm install
npm run dev:self-register
```

Open `http://127.0.0.1:5174`. The Vite development server proxies `/guest/v1` to the
local API on port 3003. For a deployed frontend, set
`VITE_SELF_REGISTER_API_BASE_URL` to the API's absolute `/guest/v1` URL and configure
`SELF_REGISTER_CORS_ORIGIN` to the deployed frontend origin.

With local demo mode enabled, registration opens the survey directly without sending
email. Otherwise, the app verifies the email with a short-lived one-time code before
showing the active survey. Answers save automatically after a short pause. A draft can
be continued in the same browser session; final submission is one-time and shows a
thank-you screen.

Enter the phone number with `+` and the country code, without spaces or punctuation.
For example, a Pakistani number such as `0300 1234567` should be entered as
`+923001234567`.

## 5. Verify the isolated app

```powershell
cd frontend
npm run typecheck:self-register
npm run build:self-register
```

The normal staff app has a separate startup/build path. These commands do not start or
modify the staff login gateway.

## Troubleshooting

- **API exits with a secret error:** Set both guest secrets to distinct values, each at
  least 32 bytes, and keep `GUEST_JWT_SECRET` different from `JWT_SECRET`.
- **OTP is not delivered:** Check SMTP host, port, credentials, sender address, and mail
  provider logs. Registration deliberately returns a generic response if delivery fails.
- **Database relation does not exist:** Confirm migrations 17–19 are applied, then review
  and apply migration 20.
- **No survey is available:** Confirm an active form, sections, questions, lookup values,
  and reference tables exist in the configured database.
- **Frontend cannot reach API:** Confirm the API is listening on port 3003 and that the
  frontend is opened at port 5174 so the development proxy is used.
