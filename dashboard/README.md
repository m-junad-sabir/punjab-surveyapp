# Punjab Industrial Survey Dashboard

Dashboard built with Next.js, React, TypeScript, Leaflet, Chart.js and Tailwind
CSS. All survey figures, records, authentication and role administration use
the shared NestJS API.

## Run locally

```powershell
npm install
```

Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_API_BASE_URL` to the
NestJS API URL, then run `npm run dev`. Open http://localhost:3000. For a production build, run
`npm run build`, then `npm start`. Run `npm run typecheck` to validate TypeScript.

The app is a static export (`next.config.mjs` uses `output: "export"`), so
`npm run build` writes deployable files to `out/`. Netlify settings live in
`netlify.toml` (build `npm run build`, publish `out`, Node 22) and override
the Netlify UI values.

## Using the dashboard

- Choose a division or reporting period in the filter bar, click a map district,
  or select a summary row. KPIs, charts, the register and activity update together.
- Open Survey Records (or Data Validation for the review queue), search, filter,
  paginate and open a submission to approve or reject it (permission-gated).
- Export the filtered register as CSV (`export.excel`, max 10,000 rows).

Date filters apply to the survey register, activity log and exports; KPIs and
coverage are cumulative. Administrative screens are permission-gated; the Roles &
Permissions page updates role grants and ALLOW/DENY exceptions through the API.

## Live data

All figures come from the NestJS API (`/dashboard/summary`, `/dashboard/surveys`,
`/dashboard/surveys/export`), scoped by the signed-in user's district assignments.
`/dashboard/stream` (SSE) signals changes so the page re-fetches immediately; if
the stream drops (for example, Render free tier waking up) the page polls every
60 seconds until it reconnects.

- "Total industrial units" counts units registered by field teams; no target
  universe is loaded, so completion % is confirmed surveys / registered units.
- "Active enumerators" are assigned surveyors with survey activity in the last 7 days.
- "Days elapsed" uses the optional `system_settings` key `survey_period`
  (`{"start":"YYYY-MM-DD","end":"YYYY-MM-DD"}`), defaulting to 2026-06-01 to 2027-04-30.
- Questionnaire completeness is shown as unavailable until section scoring exists.
- Units without a `district_id` (legacy rows) cannot be scoped and are excluded.

Do not expose PostgreSQL credentials to the client. Production `CORS_ORIGIN`
must include the Dashboard origin.

## Geography and attribution

The locally bundled district geometry is public-domain geoBoundaries PAK ADM2
(release `9469f09`), sourced via
https://www.geoboundaries.org/api/current/gbOpen/PAK/ADM2/ .
Source dataset: https://github.com/wmgeolab/geoBoundaries .
District boundaries may reflect historical administrative geography.
Districts are matched to database districts by name; division marker positions are approximate label anchors.
Online basemap tiles are provided by OpenStreetMap with attribution
shown on the map. Local district geometry and charts work without basemap tiles;
an internet connection is required to load the background basemap.