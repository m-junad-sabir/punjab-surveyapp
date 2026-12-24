# Changelog

All notable application changes are recorded here, grouped by the categories below.

## 2026-12-24 — Blank survey drafts

- New surveys are saved only after an answer is entered. Scrolling, changing sections, and adding an empty entry do not create a draft. Existing drafts still remember their section and scroll position.

## 2026-12-24 — Section A contact details

- Phone fields display the 11-digit number as `0300-1234567` and save only digits. Existing email and website fields remain optional; when entered, emails must have valid syntax and websites must include a domain extension (such as `.pk` or `.com`). The website protocol is optional.

## 2026-12-23 — Survey questionnaire layout

- The questionnaire header and section controls now span the app content edge to edge and sit flush against the surrounding navigation. The question cards keep their existing side spacing.

## 2026-12-18 — Workplan 4 Chapter 16: live MIS dashboard

### Added

- Dashboard API (`page.dashboard.view`, district-scoped): `GET /dashboard/summary?division_id` (per-district registered/confirmed/pending/in-progress/rejected counts, enumerator activity, last-6-months confirmations, operation status, survey period), `GET /dashboard/surveys` (search, status, division, PKT date range, pagination), `GET /dashboard/surveys/export` (also needs `export.excel`, max 10,000 rows), and an SSE change stream at `GET /dashboard/stream` (DB-polled every 10 s, 25 s heartbeat).
- Optional `system_settings` key `survey_period` (`{"start","end"}`) drives "Days elapsed"; it defaults to 2026-06-01 to 2027-04-30. No migration is required.

### Changed

- The dashboard now uses live data instead of `lib/demo-data.ts` (removed) and keeps the prototype layout. KPIs, the division/district tables, the map (districts coloured by confirmed % of registered units), the monthly chart, the enumerator and operation-status donuts, the register, the activity log and CSV export all come from the API. The page re-fetches on SSE changes and polls every 60 s while the stream is down.
- The survey detail modal approves or rejects submissions awaiting review (`surveys.approve` / `surveys.reject`; rejection needs a reason of at least 10 characters). The Data Validation badge shows the live pending-review count.
- The fourth KPI is now "Awaiting review". Questionnaire completeness shows "Unavailable" because no reliable source exists. The enumerator donut shows Active / Idle / Unassigned.

### Validation

- All 24 backend Jest suites (236 tests) pass. Dashboard type-check and `next build` pass. The dashboard SQL was smoke-tested against a local Postgres database for admin and supervisor scopes, filters, export and the stream signature.

## 2026-12-17 — Workplan 4 Phases 13 and 10: notifications and complaints

### Added

- Migration 22 adds `notifications`, `complaints` (`PIC_00001` codes, GPS point, status workflow), `complaint_attachments`, `complaint_comments`, and the `page.complaints.view`, `complaints.create`, `complaints.view`, `complaints.manage` permissions.
- Notifications API: `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, and an SSE stream at `GET /notifications/stream` (DB-polled; the `access_token` query parameter is accepted only on stream paths). Notifications are created on survey submit/resubmit (district supervisor), approve/reject (surveyor), repeated sync failures (admins), district assignment changes, and complaint create/update/comment.
- Complaints API: multipart `POST /complaints` (idempotent client UUID, photos/voice/video with size limits), list/detail/status/comments endpoints scoped by district, and authenticated attachment download.
- Mobile: Complaints page with district, GPS, category, message, photos, voice (2 min) and video (30 s) recording; complaints are saved to IndexedDB first and uploaded when online. Added a notification badge on the menu, a returned-surveys badge on the Surveys tab, and an unread notification banner.
- Dashboard: live notification bell (SSE) with mark-read and complaint deep links, and a Complaint Center with a live list (refreshes on complaint notifications, with 20-second polling as a fallback), status-coloured map pins, filters, media playback, comments, and status changes.

### Validation

- Backend type-check passed; all 23 Jest suites passed, plus a new guard test for stream-only query tokens. Frontend and dashboard type-checks passed; frontend build passed; 76 of 77 frontend tests passed (existing login-branding failure).
- Migration 22 has not been applied to a live database yet.

## 2026-12-16 — Workplan 4 Phase 8: district-based user hierarchy

### Added

- Added district assignment history for supervisors and surveyors, with admin and supervisor assignment-management APIs plus district team and progress endpoints.
- Login and `/auth/me` now return assigned districts. Sync validates the surveyor's assignment and stores the response district and its assigned supervisor.
- Scoped supervisor unit/review and attachment access to active district assignments; added assigned-district-first selection in the survey form.
- Added migration 20 and updated the fresh-install schema for district assignments and response district scope.

### Validation

- Backend type-check and production build passed; all 20 Jest suites passed (225 tests). Frontend type-check and production build passed; 76 of 77 frontend tests passed, with the existing login-branding assertion still failing.
- Migration 20 has not been applied to a live database; initial user assignments still need to be populated by an administrator.

## 2026-12-16 — Workplan 4 Phase 7: performance and caching

### Added

- Added HTTP compression and SHA-256 ETags for the active survey form. Authenticated form requests now use private revalidation and return `304 Not Modified` when unchanged.
- Added data-source initialization and login-query timings, login `Server-Timing` headers, and a production warning when `DATABASE_URL` appears to use a direct Neon endpoint.
- Lazy-loaded every page with skeleton fallbacks. Survey, approved, returned, supervisor-unit, and unit-detail data now use a persisted TanStack Query cache; account-specific keys are user-scoped and logout clears the cache.
- Added idle prefetching for the form (including its reference data), the first approved-surveys page, and returned surveys. Added explicit refresh controls for returned surveys and unit details.
- Restricted service-worker API caching to GET requests for the active form and reference paths, using `VITE_API_BASE_URL`; auth and mutation requests are excluded.

### Changed

- Login now includes a `districts` array. It is empty until district assignments are introduced in Phase 8.

### Validation

- Frontend and backend TypeScript checks and production builds passed. Backend Jest passed (18 suites, 213 tests); the focused ETag and controller tests passed (4 tests).
- Frontend tests passed 76 of 77. The only failure is the existing login-branding assertion that conflicts with the rendered logos.
- No live Neon or Render measurements were taken, and `DATABASE_URL` was not inspected. The first-after-startup login timing is not a verified Render cold-start measurement; pooled-endpoint use remains unverified.

## 2026-12-16 — Workplan 4 Phase 6: session and content safety

### Added

- Draft changes now save 800 ms after the last edit and on `pagehide`, while retaining the 10-second and page-hidden safeguards.
- Drafts now retain the active questionnaire section and scroll position and restore them when reopened.
- The app requests persistent browser storage after sign-in and displays whether the browser granted it in Settings.
- Cached sign-in remains immediately available at startup while the saved token is checked in the background; verification errors are shown without discarding the offline session.

### Validation

- Frontend TypeScript check and production build passed. The focused draft-saving and survey-page tests passed (7 tests). The full frontend suite passed 76 of 77 tests; its only failure is the existing login-branding assertion that conflicts with the rendered login logos.

## 2026-12-16 — Workplan 4 Phase 5: formal IDs

### Added

- Added rerunnable migration 19 to map the 36 supplied district short codes, backfill unit and response IDs, and report unmapped districts.
- Sync now assigns stable `PIU_<PSIC>_<DST>_<NNNNN>` unit codes from one Punjab-wide sequence, separate from the global `PIS_<NNNNN>` response sequence. Unmapped districts do not block response sync or consume a unit number.
- Added formal-code search to the review queue and returned both codes in sync results and survey/unit list/detail responses.
- Added formal IDs or pending-ID states to survey cards, the review queue, survey PDFs, and the questionnaire.

### Validation

- Backend Jest passed (16 suites, 209 tests); backend build and both TypeScript checks passed. Frontend build passed; 75 of 76 frontend tests passed, with the login-branding assertion still failing. Migration execution remains owner-managed.
- The Punjab-wide correction passed 95 focused backend tests and a TypeScript check. Disposable PostgreSQL verified cross-district backfill, concurrent allocation, migration reruns, and preservation of issued codes.

## 2026-12-15 — Workplan 4 Phase 2: survey lists

### Added

- Added Home counters for approved, awaiting-review, returned, and locally saved draft surveys. Home now shows approved surveys instead of recent local responses; drafts remain on My Surveys.
- Added paginated industrial-unit results with status filters and a total pending count. Surveyors are temporarily limited to units they created; reviewer/view-all/admin permissions retain broad access until Phase 8 adds district assignments.
- Added the rerunnable migration and fresh-schema partial index for newest-first approved-survey queries.

### Changed

- The approved-survey endpoint now returns the workplan's item fields, pagination metadata, status counts, and latest approval remarks. `response_code` is null pending Phase 5 formal IDs.
- The supervisor queue now requests pages and filters on the server.

### Validation

- Backend Jest passed (13 suites, 194 tests) and both TypeScript checks passed. Frontend production build passed; frontend tests passed 75 of 76, with the pre-existing login-branding assertion still failing. Owner-managed migration remains outstanding.

## 2026-12-15 — Workplan 4 Phase 1 and Approved Surveys on Home

### Added

- Added a Switch camera control when multiple cameras are detected during photo capture.
- Added `GET /surveys/mine?status=CONFIRMED&page=N` for the signed-in surveyor's approved surveys. Results are ordered by most recent approval, return 10 per page, include total/page metadata, and are isolated to the authenticated user.
- Added a Home-page “My Approved Surveys” list with unit name, unit code, district, approval date, an empty state, and Previous/Next pagination controls.
- Added session caching of pages already fetched; cached pages remain available offline until logout, when the cache is cleared.
- Added backend tests for page size, ordering, owner scoping, page-number fallback, and approval status updates.

### Changed

- The PWA manifest now allows portrait and landscape orientations.

### Fixed

- Camera capture now prefers the environment-facing camera without requiring it, and retries with default video constraints when the preferred camera is unavailable.
- Unit approval and rejection now update the associated survey responses awaiting review, including when the client does not supply a response ID. This allows newly approved responses to appear in the approved-surveys list. Existing approvals are also recognized from the unit approval log.

### Planning

- Recorded the decision to keep Render on the Free plan, use the current 36 district mappings as supplied for now, and preserve the Dashboard prototype’s existing colors, UI design, theme, and KPIs while adding features.

### Validation

- Backend TypeScript check passed; backend Jest passed (13 suites, 188 tests).
- Frontend TypeScript check and production build passed. Focused camera and photo tests passed. Frontend tests passed 73 of 74; the existing login-branding test still fails because the rendered page includes the logos.

## 2026-11-18 — Workplan 1 Phases 6, 12, and 13

### Added

- Added 10-second and page-hidden local draft autosave, visible save status/errors, and a leave guard for unsaved survey changes. Sign-out and session expiry save before leaving; failed saves keep the survey open.
- Added a year-only picker for establishment year (1800 through the current year), with keyboard, wheel, and touch navigation plus Done, Cancel, and Clear actions.
- Added field-specific validation alerts and section/submit blocking, with matching backend DTO and `/sync` preflight validation against questionnaire constraints.
- Added display-only thousands separators to applicable numeric inputs; saved drafts and API/database values remain unformatted.

### Changed

- `/sync` now validates dropdown and checkbox option ownership against the question's lookup list, while still allowing inactive historical options to sync.
- Integer-only fields reject decimal input; the API retains the database-supported establishment-year range through 2100.

### Validation

- Backend Jest suite (12 suites, 182 tests), backend/frontend TypeScript checks, and frontend production build passed. Local API checks covered validation errors, option ownership, year bounds, authorization, and valid choices.
- Frontend tests passed 70 of 71; the remaining branding assertion predates this work. Physical Android back-button/background-save behavior and haptic feedback remain device-dependent. Workplan 1 Phase 13 remains in progress pending the full regression/release checks.

## 2026-11-16 — Workplan 2 Phase 10

### Added

- Added the Section K barriers Yes/No gate and nullable `has_barriers` persistence. No clears/hides ratings and sync stores null rating rows; Yes reveals the ratings.
- Added the rating-frequency definition to the barriers question and conditional Purpose of Collaboration visibility for the “Not interested in any collaboration” choice.
- Added rerunnable migration 16, fresh-install metadata, cache-revision 21 readiness checks, and regression coverage for Section K branches and PDF output.

### Changed

- Section K future-plan Yes/No is now required; No remains visible in PDFs while dependent answers are omitted.

Migration 16 and live/offline verification remain owner-managed; no SQL or deployment was performed.

## 2026-11-16 — PDF blank-value label

### Changed

- The generic PDF formatter now displays `Not Applicable` for `null`, `undefined`, and empty-string answers. Other formatting and stored answers are unchanged.

## 2026-11-15 — Workplan 2 Phase 9

### Added

- Added independent Yes/No gates for Section I compliance/certifications and Section J strategic-plan/operational-planning questions, with nullable persistence columns and rerunnable migration 15.
- Section I No answers persist `N/A` for dependent matrix rows; operational-planning No persists `No Plan`. Hidden answers are cleared from drafts and omitted from PDFs.
- Added regression coverage for gate combinations, stale-answer cleanup, sentinel values, reinvestment Other text, and active form-cache compatibility.

### Changed

- Section J now asks whether a Strategic Business Plan exists before showing its details. Primary Area of Reinvestment shows one required Other text field only when Other is selected.
- Section I's Other matrix row shows one description field for Held/In Progress, requires and stores its text, and clears it for N/A.
- Bumped the offline form-cache revision to 20; clients require the updated form and lookup options.
- Migration 15 is explicitly allowlisted for setup. It adds nullable columns and updates question metadata without backfilling or rewriting historical answers.

Migration 15 and live/offline verification remain owner-managed; no SQL or deployment was performed.

## 2026-11-02 — Workplan 2 Phases 11 and 12

### Added

- Added migration 14 for the owner-approved 250 m accuracy limit on both required Section L photos, preserving historical rows with `NOT VALID` checks and owner verification queries.
- Added boundary tests for photo capture/upload metadata and tests for section coverage, conditional visibility, draft reload, and scroll-container targeting.

### Changed

- Section L accepts accuracy through 250 m, retaining confirmation above 50 m and all existing camera, JPEG, size, and ownership restrictions.
- Section Done requires an answer to every visible question and valid required fields, as selected by the owner. Empty sections show Pending; partial/invalid sections remain Partial; current status remains distinct. Optional submission requirements are unchanged.
- Renamed the existing progress bar to Required field completion to distinguish it from all-question section status.

### Fixed

- Section navigation resets the actual page scroll container after rendering. Section-strip scrolling only moves horizontally, and selected sections survive browser Back/Forward through URL state.
- Added an explicit type to the existing solid-waste field update so frontend type-checking passes without changing its behavior.

Phases 9 and 10 are temporarily deferred for client delivery. Migration 14 and live-device/offline verification remain owner-managed; no SQL or deployment was performed.

Validation passed: 167 backend tests, 46 frontend tests, frontend TypeScript checks, both production builds, and mocked desktop/mobile-sized browser checks for navigation, status, both 250 m photos, draft reload, optional submission, and PDF metadata.

## 2026-11-01 — Workplan 2 Phase 8

### Added

- Added source-dependent monthly energy units using the owner-approved mapping, explicit Yes/No gates for water waste, solid waste, and green practices, and automatic `No` matrix values when applicable.
- Added rerunnable migration 13 with nullable gate columns, energy-source unit mappings, form metadata, and owner verification queries. Existing energy, matrix, and waste answers are retained.
- Added focused Section H tests for unit compatibility, gate behavior, Other disposal descriptions, share defaults, capacity totals, and gated PDF output.

### Changed

- Bumped the offline form-cache revision to 19. The updated API and migration must be available before a new questionnaire is cached.
- Captive capacity is now calculated from generation rows; export capacity remains entered by the user. Omitted source shares persist as zero, and the PDF shows source shares and their total.

### Fixed

- The solid-waste generation question is asked once; disposal Other text appears only with its selected method. Hidden detail answers are removed from the local form and omitted from PDFs.

Migration 13 and live/offline verification remain owner-managed; no SQL or deployment was performed.

## 2026-11-01 — Workplan 2 Phase 7

### Added

- Added industry-specific critical-machine and specification dropdowns from the supplied L2 list, each with Other text, plus L3 weights/measures and L5 boiler/vessel forms and approved unit conversions.
- Added a required innovation gate, `No Plan` matrix values, zero-defaulted automation and machinery-age percentage shares, and rerunnable migration 12 with owner verification queries.
- Added regression coverage for catalogs, conditional behavior, validation, legacy drafts, sync, raw values, and generated PDFs.

### Changed

- Section E major-input units now use the approved product-unit dropdown. Existing measurement-unit IDs are preserved and unknown IDs require correction.
- Bumped the offline form-cache revision to 18. The updated API and database metadata must be available before a new form is cached.
- Historical machinery counts remain counts; old drafts require percentage re-entry and retain their original counts separately. L3/L5 raw values and units are stored alongside conversions; Other units are flagged for review.

### Fixed

- Low-utilization reasons are hidden and cleared at 75% or above. Empty machinery/equipment groups render as `Not Applicable` in the PDF.
- Equipment decimal input is retained as entered instead of being rounded through JavaScript numbers.

Migration 12 and live/offline deployment checks remain owner-managed; no SQL or deployment was performed.

## 2026-11-01 — Workplan 2 Phase 6

### Added

- Added zero defaults and PDF totals for the four Section E/F share distributions, with two-decimal validation and a 100% maximum.
- Added rerunnable migration 11 for the two `Not Formally Tracked` choices and required F matrix defaults, with owner verification queries and setup allowlisting. No migration was executed.
- Added regression coverage for legacy drafts, conditional Other reasons, share totals, matrix choices/ratings, sync, and generated PDFs.

### Changed

- Bumped the offline form-cache revision to 17 and included historical share, reason, and matrix option labels. Invalid or unknown saved data is retained for explicit correction.
- Other share descriptions are optional; Other disruption/demand-gap reasons require text when selected on a visible Yes branch. Unanswered competitor and digital matrix rows default to `Don't Know / NA` and `NA`, respectively.

### Fixed

- Matrix answers now retain supported legacy entry shapes and row text, validate choice/rating values, and display labels rather than internal IDs in PDFs. Other matrix questions do not receive new defaults.

## 2026-11-01 — Workplan 2 Phase 5

### Added

- Added zero-default and subtotal handling for employment and skill counts, including generated PDFs and older queued responses that omit Section D.
- Added workforce validation and regression coverage for all genders, inactive or unknown skill levels, legacy duplicate rows, integer limits, draft storage, sync, and PDFs.

### Changed

- Bumped the frontend form-cache revision to 16. The offline form now includes historical skill-level labels so previously recorded inactive choices remain visible.
- Blank workforce counts are materialized as zero without changing unrelated nullable answers. Invalid counts and unknown skill levels are retained in drafts and reported for correction.

### Fixed

- Section D PDF subtotals now match workforce component sums. Checked-in schema and existing migration 03 use the established `Other` gender value; live database verification remains owner-managed.

## 2026-11-01 — Workplan 2 Phase 4

### Added

- Added the owner-approved 15 product units and 337 main/secondary product choices, filtered by Type of Unit and product kind, with Other (specify).
- Added rerunnable migration 10, product-specific reference metadata, preservation-oriented constraints, and focused catalog, sync, draft, and PDF tests. The owner must review and apply the migration; it has not been run by this implementation.

### Changed

- Existing free-text product names and previously selected legacy unit IDs remain usable. Product quantities and reporting periods remain separate.
- Bumped the frontend form-cache revision to 15 and added migration 10 to the explicit setup allowlist.

### Fixed

- Secondary product rows no longer retain or display main-only transformation-stage, revenue-share, or HS-code fields. Product choices are validated against the selected industry and kind.
- Main-product PDFs resolve the selected HS-code reference label when available. Completion of the HS list and mobile long-description improvements remain deferred.

## 2026-11-01

### Added

- Added Select All/Deselect All for operational months, the `Less than 8 Hours` shift option, and optional working months per year validated as whole numbers from 1 to 12.
- Added rerunnable migration 09 for Section B's working-month column, constraints, shift option, and question heading. The owner must review and apply it; it has not been run by this implementation.
- Added focused frontend and backend coverage for Section B selection, range validation, branch cleanup, sync, and generated PDFs.

### Changed

- Current Operation Status appears first; closed or unselected statuses keep dependent operating values null, while the operating branch retains optional numeric daily hours.
- Working days accept whole numbers from 1 to 7. The existing six-day default for blank operating responses is now explained on the form and identified as a default in the PDF.
- Bumped the frontend form-cache revision to 14 and added migration 09 to the explicit setup allowlist.

### Fixed

- Draft loading no longer restores hidden operating answers after conditional cleanup, and malformed Section B schedule/month payloads are rejected instead of silently discarded.

## 2026-10-30

### Changed

- Completed Workplan 2 Phase 1 for the conditional branches already present in the form by centralizing visibility rules and sharing them between survey UI and PDF generation.
- Permanently closed operation status now hides operational months and hours; dependent parent-company, disruption, demand-gap, and future-plan answers are cleared when their controlling answer makes them hidden.
- Survey payload construction excludes answers for hidden questions.
- Sync processing removes hidden conditional answers before saving normalized records.
- Loaded drafts are normalized against the active form's visibility rules before they are edited or exported.
- Permanently closed operation records persist null operational-hours and working-days values while non-closed records retain the existing six-day default.
- Recorded Workplan 2 Phase 0 repository baseline, form-cache revision, setup migration allowlist, data-flow overview, PDF empty-state behavior, available tests/lists, and outstanding environment/client confirmations.

### Fixed

- Hidden conditional questions are omitted from generated PDFs instead of being rendered with generic empty-answer text.

### Added

- Added optional repeating interviewee biodata after establishment name, stored against each survey response.
- Added Total Capital Investment amount/currency fields and a dedicated currency lookup, plus the Section A area-unit choices from the supplied reference.
- Added associated-establishment PSIC class selection and API-side validation for Section A phone, email, investment, interviewee, currency, and PSIC values.
- Added migration 08 for Section A persistence, lookup values, question numbering, and schema changes. The migration is allowlisted but has not been run against any database.

### Changed

- Section A now labels interviewee biodata as i(a), parent details as xii(a), associated establishments as xiii, area as xiv, and capital investment as xv.
- Linked existing units update only capital investment when both values are supplied; blank optional answers preserve existing investment, and other unit fields remain unchanged.
- Bumped the frontend form-cache revision to 13 so clients refresh the changed Section A definition.
