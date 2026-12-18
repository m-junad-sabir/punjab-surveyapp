Ran terminal command: Get-Content dashboard\netlify.toml; "---ROOT"; Get-Content netlify.toml; "---RENDER"; Get-Content render.yaml; "---DASH RENDER"; Get-Content dashboard\render.yaml; "---"; Select-String -Path dashboard\lib\api.ts -Pattern "API_BASE ="; Select-String -Path dashboard\next.config.mjs -Pattern "." | Select-Object -First 15

Search for `enableCors|CORS_ORIGIN|origin:`

I'm checking the dashboard's deploy config, the env var it uses for the API URL, and the backend's CORS setup.

Read , lines 50 to 60
Completed with input: {
  "path": "c:\\NESPAK\\Punjab Industries Project\\Code-b-main\\dashboard\\lib\\api.ts",
  "view_range": [
    50,
    60
  ]
}

Read , lines 38 to 50
Completed with input: {
  "path": "c:\\NESPAK\\Punjab Industries Project\\Code-b-main\\backend\\src\\main.ts",
  "view_range": [
    38,
    50
  ]
}

Search for `setGlobalPrefix|listen\(|PORT`

Critique pass completed

Revision pass completed

Keep the dashboard and the survey app as two separate Netlify sites, both built from this repo. The dashboard needs no server: `next.config.mjs` has `output: "export"`, so it builds to plain static files in `out/`.

```
Netlify site 1 (mobile app)  ─┐
  base: frontend               │
                               ├──► Render backend ──► Neon Postgres
Netlify site 2 (dashboard)   ─┘                   └──► S3/R2 (complaint media)
  base: dashboard
```

## Step by step

**1. Neon (do this first)**
- Run `migration_22_notifications_complaints.sql` in the Neon SQL editor. Without it, the notification bell and Complaint Center will fail.
- For Render's `DATABASE_URL`, use the **pooled** connection string (its host contains `-pooler`). The backend logs a warning if it isn't pooled.

**2. Render (backend)**
- Set `CORS_ORIGIN` to **both** site addresses, separated by a comma, with no trailing slashes:
  ```
  https://your-survey-app.netlify.app,https://your-dashboard.netlify.app
  ```
  If the dashboard address is missing, the browser will block the dashboard from reaching the API.
- Fill in the `S3_*` variables (Cloudflare R2 has a free tier). Render's free disk is wiped on every restart and deploy, so complaint photos, audio and video would be lost without them. `render.yaml` already sets `STORAGE_DRIVER=s3`.
- Push to the branch Render deploys from, and it will redeploy.

**3. Netlify (dashboard site)**

In Site configuration → Build & deploy:

| Setting | Value |
|---|---|
| Base directory | `dashboard` |
| Build command | `npm run build` |
| Publish directory | `out` (Netlify reads it relative to the base, so it resolves to `dashboard/out`) |
| Environment variable | `NEXT_PUBLIC_API_BASE_URL = https://<your-render-service>.onrender.com` |

- `dashboard/netlify.toml` already sets the build command, `publish = "out"` and Node 22. You only need to set the base directory and the variable.
- Don't put `dashboard/out` in the publish field: Netlify would look for `dashboard/dashboard/out`, and the deploy would fail.
- Use the Render address with **no `/api` on the end**, because the backend routes don't have that prefix.
- The address is baked into the files at build time. After changing it, run **Deploy → Clear cache and deploy site**.

**4. Netlify (mobile app site)**
- Nothing changes. The root `netlify.toml` already uses `base = "frontend"` and `publish = "dist"`. Just check that `VITE_API_BASE_URL` is set to the same Render address.

## Free-tier problems to expect
- **Render sleeps after about 15 minutes idle.** The first request after that takes 30–60 seconds, so open the Render address once before a demo.
- **The live notification connection drops when Render sleeps or redeploys.** The browser reconnects by itself, and the Complaint Center also refreshes every 20 seconds. The mobile app checks every 60 seconds.
- **An open dashboard tab can keep Render awake**, which uses up the free monthly hours faster. Close dashboard tabs when you're not using them.
- **Neon also pauses when idle.** It adds about a second to the first query, which is harmless.

## Quick check after deploying
1. **Log in to the dashboard.** If it fails, open the browser console:
   - a CORS error means `CORS_ORIGIN` is wrong;
   - requests going to `localhost:3002` mean `NEXT_PUBLIC_API_BASE_URL` wasn't set before the build.
2. **Submit a complaint with a photo from the mobile app.** It should appear in the Complaint Center list and on the map, and the bell count should go up.
3. **Restart the Render service and reopen the photo.** If it no longer loads, the S3/R2 settings are wrong.

I've saved this setup to repository memory: the dashboard is its own static Netlify site, and `CORS_ORIGIN` must list both sites.

Read 
Completed with input: {
  "path": "c:\\NESPAK\\Punjab Industries Project\\Code-b-main\\dashboard\\netlify.toml"
}

Search for `output|API_BASE|CORS|S3_|STORAGE|DATABASE_URL|base|publish|localhost`

Read 
Completed with input: {
  "path": "c:\\NESPAK\\Punjab Industries Project\\Code-b-main\\render.yaml"
}

Search for `CORS_ORIGIN|setGlobalPrefix|pooler`

Store Memory
Completed with input: {"kind":"memory","action":"store","subject":"deployment","fact":"Dashboard is a Next.js static export (out/) deployed as its own Netlify site with base dir dashboard; its API URL is NEXT_PUBLIC_API_BASE_URL, and the backend's CORS_ORIGIN lists both site origins, comma-separated.","citations":"dashboard/next.config.mjs:3, dashboard/netlify.toml:3, dashboard/lib/api.ts:55, backend/src/main.ts:40","baseModel":"claude-opus-5.5","scope":"repository","repoNwo":"m-junad-sabir/punjab-surveyapp","toolCallId":"toolu_011fi4nbkujxDB72bZQRuLfQ"}