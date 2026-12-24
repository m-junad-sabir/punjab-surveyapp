# Workplan 4 — Survey Lifecycle, District-Based Teams, Performance, Complaints, and Monorepo

**Date:** 2026-12-15 · **Deadline:** same day · **Status:** In progress
**Workplan 3** ([workplan-to-solve-issues-3.md](./workplan-to-solve-issues-3.md), fake timestamp/GPS) is **on hold**. Phase 12 of this plan (offline GPS) takes only the parts it needs and does not restart Workplan 3.

**Inputs:** [districts.csv](./Lists/districts.csv), [Master Inspection Query Result.csv](./database-inspection/Master%20Inspection%20Query%20Result.csv), [Indexes & Composite Indexes Result.csv](./database-inspection/Indexes%20%26%20Composite%20Indexes%20Result.csv), [Unique & Check Constraints Result.csv](./database-inspection/Unique%20%26%20Check%20Constraints%20Result.csv)

---

## 0. Summary for the deadline

The work is split into **three delivery waves** so the most important work ships today. Waves 2 and 3 build on the Dashboard prototype already in this repository (see §16).

| Wave | Goal | Phases | Est. effort |
|---|---|---|---|
| **Wave 1 — today (mobile app + API)** | Fix the survey lifecycle and the slowest user-facing problems | 1, 2, 3, 4, 5, 6, 7, 9 | ~8–9 h |
| **Wave 2 — next 1–2 days** | District teams, Dashboard RBAC, notifications | 8, 11, 13, 14 | ~2 days |
| **Wave 3 — after Wave 2** | Complaints with media, real-time push, offline GPS hardening | 10, 12, 15 | ~2 days |

**Time-saving decisions used throughout:**
1. Reuse existing tables where they fit: `unit_approval_log.remarks`, `users.supervisor_id`, `districts.geom`, `permissions` / `role_permissions`, `industrial_units.unit_code`, and the S3 storage driver.
2. Keep UUID primary keys. Formal IDs are **display codes** in new or existing columns, so no foreign keys across the 30+ child tables change.
3. Use **Server-Sent Events (SSE)** before WebSockets. SSE needs no new infrastructure and covers server-to-client notifications.
4. Do **not** add Redis now (see §12).
5. Keep `frontend/`, `backend/`, and the existing [dashboard/](../dashboard/) in place today. Integrate Dashboard functionality without redesigning the prototype (see §16).

---

## Conventions

- **DB changes:** every change is a standalone `.sql` file in `database/`, named `migration_NN_<topic>.sql`. The owner runs them manually: Neon branch first, then Neon main, then localhost. Scripts are safe to re-run (`IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS`, `ON CONFLICT DO NOTHING`) and wrapped in `BEGIN/COMMIT`.
- Each phase ends with a verification checklist. Do not start the next phase until it passes.
- Make each phase independently reviewable. Update `Changelog.md` with the phase’s Added, Changed, Deprecated, Removed, Fixed, and/or Security entries when applicable.


---

## 1. Current-state findings (code evidence)

| # | Requirement | Available now? | Evidence | Gap |
|---|---|---|---|---|
| R1 | List of the user's approved surveys on Home, most recently approved first, 10 per page | **No** | Home reads only local IndexedDB ([DashboardPage.tsx](../frontend/src/pages/DashboardPage.tsx)). `GET /industrial-units` returns **all** units to every user, unfiltered and unpaginated ([industrial-unit.service.ts](../backend/src/bll/services/industrial-unit.service.ts) `findAll`). | No owner-scoped, paginated approved-surveys endpoint. |
| R2 | Remove RBAC/User Management from the mobile app | Exists in the mobile app | `/admin` route and Admin tab ([App.tsx](../frontend/src/App.tsx), [Layout.tsx](../frontend/src/components/Layout.tsx)) | Move it to the Dashboard. |
| R3 | Hamburger menu (settings + all pages) | **No** | Navigation is a bottom bar only; the avatar only signs out. | New drawer component |
| R4 | Saved drafts show on Home **and** Surveys | Bug confirmed | Home "recent" list includes `draft` rows ([DashboardPage.tsx](../frontend/src/pages/DashboardPage.tsx) lines 25–27, 180) | Show drafts only on Surveys. |
| R5 | Rejected survey goes back to its surveyor with a required reason | **No** | `remarks` is optional (`dto.remarks ?? null`). The surveyor is never told. Sync returns `already_synced` for any existing `response_id` ([sync.service.ts](../backend/src/bll/services/sync.service.ts) ~line 254), so **an edited rejected survey cannot be re-uploaded**. | Reason must be required, plus a returned-survey download, an edit-and-resubmit path, and a revision counter |
| R6 | Camera on iPad and PC | Bug confirmed | `facingMode: { exact: 'environment' }` ([SurveyPage.tsx](../frontend/src/pages/SurveyPage.tsx) ~line 199) throws `OverconstrainedError` on PCs and front-camera-only devices. The PWA manifest also locks `orientation: 'portrait'`. | Use `ideal` with a fallback, and allow landscape. |
| R7 | `unit_id` = `PIU_<PSIC>_<DST>_<00001>` | **No** | `industrial_units.unit_code` exists (nullable) but is never filled. `districts.code` exists. | Generator + district code mapping |
| R8 | `response_id` = `PIS_<00001>` | **No** | `survey_responses.id` is a client UUID (offline-generated, used as a foreign key everywhere). | New `response_code` display column |
| R9 | Supervisors per district; surveyors under them | Implemented; migration pending | `user_district_assignments`, `scopeByDistricts`, assignment/team/progress APIs, sync-time district/supervisor routing, and the mobile assigned-district selector are implemented. | Apply `database/migration_20_district_assignments.sql` and populate initial assignments. |
| R10 | Session/content survives app close or dead battery | Mostly yes | Drafts save to IndexedDB every 10 s and when the page is hidden; the token is in `localStorage`. | Up to 10 s can be lost. Storage is not marked persistent. Redis does not apply (§12). |
| R11 | Login slow; every page refetches | Confirmed | Render Free can cold-start after inactivity, and Neon can suspend independently. All pages are imported eagerly (no code splitting). Every page calls the API in `useEffect` on mount. The service worker API cache regex matches only `localhost:3002`, so it **never matches in production** ([vite.config.ts](../frontend/vite.config.ts)). | Stay on Render Free; measure cold and warm login separately, split code, add a session query cache, and use Suspense skeletons. |
| R12 | Complaint / flag page with media | **No** | — | New tables, API, page, and offline queue |
| R13 | WebSocket feasibility | — | — | See §13 |
| R14 | Dashboard notification bell | Exists (UI only) | — | `notifications` table + SSE |
| R15 | Dashboard RBAC (page/component/CRUD) | Partial | `permissions`, `role_permissions`, `RbacGuard`, `@RequirePermissions` | Permission catalogue + matrix UI + `<Can>` component |
| R16 | GPS offline | Partial | `getCurrentPosition` with timeouts of about 20 s | See §14 |

**District-code decision:** Use the 36 district mappings in [districts.csv](./Lists/districts.csv) as supplied, including `LYP`, `WGB`, `DEA`, `MUX`, `RYK`, and `SKT`. Missing districts and possible code revisions are deferred; neither blocks Phase 5. Do not invent codes for districts outside the file or rewrite IDs after issuance.

---

## Wave 1 — today

### Phase 1 — Camera on iPad and PC (R6) · 20 min
- In [SurveyPage.tsx](../frontend/src/pages/SurveyPage.tsx), change to `facingMode: { ideal: 'environment' }`. If that fails with `OverconstrainedError` or `NotFoundError`, retry with `{ video: true }`.
- If the device has more than one camera, show a "Switch camera" button (`enumerateDevices()`).
- In [vite.config.ts](../frontend/vite.config.ts), change `orientation: 'portrait'` to `'any'` so iPad and PC users can use landscape.
- **Note:** camera access works only over HTTPS. iPadOS Safari and installed PWAs are supported from iPadOS 14.3.
- **Test:** desktop Chrome webcam, iPad Safari rear camera, and Android rear camera.

### Phase 2 — Home vs Surveys list fix + approved-surveys list (R1, R4) · 1.5 h
**API**
- Add `GET /surveys/mine?status=CONFIRMED&page=1`. For the approved list, the server fixes the page size at **10** and filters by `status = 'CONFIRMED'` and `surveyor_id = currentUser`. Sort by `confirmed_at DESC NULLS LAST, id DESC` for newest approval first with a stable tie-breaker.
- Return `items` (`id, response_code, unit_code, unit_name, district_name, status, submitted_at, confirmed_at, last_remarks`) and pagination metadata (`page`, `pageSize`, `total`, `totalPages`). Counts use the same owner and status filters.
- Return Home counters for approved, awaiting-review, and returned responses. `response_code` is populated by Phase 5 formal IDs.
- Until Phase 8's assignment table is installed, temporarily scope surveyors to units they created; users with review/view-all/admin permissions retain broad access. Phase 8 must replace reviewer-wide access with district scoping.
- Add pagination to `GET /industrial-units` now (`limit` default 50; maximum 100).
- Add a partial index on `survey_responses (surveyor_id, confirmed_at DESC NULLS LAST, id DESC) WHERE status = 'CONFIRMED'`.

**Mobile**
- Home: replace the "recent responses" list with **"My Approved Surveys"** and counters (Approved / Awaiting review / Returned / Saved). Open on page 1. Show up to 10 rows and Previous/Next controls with a page indicator. Disable controls at the boundaries; show an empty state when there are no approvals. Cache pages separately for the signed-in user and fetch additional pages on demand. Do **not** list drafts on Home.
- Surveys page: still lists `draft`, `pending_sync`, `failed`, and returned (Phase 4).

### Phase 3 — Hamburger menu; remove Admin page (R2, R3) · 1.5 h
- Add a `NavDrawer` component that opens from a ☰ icon at the top left of the app bar.
  - **Profile & settings:** name, role, assigned districts (read-only when available), change password (`POST /auth/change-password`; verify the current password, clear `must_change_password`, and revoke existing tokens), app version, form version, "Clear cached data", and storage used. Clearing cached data must preserve saved surveys, photos, and sync history.
  - **Pages:** Home, My Surveys, New Survey, Sync, Review (if `SURVEY_CONFIRM`), Complaints (Phase 10), Help, and Sign out.
- Keep the bottom bar for Home, Surveys, Sync, and Review.
- Delete the `/admin` route, the Admin tab, and [AdminPage.tsx](../frontend/src/pages/AdminPage.tsx). Keep the `/auth/register` and `/auth/users` endpoints for the Dashboard.

### Phase 4 — Rejection flow with a required reason (R5) · 2.5 h
**Database (`migration_18_review_cycle.sql`)**
- `survey_responses`: add `revision int NOT NULL DEFAULT 1`, `rejection_reason text`, `rejected_by uuid`, `rejected_at timestamptz`, and `assigned_supervisor_id uuid` (used by Phase 8).
- `CHECK (status <> 'REJECTED' OR rejection_reason IS NOT NULL)`.
- `unit_approval_log`: add `revision int`. Every approve or reject records the reason and the revision. This gives a full history thread.

**API**
- `POST /industrial-units/:id/reject`: `remarks` is **required** and must be at least 10 characters after trimming (DTO validation, `400` otherwise). The same rule applies to the Dashboard rejection endpoint.
- Rejection sets `status='REJECTED'`, sets the reason fields, sets `industrial_units.approval_status='RETURNED'`, and creates a notification for `surveyor_id` (Phase 13 table; until then the list endpoint is enough).
- Add `GET /surveys/returned`, which lists the current surveyor's rejected responses with their reasons. `GET /sync/:id` returns the owner-only answer payload so the survey can be rebuilt locally; retain that payload on sync for cross-device recovery.
- Sync: if `existing.status = 'REJECTED'` **and** `existing.surveyor_id = currentUser`, accept the upload as **resubmission**. In one transaction, delete child rows, rewrite them (reuse `survey-response-writer`), set `revision = revision + 1` and `status='SUBMITTED'`, and clear the reason fields while keeping them in `unit_approval_log`. Otherwise keep today's `already_synced` behavior. Only the original surveyor may resubmit.

**Mobile**
- On login, sync, and coming back online, call `/surveys/returned`. Download each one into IndexedDB as `sync_status='returned'` with `rejection_reason`.
- Surveys page: add a **Returned** filter with a red badge. Returned surveys can be edited. A banner shows "Returned by <name> on <date>: <reason>" at the top of the form and on the section that has the problem, if the reviewer named one (optional `section_code` in the reject body).
- Review page (supervisor): the Reject button opens a dialog with a **required** reason box. The submit button stays disabled until there are 10 or more characters.

### Phase 5 — Formal IDs (R7, R8) · 1.5 h
**Formats**
- Unit: `PIU_<PSIC>_<DST>_<NNNNN>`, for example `PIU_1311_LHE_00042`.
  - `<PSIC>` = `psic_classes.code` for the unit's `psic_class_id`. If the user typed the PSIC manually (`psic_class_text`), use those digits. If there is no PSIC, use `0000`.
  - `<DST>` = the 3-letter code from the current 36-row [districts.csv](./Lists/districts.csv), used as supplied.
  - `<NNNNN>` = one running number shared across **all of Punjab**, padded to at least five digits. This year's estimate is 99,999 units province-wide. The district code does not reset or partition the sequence: `PIU_1311_LHE_00042` can be followed by `PIU_4520_MUX_00043`.
- Response: `PIS_<NNNNN>`, for example `PIS_00001`. This is one global sequence. The format is `PIS_` + `lpad(n, 5, '0')`, so it continues as `PIS_100000` without breaking if it passes 99,999.

**Rules**
- Response codes and eligible unit codes are assigned **on the server when the first sync succeeds**, because offline devices cannot reserve numbers. Before that, the app shows "ID pending sync".
- A district outside the CSV does not block sync or response-code generation. Leave `unit_code` unset, show "Unit ID pending district code", and report unmapped districts for follow-up.
- Codes **never change**, even if the PSIC is edited after a rejection. The code records the classification at registration time.
- UUIDs stay as primary and foreign keys. Codes are display and search keys with a `UNIQUE` index.

**Database (`migration_19_formal_ids.sql`)**
- `districts`: add nullable `short_code char(3) UNIQUE`. Validate that each CSV row matches exactly one database district and that the codes are unique and three uppercase letters. Stop the mapping load with a clear error for invalid CSV rows; database districts outside the file remain unmapped.
- `CREATE SEQUENCE industrial_unit_code_seq`. Use `nextval` for all eligible units, regardless of district. Unmapped districts do not consume a unit number.
- `CREATE SEQUENCE survey_response_code_seq`. Add `survey_responses.response_code varchar(12) UNIQUE`.
- Add `CHECK (unit_code ~ '^PIU_[0-9A-Z]{1,6}_[A-Z]{3}_[0-9]{5,}$')` and `CHECK (response_code ~ '^PIS_[0-9]{5,}$')`.
- **Backfill** response codes and eligible unit codes; order units by `created_at, id` across all districts. Keep existing codes unchanged, continue above the highest existing unit suffix, and include skipped units in the unmapped-district report.
- Run the revised migration before deploying the backend. If the earlier per-district version was applied, rerun migration 19 to initialize the Punjab-wide sequence without renumbering issued codes.

**API/UI:** Return both codes from sync results, lists, and detail endpoints. Show them on cards, the PDF ([surveyPdf.ts](../frontend/src/lib/surveyPdf.ts)), and the review screen. Search accepts either code.

### Phase 6 — Session and content safety (R10) · 45 min
- Draft autosave: in addition to the 10-second timer, also save **800 ms after the last edit** (debounced) and on `pagehide`. A dead battery then loses at most about 1 second of typing.
- Call `navigator.storage.persist()` after login so the browser will not delete IndexedDB when storage is low. Show the result in Settings.
- Save the current section and scroll position with the draft, so the form reopens exactly where the user stopped. Navigation alone does not create a new draft; its first save requires at least one answer.
- Keep the token in `localStorage`. On app start, if the token is still valid, go straight to Home without calling the API (cached user + permissions). Check the token in the background. This also makes the app start feel faster.

### Phase 7 — Performance and caching (R11) · 2 h
**Server**
1. Keep **Render Free**. No upgrade or scheduled keep-alive pings. Measure cold and warm login separately and show a loading state during startup; client optimization does not eliminate infrastructure cold starts.
2. Measure Neon connection and query times separately. Verify that `DATABASE_URL` uses Neon's pooled endpoint if appropriate for the app; do not assume paid autosuspend controls are available.
3. Add `compression()` middleware and `ETag` / `Cache-Control: private, max-age=0, must-revalidate` on `GET /survey-form/active`. The large form payload then returns `304` when it has not changed.
4. Login: return `user + permissions + districts` in a single response (already mostly true). Do not add more calls after login.

**Mobile**
1. Code splitting: `React.lazy` for every page in [App.tsx](../frontend/src/App.tsx). [SurveyPage.tsx](../frontend/src/pages/SurveyPage.tsx) is the largest chunk and should load only when needed. Wrap `<Outlet/>` in `<Suspense fallback={<PageSkeleton/>}>`.
2. **Fetch once per session:** add a small query cache (TanStack Query, `staleTime: Infinity`, `gcTime: Infinity`), persisted to IndexedDB. Each page fetches only the first time it is opened. Changes (sync, approve, reject) update only the affected keys. Pull-to-refresh fetches again on request. **Logout clears the cache.** This is the "load once until logout" behavior you asked for.
3. Skeleton loaders (cards and lists) instead of blank screens or spinners.
4. Fix the service worker `runtimeCaching` pattern to use `VITE_API_BASE_URL` instead of `localhost:3002`. Use `StaleWhileRevalidate` for reference/form GET requests only. Never cache auth or POST requests.
5. Prefetch after login, while the user is idle: form definition, reference lists, approved list, and returned list.

### Phase 9 — Wave 1 testing and release · 1 h
- Backend: `npx jest --ci` in `backend/`. With at least 21 approvals for one surveyor plus another surveyor's approvals and non-approved rows, verify page sizes 10/10/1, approval-date ordering, tie-breaks, and owner/status isolation. Also test the required reject reason, owner-only resubmission, and ID generation for mapped and unmapped districts.
- Frontend: `npm test` in `frontend/`. Add tests for Home pagination (first page, navigation, empty and last page, no drafts) and the camera fallback helper.
- Manual tests: on Android, iPad, and PC, go through login → new survey → save → leave → reopen → submit → reject (reason) → edit → resubmit → approve → appears in **My Approved Surveys**.
- Update [Changelog.md](./Changelog.md) and run the migrations on Neon.

---

## Wave 2 — District teams, Dashboard RBAC, notifications

### Phase 8 — District-based user hierarchy (R9) · 1 day
District is the main key for assigning, routing, and monitoring work.

**Database (`migration_20_district_assignments.sql`)**
```
user_district_assignments
  id bigserial PK
  user_id uuid FK users NOT NULL
  district_id int FK districts NOT NULL
  assignment_role varchar(20) CHECK IN ('SUPERVISOR','SURVEYOR')
  supervisor_id uuid FK users NULL      -- for SURVEYOR rows: their lead in this district
  assigned_by uuid FK users NOT NULL
  valid_from timestamptz DEFAULT now(), valid_to timestamptz NULL
  is_active boolean DEFAULT true
  UNIQUE (user_id, district_id) WHERE is_active
  INDEX (district_id, assignment_role) WHERE is_active
```
- `users.supervisor_id` becomes a fallback only. A surveyor can belong to more than one district with a different lead in each.
- `survey_responses.district_id` (denormalized from the unit) and `assigned_supervisor_id` are set **at sync**. The supervisor is the active `supervisor_id` on the surveyor's assignment for that district. If there is none, any active SUPERVISOR for that district is used.

**Rules**
| Actor | Can do |
|---|---|
| Admin (Dashboard) | Create supervisors and assign them to any district. Create surveyors. Assign surveyors to any district and lead. See everything. |
| Supervisor (Dashboard + app Review) | Assign or remove surveyors **only in their own districts**. Review and reject only responses where `district_id` is one of their districts. |
| Surveyor (app) | Create surveys only in their assigned districts (the location step lists those districts first and warns about others). Sees only their own surveys. |

- Approval and rejection messages always go between the **submitting surveyor** and the **assigned supervisor**. Admin actions also notify both.
- **API (Dashboard only):** `GET/POST/PATCH/DELETE /admin/assignments`, `GET /admin/districts/:id/team`, and `GET /admin/districts/:id/progress` (counts by status and surveyor, last activity). Every query is filtered by the caller's district scope with one shared helper, `scopeByDistricts(user)`, applied in the services.
- The mobile app only reads `GET /auth/me` → `districts[]`.

### Phase 11 — Dashboard RBAC: pages, components, CRUD (R15) · 0.5 day
- **Permission codes:** `<resource>.<action>`, for example `page.complaints.view`, `users.create`, `assignments.update`, `surveys.reject`, `export.excel`, and `widget.kpi_coverage.view`. Seed them into `permissions`. Keep the existing codes (`SURVEY_CONFIRM`, `USER_CREATE`) as aliases until the clients move to the new codes.
- **Roles:** use the existing `role_permissions`. Add optional `user_permissions(user_id, permission_id, effect 'ALLOW'|'DENY')` for per-person exceptions. Effective permissions = role ∪ ALLOW − DENY.
- **Data scope:** permissions control *what* a user can do. District assignments (Phase 8) control *which records*. Both are always checked.
- **Backend:** the same `RbacGuard` + `@RequirePermissions` protects every Dashboard API route. `/auth/me` returns the effective permissions.
- **Dashboard UI:** a role × permission matrix page with checkboxes grouped by page. Use `<Can perm="…">` for buttons and widgets, route guards for pages, and build the sidebar from permissions. Bump `users.token_version` when a role changes so that sessions get the new permissions.
- Write every administrative change to `user_admin_audit`. Although this workplan assumed the table already existed, it was absent from the repository schema, so Phase 11 adds it to the fresh-install schema and migration.

### Phase 13 — Notifications (R14) · 0.5 day
- Add table `notifications(id, user_id, type, title, body, entity_type, entity_id, created_at, read_at)` with an index on `(user_id, read_at, created_at DESC)`.
- **Events:** survey submitted → assigned supervisor. Survey rejected or approved → surveyor. Survey resubmitted → supervisor. New complaint → district supervisor(s) + admins (Complaint Center). Assignment changed → affected user. Sync failures over the threshold → admins.
- **API:** `GET /notifications?unread=true`, `POST /notifications/:id/read`, `POST /notifications/read-all`, and `GET /notifications/stream` (SSE, §13).
- **Dashboard bell:** unread count badge, dropdown list, and a deep link to the record. **Mobile:** a badge on the hamburger menu and Surveys, and an in-app banner for "Survey returned".

### Phase 14 — Wave 2 testing · 2 h
Scope tests: a supervisor cannot see or reject another district. A surveyor resubmission goes to the correct lead. A permission DENY overrides the role. The bell count updates.

---

## Wave 3 — Complaints, real-time, offline GPS

### Phase 10 — Complaint / Flag Issue page (R12) · 1 day
**Mobile page `/complaints` (hamburger + Home shortcut)**
- Required fields: **district** (assigned districts first), **GPS location** (with accuracy), category (Access denied / Safety / Unit closed / Harassment / Technical / Other), and message.
- Optional: photos (reuse the camera component from Phase 1), a **voice note** (`MediaRecorder` audio, max 2 min), and a **video** (`MediaRecorder`, **hard stop at 30 s**, 720p, about 5 MB at most). iOS Safari records MP4 and Android Chrome records WebM; the server accepts both.
- **Offline-first:** save to IndexedDB (`complaints` store + blobs). Upload from the existing sync queue. Each item gets a client UUID so retries are idempotent.

**API / Database**
- `complaints(id uuid PK, complaint_code 'PIC_00001', reporter_id, district_id, category, message, lat, lng, accuracy_m, location geometry(Point,4326), status 'OPEN'|'IN_PROGRESS'|'RESOLVED'|'CLOSED', assigned_to, created_at, client_created_at, resolved_at)`.
- `complaint_attachments(id, complaint_id, kind 'PHOTO'|'AUDIO'|'VIDEO', storage_key, mime, size_bytes, duration_s)`. Use the existing S3 storage service with MIME and size checks.
- `complaint_comments(id, complaint_id, author_id, body, created_at)` for the conversation between reporter and resolver.
- `POST /complaints` (multipart), `GET /complaints/mine`, Dashboard `GET /complaints`, and `PATCH /complaints/:id`.
- **Dashboard Complaint Center:** a live list (SSE/WebSocket push), map pins, a media player, and status changes. Every new complaint immediately creates a bell notification (Phase 13).

### Phase 15 — Real-time channel (R13) · 0.5 day
See §13. Use NestJS `@Sse('notifications/stream')` authenticated by JWT (query token or cookie). Clients reconnect on their own with `Last-Event-ID`. Move to Socket.IO later only if two-way features are needed.

### Phase 12 — GPS when offline (R16) · 0.5 day
See §14.

---

## 12. Analysis — Redis and app session persistence

| Concern | Right tool | Redis? |
|---|---|---|
| Unsaved form data when the app closes, crashes, or the battery dies | **IndexedDB on the device** (already used) + debounced save + `storage.persist()` (Phase 6) | **No.** Redis is on the server, so it cannot help a phone that is offline or switched off. |
| Staying logged in after a restart | JWT in `localStorage` + cached user profile | No |
| Page data that is "ready until logout" | Client query cache persisted to IndexedDB (Phase 7) | No |
| Server caching of the form definition and reference lists | Per-process memory cache + ETag (one Render instance) | Optional later |
| Real-time fan-out with **more than one** API instance | Redis pub/sub (Socket.IO adapter / SSE broadcast) | **Yes, when scaled out** |
| Rate limiting login / token revocation across instances | Redis | Later |

**Decision:** Do not add Redis today. Add Render Key Value (Redis-compatible) only when the API runs on more than one instance or when shared rate limiting is needed.

## 13. Analysis — WebSocket feasibility

| Scenario | Feasible? | Recommended transport |
|---|---|---|
| Dashboard Complaint Center live feed | Yes, high value | SSE now. WebSocket if two-way chat is added. |
| Dashboard notification bell | Yes | SSE |
| Supervisor review queue updates in real time | Yes | SSE |
| Mobile: "your survey was returned" while the app is open | Yes, when online | SSE. Fall back to fetching on resume or reconnect. |
| Mobile: alerts while the app is closed | WebSockets **cannot** do this | Web Push (VAPID + service worker). Phase 2+ option. On iOS it needs an installed PWA and iOS 16.4+. |
| Live supervisor–surveyor chat on a complaint | Yes | WebSocket (Socket.IO gateway) |
| Survey data sync | **No.** Keep REST batch sync. | It is idempotent, works offline, and is easy to retry. |

Render supports both SSE and WebSockets. On Render Free, handle interruptions by reconnecting with backoff and refreshing unread notifications and the affected lists after reconnect.

## 14. Analysis — GPS when offline

- **What works offline:** Phone GPS (GNSS) gets its position from satellites and needs **no internet**. Without assisted-GPS data, the first fix can take **30 s to several minutes**, especially indoors or after the phone has been off.
- **What does not work offline:** Wi-Fi-only iPads and most PCs have **no GNSS chip**. They locate by Wi-Fi/IP lookup, which needs internet. Offline, they return an error or a very inaccurate position.

**Plan**
1. Replace the single `getCurrentPosition` with a `watchPosition` capture dialog. It shows live accuracy and elapsed time. **Use location** becomes available once accuracy is 50 m or better (photo accuracy stays at 250 m or better). Timeout is 120 s, with a **Retry** option.
2. Tell the user before a long wait: "No internet: first GPS fix may take up to 2 minutes. Go outdoors."
3. Save the last good fix with its time. Show it as a hint only. Do **not** use it as evidence for a new unit; the server rejects a `fix_time` older than 2 minutes before capture.
4. **Device policy:** field devices must be phones or **cellular** iPads (they have GNSS). On a device without GNSS, location fields allow a **manual map pin** marked `location_source='MANUAL'`, and the supervisor sees it as a review flag.
5. **Offline district check:** cache simplified district polygons (GeoJSON from `districts.geom` via `ST_SimplifyPreserveTopology`, under 300 KB) in IndexedDB. Use point-in-polygon to warn when the GPS point is outside the selected district. The server checks the same thing again with PostGIS.
6. Store `{lat, lng, accuracy, fix_time, source: 'GNSS'|'NETWORK'|'MANUAL', samples}`. This is compatible with Workplan 3 Strategy B when it resumes.

---

## 15. Migration and API change list

| File | Content |
|---|---|
| `database/migration_17_approved_surveys_index.sql` | Partial index for the approved-surveys list |
| `database/migration_18_review_cycle.sql` | Revision and rejection fields, reason CHECK, `unit_approval_log.revision` |
| `database/migration_19_formal_ids.sql` | `districts.short_code` + load from CSV, `industrial_unit_code_seq`, `survey_response_code_seq`, `response_code`, CHECKs, backfill |
| `database/migration_20_district_assignments.sql` | `user_district_assignments`, `survey_responses.district_id / assigned_supervisor_id` |
| `database/migration_21_rbac_permissions.sql` | Canonical permission codes, `user_permissions`, `user_admin_audit`, and auth token-version columns |
| `database/migration_22_complaints.sql` | `complaints`, `complaint_attachments`, `complaint_comments`, `complaint_code` sequence |

New or changed endpoints: `GET /surveys/mine`, `GET /surveys/returned`, `POST /industrial-units/:id/reject` (reason required), `POST /sync` (resubmission), `POST /auth/change-password`, `GET /auth/me` (+districts, effective permissions), `/admin/assignments*`, `/admin/districts/:id/{team,progress}`, `/admin/roles/permissions`, `/admin/roles/:id/permissions`, `/admin/users/:id/permissions`, `/notifications*`, `/notifications/stream`, `/complaints*`, `GET /health`.

---

## 16. Guidance — Mobile app and Dashboard in one repository

### Recommended standard: monorepo with npm workspaces
Both apps share one database, one auth system, the permission codes, the ID formats, and the DTOs. Industry practice (Google, Microsoft, Nx/Turborepo users) is to keep **tightly coupled apps in one repository** with **separate deployable units**. Contracts then change in one commit and one pull request.

**Target layout (final)**
```
punjab-surveyapp/
├─ apps/
│  ├─ mobile/            ← current frontend/  (Vite PWA → Netlify)
│  ├─ dashboard/         ← MIS dashboard frontend
│  └─ api/               ← current backend/   (NestJS → Render)
│     (dashboard-api/    ← only if the Dashboard keeps its own backend)
├─ packages/
│  ├─ shared/            ← TS types, DTOs, permission codes, ID format helpers, enums
│  └─ config/            ← tsconfig.base.json, eslint, prettier
├─ database/             ← the ONLY place schema migrations live
├─ documentation/
├─ package.json          ← "workspaces": ["apps/*", "packages/*"]
└─ turbo.json (optional) ← cached build/test per app
```

**Rules**
1. **One owner for the schema:** all migrations stay in `database/`. If the Dashboard has its own API on the same Neon DB, it must **never** create or alter tables on its own (turn off TypeORM `synchronize`).
2. **Separate deployments:** each app has its own build, environment variables, and pipeline. CI uses path filters so a change in `apps/dashboard/**` deploys only the Dashboard.
3. **Shared contracts:** permission codes, status enums, and `PIU`/`PIS` format helpers go in `packages/shared`, so the app and the Dashboard cannot drift apart. Optionally generate an OpenAPI spec from NestJS (`@nestjs/swagger`).
4. **Prefer one API.** Merge the Dashboard backend endpoints into `apps/api` as separate modules (`/admin/*`, `/dashboard/*`) behind RBAC. This means one auth system, one deployment, and no duplicated business rules such as rejection. Keep a second service only if it has a different scaling or security need.
5. Other conventions: Conventional Commits, `CODEOWNERS` per app folder, trunk-based branches (`main` + short feature branches), versioned releases per app (`mobile-v1.4.0`, `dashboard-v1.0.0`), `.env.example` per app, and secrets only in the hosting provider.

### How to integrate the existing Dashboard prototype
**Today (nothing moves):** Work in the existing [dashboard/](../dashboard/) Next.js app. Do not copy it again or run `git subtree add` over it. Before staging it, review the source and ignore generated output (`out/`, `.next/`, build-info files), dependencies, and local environment files. Keep only non-secret examples in `.env.example`.

- Treat [dashboard.tsx](../dashboard/components/dashboard.tsx) and [globals.css](../dashboard/app/globals.css) as the visual baseline. Keep the existing colors, theme, layout, components, and KPI cards and definitions. Make changes only to add or wire functionality; new screens and states follow the same design.
- Connect prototype data and controls to the shared API through an environment-configured base URL. Keep the KPI labels and meanings when switching to live data. If a metric lacks a reliable source, show that it is unavailable rather than displaying demo values as live figures.
- Capture before/after screenshots at desktop and mobile widths and verify the existing KPI cards and theme are unchanged apart from live values and feature-specific states.

**Later (planned restructure, about 1–2 h, with deployment changes):**
1. `git mv frontend apps/mobile`, `git mv backend apps/api`, `git mv dashboard apps/dashboard`.
2. Update `render.yaml` `rootDir: apps/api`, the `netlify.toml` base for mobile, a new Netlify/Render site for the Dashboard, and `START.bat`/`STOP.bat` paths.
3. Root `package.json`: `"private": true, "workspaces": ["apps/*","packages/*"]`, then run `npm install` once at the root. Move the stray root `bcrypt` dependency into the API package.
4. Pull shared types out into `packages/shared`.

---

## 17. Open decisions

**Decisions with defaults (used if there is no answer):**
| Decision | Default in this plan |
|---|---|
| Unit counter per district or across Punjab | across Punjab |
| Does the Dashboard have its own backend? | Merge it into the one NestJS API (§16 rule 4) |
| Minimum length of the rejection reason | 100 characters |
| Max size for complaint video / voice note | 30 s / 2 min, 40 MB upload limit |
