# Self-Registration App Work Plan

## Goal

Provide a simple, separate member-facing registration page that verifies an email
address with OTP, then lets the member complete and submit the active survey once.
The separate API and UI use the existing PostgreSQL database and survey data. Staff
authentication remains separate and unchanged.

## Implementation steps

1. **Database compatibility**
   - Add forward-only migrations 17–21 for guest identities, OTP registration, rate
     limits, one submission per respondent and survey, anonymous audit support, and
     unassigned self-registered respondents.
   - Include rollback migrations and preserve already-applied migrations.
   - Check duplicate `(form_id, respondent_id)` submissions before applying the unique
     index. Keep invitations and form assignments in place; cleanup is out of scope.

2. **OTP and standalone API**
   - Use cryptographically generated six-digit codes and store only HMAC-SHA-256 hashes.
   - Enforce OTP expiry, one-time use, attempt limits, and registration abuse limits.
   - Send OTP email and return a generic registration response.
   - Keep guest access and refresh tokens independent of staff authentication.

3. **Survey API**
   - Return the active form and the respondent's own submission state.
   - Create a draft, save answers, and submit once.
   - Verify respondent ownership on reads and writes, and audit sensitive actions.

4. **Separate browser app**
   - Add a dedicated registration and OTP flow.
   - Reuse the existing question renderer for the active survey without changing staff
     screens.
   - Save drafts automatically, validate required questions, and show a thank-you page
     after a successful one-time submission.

5. **Run and deployment documentation**
   - Document database prerequisites, secrets, SMTP configuration, local commands,
     frontend proxying, and troubleshooting in a dedicated run guide.
   - Keep this work plan separate from the main project setup documentation.

6. **Validation and release**
   - Type-check and build the isolated frontend and backend.
   - Run OTP unit tests and focused API tests.
   - Apply migrations only after reviewing the schema and duplicate-submission check.
   - Test registration, OTP expiry/reuse, draft saving, ownership restrictions, and
     duplicate submissions in a non-production database before deployment.

## Current status

- Separate backend entry point and self-registration API: implemented.
- Migrations 17–21: applied to the restored local database; migration 20's
  duplicate-submission check returned zero conflicts.
- Organization-sync trigger: updated by migration 21 and tested with a rolled-back
  insert; no test respondent or audit rows remain.
- Local demo OTP bypass: explicit development-only setting; the API binds to loopback
  and normal OTP behavior remains the default.
- Dedicated registration and survey UI: implemented.
- Run guide and work plan: written.
- Email delivery still requires working SMTP configuration when local demo mode is off.

## Out of scope

- Removing/deleting v1 invitation or form-assignment database objects.
- Changing staff login, JWT validation, permissions, or staff survey screens.
- Applying migrations to a production database.
- Building admin verification, CSV import/export, or respondent management screens.
