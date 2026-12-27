# BodyForge AI — Deployment & Production Readiness Guide

This guide covers deploying BodyForge AI cleanly across **Render** (Backend API), **Vercel** (Frontend SPA/PWA), and optional **Docker Compose** environments, together with environment variable contracts, database seeding, and pre-launch checks.

---

## 1. Backend Deployment (Render)

BodyForge AI uses **separate Render services** for Production and Staging. The repository Blueprint [`render.yaml`](../render.yaml) defines **only the production service** intentionally — modifying it to include staging could cause Blueprint syncs to alter live staging settings (`plan`, `region`, `auto-deploy`, or environment variables) or risk unintended production changes.

| Setting | Production Blueprint (`render.yaml`) | Live Staging Service (Dashboard-Managed) |
| :--- | :--- | :--- |
| **Service Name** | `bodyforge-ai-api` | `bodyforge-ai-staging` |
| **Service ID** | Managed via Blueprint | `srv-dcho3a5bedkc73fjr7gg` |
| **Repository** | `vaibhav-tr98/BodyForge-AI` | `vaibhav-tr98/BodyForge-AI` |
| **Branch** | Not pinned in `render.yaml` (verify in Render Dashboard) | `feat/staging-gemini-flash-lite` |
| **Root Directory** | `server` | `server` |
| **Runtime** | Node.js `>=20.9.0` (`22.14.0` in `render.yaml`) | Node.js `>=20.9.0` |
| **Plan** | `starter` | `free` |
| **Region** | Default/Dashboard-managed | `Singapore` |
| **Auto-Deploy** | `true` (`autoDeploy: true`) | **Disabled** (manual deploy only) |
| **Build Command** | `npm ci --include=dev && npm run build && npm prune --omit=dev` | `npm ci --include=dev && npm run build && npm prune --omit=dev` |
| **Start Command** | `npm start` (`node dist/server.js`) | `npm start` (`node dist/server.js`) |
| **Health Check Path** | `/health` | `/health` |
| **`NODE_ENV`** | `production` | `staging` *(user-confirmed on live service)* |

### Blueprint vs. Live Staging Divergence (Intentional)
- `render.yaml` remains **production-only** (`starter` plan, `autoDeploy: true`, `NODE_ENV: production`, default `AI_MODEL`/`AI_VISION_MODEL` = `gemini-3.6-flash`).
- `bodyforge-ai-staging` is configured separately in the Render Dashboard (`free` plan, `Singapore` region, `auto-deploy` disabled, tracking `feat/staging-gemini-flash-lite`) so staging deploys stay manual, on Render's free web-service tier, and isolated from Blueprint changes. *(MongoDB Atlas, Gemini API, and Cloudinary may carry separate costs, quotas, or usage limits.)*
- Because `parseNodeEnv()` in `server/src/config/env.ts` defaults unset/unknown `NODE_ENV` values to `"production"`, any staging service **must** explicitly set `NODE_ENV=staging` (which disables implicit trust of the production Vercel origin in `server/src/app.ts`).

### Manual Staging Deployment Procedure
Because auto-deploy is **disabled** on `bodyforge-ai-staging`, merges into `feat/staging-gemini-flash-lite` do **not** deploy automatically:
1. Confirm GitHub Actions CI (`BodyForge AI CI` — `Backend Typecheck, Build & Tests` and `Frontend Tests & Production Build`) passed on the target commit on `feat/staging-gemini-flash-lite`.
2. Complete the [Staging Pre-Deployment Checklist](#12-release-monitoring--rollback-runbook) (verify required env var names, confirm separate staging `MONGO_URI` replica set, and run pre-seed duplicate checks if reusing an existing DB).
3. In the Render Dashboard for **`bodyforge-ai-staging`** (`srv-dcho3a5bedkc73fjr7gg`), trigger **Manual Deploy → Deploy latest commit** (or deploy a specific commit SHA from `feat/staging-gemini-flash-lite`).
4. Confirm build/boot logs show no configuration errors and no automatic seeding executed on startup (`server/src/server.ts` only connects to MongoDB and starts listening).
5. Verify `GET https://<staging-api-domain>/health` returns HTTP `200` and `GET https://<staging-api-domain>/ready` returns HTTP `200` with `"status": "ready"`. *(Note: Render `free` tier services spin down when idle, so the first request may experience cold-start latency.)*

### Why `--include=dev` then `npm prune --omit=dev`?
When `NODE_ENV=production` is set (or `omit=dev` is configured explicitly), a plain `npm ci` can omit `devDependencies` such as TypeScript (`tsc`) and `@types/*` needed by `npm run build`. `NODE_ENV=staging` does not automatically omit `devDependencies`, so keeping `npm ci --include=dev && npm run build && npm prune --omit=dev` on staging explicitly guarantees compilation succeeds and maintains command parity with production while keeping the runtime footprint small. Notice `npm run build` (`tsc` with `resolveJsonModule: true`) also copies `dist/data/*.json` and compiles `dist/scripts/*.js`, so production and staging seeding commands run with pure Node (`npm run seed:all:prod`) without requiring `ts-node`.

### Backend Health (`/health`) vs. Readiness (`/ready`)
- **`GET /health` (Liveness — `server/src/app.ts`):** Returns `200 { success: true, status: "ok" }` with **zero database calls**. Suitable as Render's `healthCheckPath` and Docker's `HEALTHCHECK` so the container remains alive while MongoDB warms up or catalogs are seeded explicitly.
- **`GET /ready` (Readiness — `server/src/services/catalogReadiness.service.ts`):** Checks live MongoDB connectivity (`readyState === 1`) and cached reference catalog counts (`foods`, `exercises`; cached `60s` when ready, `5s` when degraded). Returns:
  - `200` (`status: "ready"`) when MongoDB is connected and both `foods` and `exercises` catalogs are populated.
  - `503` (`status: "degraded"`) when MongoDB is connected but `foods` or `exercises` is empty (includes `missingCatalogs` and remediation command).
  - `503` (`status: "unavailable"`) when MongoDB is disconnected.
  - *(Note: `activitydefinitions` is not checked by `/ready`; `npm run seed:activities:prod` is managed separately.)*

---

## 2. Frontend Deployment (Vercel)

Repository configuration: [`client/vercel.json`](../client/vercel.json)

| Setting | Value |
| :--- | :--- |
| **Root Directory** | `client` |
| **Framework Preset** | `Vite` |
| **Build Command** | `npm run build` (`tsc -b && vite build`) |
| **Output Directory** | `dist` |
| **SPA Routing** | Handled by `client/vercel.json` rewrite `/(.*) -> /index.html` |

### Production vs Preview API Configuration (`VITE_API_URL`)
- `client/src/config/apiConfig.ts` enforces fail-closed API base URL resolution in production bundles (`import.meta.env.PROD === true`):
  - If `VITE_API_URL` is unset, empty, or points to `localhost`/`127.0.0.1`, the app **fails explicitly** instead of silently falling back to `http://localhost:5000`.
- Configure `VITE_API_URL` in Vercel for **both** **Production** (e.g. `https://your-prod-api.onrender.com`) and **Preview** (e.g. staging API URL) without trailing slashes.
- On the backend, configure `CLIENT_URL` to match the primary Vercel production URL and `VERCEL_PREVIEW_ORIGIN_PATTERN` if Vercel preview deployments call a staging backend (`staging` and `production` automatically block arbitrary `http://localhost:*` CORS origins).

### CORS Allowlist & Capacitor Native Origins (`server/src/app.ts`)
- **Explicit Exact Allowlist (`TRUSTED_CAPACITOR_NATIVE_ORIGINS`)**: The backend explicitly trusts only the exact WebView origins emitted by the Capacitor runtime in `staging`, `production`, `development`, and `test`:
  - **Android origin**: `https://localhost` (`server.androidScheme = "https"`, no port)
  - **iOS origin**: `capacitor://localhost` (`server.iosScheme = "capacitor"`)
- **Strict Matching & No Wildcard Fallback**: Origin checks use exact `Set.has(origin)` equality (never `*`, never arbitrary `null` origins, and never `http://localhost:*` / port regexes in `staging` or `production`). Trailing slashes, alternate schemes (`http://`, `ionic://`), arbitrary ports, and spoofed subdomains are rejected without CORS headers.
- **Capacitor Relationship & Auth Boundary**: Capacitor WebViews load local bundled assets (`dist/`) rather than Vercel, then send API requests with `Authorization: Bearer <token>` and `credentials: true` to `VITE_API_URL` across origins. CORS enables compliant WebViews to read responses and preflight `Authorization` headers; **CORS does not verify app identity or replace JWT authentication**, which remains strictly enforced by `auth.middleware.ts` on every protected route.

---

## 3. Environment Variable Reference

Never commit actual credentials or `.env` files. Only formats and validation constraints are listed below.

### Backend (`server/.env.example`)

| Variable | Required | Validation / Format | Default |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Recommended | `"production"`, `"staging"`, `"development"`, or `"test"` (unset/invalid fails safe to `"production"`) | `"production"` |
| `PORT` | No | Integer `1..65535` | `5000` |
| `LOG_LEVEL` | No | `"debug"`, `"info"`, `"warn"`, or `"error"` | `"info"` |
| `MONGO_URI` | **Yes** | Valid `mongodb://...` or `mongodb+srv://...` connection string (placeholders rejected in staging/prod) | — |
| `JWT_SECRET` | **Yes** | High-entropy random string; **minimum 32 characters** and non-placeholder in `staging`/`production` | — |
| `CLIENT_URL` | **Yes** | Required exact `https://` origin in `staging`/`production` (no HTTP, localhost/loopback, paths beyond `/`, `?` queries, credentials, or `#` fragments) | — |
| `VERCEL_PREVIEW_ORIGIN_PATTERN` | No | Anchored HTTPS regex matching the BodyForge Vercel preview convention (`^https://body-forge-...-vaibhav-tripathi-s-projects\.vercel\.app$`); broad/unanchored/malformed patterns are ignored | BodyForge preview regex |
| `GEMINI_API_KEY` | **Yes** | Valid Google Gemini API key (non-placeholder in `staging`/`production`) | — |
| `AI_MODEL` | No | Gemini text model name (no code-level allowlist; accepts any non-empty trimmed string) | `gemini-3.6-flash` |
| `AI_VISION_MODEL` | No | Allowlisted: `gemini-3.6-flash`, `gemini-3.8-flash`, or `gemini-3.5-flash-lite` | `gemini-3.6-flash` |
| `EMBEDDING_MODEL` | No | Embedding model ID (`768` dimensions expected by knowledge retrieval) | `text-embedding-004` |
| `RATE_LIMIT_API_MAX` | No | Integer `1..100000` per 15 min | `3000` |
| `RATE_LIMIT_AUTH_MAX` | No | Integer `1..1000` per 15 min | `20` |
| `RATE_LIMIT_ANALYTICS_MAX` | No | Integer `1..1000` per 15 min | `30` |
| `RATE_LIMIT_CONVERSATION_MAX` | No | Integer `1..1000` per 15 min | `20` |
| `CLOUDINARY_CLOUD_NAME` | Upload feature | Cloudinary cloud name (`503` on upload/delete if partial/missing) | — |
| `CLOUDINARY_API_KEY` | Upload feature | Cloudinary API key | — |
| `CLOUDINARY_API_SECRET` | Upload feature | Cloudinary API secret | — |
| `MAX_INPUT_PIXELS` | No | Integer `1_000_000..100_000_000` | `25000000` |
| `MAX_CONCURRENT_UPLOADS` | No | Integer `1..10` | `2` |

### Frontend (`client/.env.example`)

| Variable | Required | Format |
| :--- | :--- | :--- |
| `VITE_API_URL` | **Yes** in Prod/Preview | Full `https://...` backend base URL (no trailing slash, no `localhost` in production builds) |

---

## 4. Database Seeding Runbook

Seeding is idempotent (`bulkWrite` upserts on unique `name` indexes) and safe to re-run if interrupted partway through.

### Pre-Deployment Check for Existing `exercises` Collections
Before deploying onto an **already-populated** database with the new `unique: true` index on `Exercise.name`, run the read-only duplicate detection aggregation and `db.exercises.getIndexes()` verification documented in [`docs/DATABASE.md`](DATABASE.md#2-exercises-exercise-model--serversrcmodelsexercisets). Existing duplicate names can block unique index creation (`E11000`); resolve duplicates manually before syncing indexes or seeding.

### Production / Release Job (Compiled JS — No `ts-node` Needed)
Run from the `server/` directory in a one-off Render Shell / release job with production environment variables loaded:

```bash
# 1. Seed both Food (nutrition-dataset.json + indian-foods.json) and Exercise catalogs, then verify /ready checks:
npm run seed:all:prod

# Or run catalogs individually:
npm run seed:foods:prod
npm run seed:exercises:prod

# 2. Verify catalog readiness without modifying data:
npm run catalog:check:prod
```

*(Note: `seed:exercises:prod` fetches the upstream exercise JSON from GitHub with a 30s timeout, requiring outbound HTTPS access during the seeding job.)*

### Verification After Seeding
Call `GET https://<your-api-domain>/ready` and confirm:
- HTTP status is `200`
- `status` is `"ready"`
- Both `checks.catalogs.foods.available` and `checks.catalogs.exercises.available` are `true`

---

## 5. Docker Setup (Local Containerized Verification)

- [`server/Dockerfile`](../server/Dockerfile): Multi-stage `node:22-alpine` image compiling TypeScript in `builder` and running `dist/server.js` as non-root `USER node` with `npm ci --omit=dev`, zero `.env`/test files copied ([`server/.dockerignore`](../server/.dockerignore)), and a `/health` `HEALTHCHECK`.
- [`docker-compose.yml`](../docker-compose.yml): Spins up `mongo:7` (with healthcheck) + backend `api` container (Docker Compose v2.24+ recommended for optional `env_file` support when `./server/.env` is absent), running as non-root `USER node` with `read_only: true` (`/tmp` tmpfs) and `no-new-privileges`.

```bash
# Build & run locally via Docker Compose
docker compose up --build -d
# Seed the Compose MongoDB instance directly with node (avoids npm cache writes on read_only rootfs):
docker compose exec api node dist/scripts/seedAll.js
# Verify catalog status directly with node:
docker compose exec api node dist/scripts/seedAll.js --verify-only
# Verify readiness endpoint:
curl -s http://localhost:5000/ready
```

---

## 6. Production Readiness Checklist

- [ ] MongoDB Atlas network access & strong database user credentials configured (`MONGO_URI` set, not committed).
- [ ] High-entropy random `JWT_SECRET` (`>= 32` characters) set independently for Staging and Production.
- [ ] `NODE_ENV=production` set on production Render service; `CLIENT_URL` matches exact Vercel production domain.
- [ ] `GEMINI_API_KEY` set and verified; `CLOUDINARY_*` credentials set if image uploads are enabled.
- [ ] Render service built (`npm ci --include=dev && npm run build && npm prune --omit=dev`) and `/health` returns `200`.
- [ ] If upgrading an existing database, run the read-only duplicate exercise aggregation check and confirm `db.exercises.getIndexes()` has `{ name: 1 }` with `unique: true`.
- [ ] Reference catalogs seeded via `npm run seed:all:prod` and `/ready` returns `200 { status: "ready" }`.
- [ ] Vercel `Root Directory = client`, `VITE_API_URL` configured for both Production and Preview targets, and SPA deep-link refresh verified.
- [ ] GitHub Actions CI (`Backend Typecheck, Build & Tests` and `Frontend Tests & Production Build` in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) green on `main` (and on `feat/staging-gemini-flash-lite` for staging releases, enabled by PR #11).

---

## 7. Offline Support Scope & Limitations

- **API Cache Isolation**: Service Worker caching in [`client/src/config/pwaConfig.ts`](../client/src/config/pwaConfig.ts) uses `NetworkOnly` for `/api/` and excludes `/api/` from SPA `index.html` fallback.
- **Supported Offline**: Cached read views (`workouts`, `workoutSessions`, `activeWorkout`, `analytics`, `exercises`, `nutrition`, `progress`) and queueing in-progress `WorkoutSession` set updates and session completion for the authenticated user (auto-synced via `syncQueue` when back online).
- **Requires Online Connectivity**: Authentication, starting new workout sessions, workout/program CRUD, nutrition search/logging, progress entries, image uploads, and all Gemini AI endpoints.

---

## 8. Staging Architecture & Isolation

Staging must mirror production topology while remaining **strictly isolated** from production traffic, databases, credentials, and media assets.

| Layer | Staging Target | Isolation Requirements |
| :--- | :--- | :--- |
| **Frontend** | Vercel Preview / Staging project (`client/`) | `VITE_API_URL` must target **only** the staging Render backend URL; production Vite build (`tsc -b && vite build`); SPA rewrite via `client/vercel.json`; `/api/` excluded from Service Worker caching via `NetworkOnly` + `navigateFallbackDenylist`. |
| **Backend** | Dedicated Render web service (`bodyforge-ai-staging`, ID `srv-dcho3a5bedkc73fjr7gg`, `rootDir: server`) | Separate from production Blueprint `render.yaml` (`bodyforge-ai-api`); tracks `feat/staging-gemini-flash-lite`; `free` plan; `Singapore` region; **auto-deploy disabled** (manual deploy only); `NODE_ENV=staging` (user-confirmed); Node `>=20.9.0`; build `npm ci --include=dev && npm run build && npm prune --omit=dev`; start `npm start` (`node dist/server.js`); `healthCheckPath: /health`. |
| **Database** | Dedicated staging MongoDB Atlas cluster or staging database (e.g. `/bodyforge_staging`) | Separate staging database confirmed by operator; **never** share production `MONGO_URI` or seed from production dumps; must run as a **replica set** (e.g. MongoDB Atlas) because transactional nutrition routes (`POST /api/nutrition`, `POST /api/nutrition/quick-log`) use `session.withTransaction()`; seeded only explicitly via `npm run seed:all:prod`. |
| **AI (Gemini)** | Separate Gemini API key in Render Staging Env Vars | Key stays strictly server-side (zero `VITE_` prefix); verify `AI_MODEL` (no code-level allowlist; default `gemini-3.6-flash`), `AI_VISION_MODEL` (allowlisted: `gemini-3.6-flash`, `gemini-3.8-flash`, or `gemini-3.5-flash-lite`), and `EMBEDDING_MODEL` (`text-embedding-004`) against staging key before traffic. |
| **Media (Cloudinary)** | Isolated Cloudinary staging cloud/environment (or intentionally unset if upload testing is deferred) | Missing/partial `CLOUDINARY_*` fails safely with `503` on `/api/upload/*` without breaking core workout, nutrition log, or meal image analysis flows. |

In `NODE_ENV=staging`, [env.ts](../server/src/config/env.ts) enforces the same strict fail-closed validation as `production` (non-placeholder `MONGO_URI`, exact HTTPS `CLIENT_URL` without localhost/loopback, paths, queries, credentials, or fragments, `GEMINI_API_KEY`, and `JWT_SECRET` `>= 32` chars). In [app.ts](../server/src/app.ts), `staging` blocks `http://localhost:*` and `https://localhost:<port>`, allows only explicit web origins (`CLIENT_URL` and validated BodyForge preview origins — note `env.ts` supplies a default `VERCEL_PREVIEW_ORIGIN_PATTERN` anchored to BodyForge Vercel preview slugs even when unset) plus exact Capacitor native origins (`https://localhost`, `capacitor://localhost`), and does **not** implicitly trust the production Vercel origin (`https://body-forge-ai-eight.vercel.app`). Rejected origins receive no `Access-Control-Allow-Origin` header and never trigger `500` responses or stack leaks.

---

## 9. Staging Environment Variable Matrix

Never commit secrets or real connection strings. Verify presence via provider dashboards or non-printing length/status checks only.

| Variable | App | Required | Secret | Configured In | Staging Rule & Non-Secret Verification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `NODE_ENV` | Backend | **Yes** | No | Render Staging Env | Set to `staging`. Unset/unknown fails safe to `production`. Verify health & CORS block `http://localhost:5173`. |
| `PORT` | Backend | No | No | Render (`5000`) | Integer `1..65535`; confirms startup listen log (`Server running on...`). |
| `NODE_VERSION` | Backend | Platform | No | Render (`22.14.0`) | Must satisfy `>=20.9.0`; verify in Render deploy logs. |
| `LOG_LEVEL` | Backend | No | No | Render Staging Env | `info` (or `debug` temporarily in staging); never logs secrets (`logSanitizer`). |
| `MONGO_URI` | Backend | **Yes** | **Yes** | Render Staging Env | Dedicated staging `mongodb+srv://.../bodyforge_staging` URI (non-placeholder). Verify via `GET /ready` (`mongodb.connected: true`). |
| `JWT_SECRET` | Backend | **Yes** | **Yes** | Render Staging Env | Dedicated random string `>= 32` chars, distinct from production. Verify auth registration/login returns `201`/`200` and invalid tokens return `401`. |
| `CLIENT_URL` | Backend | **Yes** | No | Render Staging Env | Exact `https://...` staging/preview frontend origin (no trailing slash). Verify preflight `OPTIONS /health` returns matching `Access-Control-Allow-Origin`. |
| `VERCEL_PREVIEW_ORIGIN_PATTERN` | Backend | Conditional | No | Render Staging Env | Anchored regex matching staging Vercel preview URLs. Verify preview origin preflight succeeds and unrelated origins omit CORS headers. |
| `GEMINI_API_KEY` | Backend | **Yes** | **Yes** | Render Staging Env | Separate staging key, non-placeholder. Verify with one controlled text/vision smoke test after deploy. |
| `AI_MODEL` | Backend | No | No | Render Staging Env | No code-level allowlist; accepts any non-empty trimmed string (default `gemini-3.6-flash`). Set `gemini-3.5-flash-lite` in staging when evaluating Flash-Lite; confirm live staging key supports the selected model ID. |
| `AI_VISION_MODEL` | Backend | No | No | Render Staging Env | Allowlisted: `gemini-3.6-flash`, `gemini-3.8-flash`, or `gemini-3.5-flash-lite` (startup throws otherwise). |
| `EMBEDDING_MODEL` | Backend | No | No | Render Staging Env | Default `text-embedding-004` (`768`-dimension vector requirement). |
| `RATE_LIMIT_*` | Backend | No | No | Render Staging Env | `RATE_LIMIT_API_MAX` (`3000`), `AUTH_MAX` (`20`), `ANALYTICS_MAX` (`30`), `CONVERSATION_MAX` (`20`). |
| `CLOUDINARY_CLOUD_NAME` / `API_KEY` / `API_SECRET` | Backend | Upload feature | API Key / Secret: **Yes** | Render Staging Env | Separate staging credentials; if unset, `/api/upload/*` returns `503` cleanly. |
| `MAX_INPUT_PIXELS` / `MAX_CONCURRENT_UPLOADS` | Backend | No | No | Render Staging Env | `25000000` (`1M..100M`) and `2` (`1..10`). |
| `DOCKER_MONGO_URI` | Backend (Compose) | No | If remote | Local shell / Compose | Compose-only override (`mongodb://mongo:27017/bodyforge`). When running `docker-compose.yml` without `./server/.env`, export `JWT_SECRET`, `CLIENT_URL`, and `GEMINI_API_KEY` for default `staging` validation. |
| `VITE_API_URL` | Frontend | **Yes** | No | Vercel Preview & Staging Env | Exact `https://...` staging Render URL (no trailing slash, no `localhost`). Verify Vercel build succeeds and network calls target staging API. |

### Staging Model Configuration Example (Gemini 3.5 Flash-Lite Evaluation)

Configure the following environment variables **only on a separate staging service** (alongside isolated staging `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`, and `GEMINI_API_KEY` values — never commit real keys or credentials):

```text
NODE_ENV=staging
AI_MODEL=gemini-3.5-flash-lite
AI_VISION_MODEL=gemini-3.5-flash-lite
```

Production defaults remain unchanged (`AI_MODEL=gemini-3.6-flash` and `AI_VISION_MODEL=gemini-3.6-flash`), so production services continue using the existing defaults unless explicitly overridden.

---

## 10. Staging Database Readiness & Isolation Checklist

- **`GET /health` is liveness only** (`200 { success: true, status: "ok" }`, zero DB calls).
- **`GET /ready` is functional readiness** (`200 ready` only when MongoDB is connected **and** both `foods` and `exercises` catalogs are populated; otherwise `503 unavailable` or `503 degraded`).

1. **Pre-seed read-only check (staging DB only):** Confirm `MONGO_URI` targets the staging database, then run the read-only duplicate check and index check in `mongosh` from [`docs/DATABASE.md`](DATABASE.md#2-exercises-exercise-model--serversrcmodelsexercisets) if reusing an existing staging DB.
2. **Seed staging catalogs (compiled JS, no `ts-node`):**
   ```bash
   cd server
   npm run seed:all:prod
   ```
   *(Foods read from bundled `dist/data/*.json`; exercises fetch from `raw.githubusercontent.com/yuhonas/free-exercise-db` with a 30s timeout and idempotent `bulkWrite` upserts.)*
3. **Verify staging catalog readiness:**
   ```bash
   cd server
   npm run catalog:check:prod
   ```
   Then verify `GET https://<staging-api-domain>/ready` returns HTTP `200` with `"status": "ready"`.

---

## 11. Gemini & Cloudinary Staging Acceptance Checklist

Execute controlled acceptance tests only against an authorized staging environment (never during local static audits):

1. **Gemini Model & Quota Acceptance:** Confirm one authenticated `POST /api/conversations/:id/generate` (both JSON and `stream: true` SSE), one `POST /api/nutrition/analyze-log`, and (if enabled) one `POST /api/nutrition/analyze-meal-image` succeed with configured `AI_MODEL` / `AI_VISION_MODEL`, and inspect `EMBEDDING_MODEL` (`768`-dim) if knowledge chunks exist.
2. **Gemini Failure & Cancel Paths:** Verify empty-food-catalog `analyze-log` / `analyze-meal-image` fail fast with `503 FOOD_CATALOG_UNAVAILABLE` (zero Gemini calls), client disconnect triggers internal `499` cleanup without unhandled rejections, and provider `429`/`503`/`504` normalize without leaking keys or raw stack traces.
3. **Cloudinary Upload Privacy & Missing-Config Check:** Confirm unauthenticated `POST /api/upload/image` returns `401`; authenticated `progress`/`general`/`coach` uploads ignore client `accessType: "upload"`, upload as `"authenticated"`, return signed `https://` URLs under `bodyforge/users/{userId}/{folder}`, reject cross-user `DELETE /api/upload/image` (`403`), and return `503` cleanly when Cloudinary credentials are absent.

---

## 12. Release, Monitoring & Rollback Runbook

### Pre-Release & Go/No-Go Gates
- **Code & CI Gates:** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on both `push` and `pull_request` for `main` and `feat/staging-gemini-flash-lite` (PR #11), with PR-only concurrency cancellation (`cancel-in-progress: ${{ github.event_name == 'pull_request' }}`). Confirm `Backend Typecheck, Build & Tests` (Node `22`, `tsc --noEmit`, `npm run build`, compiled seed entrypoint checks, `npx jest --maxWorkers=2`) and `Frontend Tests & Production Build` (Node `22`, `npx jest`, Vite build) are green on the target commit before any manual deploy.

### Staging Pre-Deployment Checklist (`bodyforge-ai-staging` / `srv-dcho3a5bedkc73fjr7gg`)
*(Items requiring live Render, Atlas, or Vercel dashboard access are left unchecked until verified directly by the operator — do not assume unverified values.)*
- [x] `NODE_ENV=staging` configured *(operator-confirmed)*.
- [x] `MONGO_URI` points to a separate staging database *(operator-confirmed; never share production URI)*.
- [ ] Confirm staging MongoDB runs as a **replica set** (required for `session.withTransaction()` in `POST /api/nutrition` and `POST /api/nutrition/quick-log`).
- [ ] Confirm `bodyforge-ai-staging` tracks branch `feat/staging-gemini-flash-lite`, `rootDir` is `server`, auto-deploy remains disabled, build command is `npm ci --include=dev && npm run build && npm prune --omit=dev`, start command is `npm start`, and health check path is `/health`.
- [ ] Confirm required staging env var **names** are present (no values logged): `JWT_SECRET` (`>= 32` chars, distinct from prod), `CLIENT_URL` (exact `https://` staging frontend origin), `GEMINI_API_KEY` (separate staging key); confirm `AI_MODEL` (no code-level allowlist; defaults to `gemini-3.6-flash` and accepts any non-empty trimmed string) and `AI_VISION_MODEL` (enforced against `ALLOWED_AI_VISION_MODELS`: `gemini-3.6-flash`, `gemini-3.8-flash`, or `gemini-3.5-flash-lite`) are supported by the configured staging Gemini API key *(live API-key compatibility must be verified during staging acceptance)*.
- [ ] Confirm optional env var posture: `VERCEL_PREVIEW_ORIGIN_PATTERN` (override default only if stricter preview matching is desired), `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` (optional for boot; all three required for `/api/upload/*` or endpoints return `503`).
- [ ] Confirm GitHub Actions CI passed on the exact `feat/staging-gemini-flash-lite` commit SHA being deployed.
- [ ] If reusing an existing staging database, run the read-only duplicate exercise aggregation and `db.exercises.getIndexes()` check in [`docs/DATABASE.md`](DATABASE.md#2-exercises-exercise-model--serversrcmodelsexercisets).
- [ ] Trigger **Manual Deploy** in Render Dashboard for `bodyforge-ai-staging` (record prior healthy deploy ID/SHA for rollback).
- [ ] Post-deploy checks: `GET /health` = `200`, `GET /ready` = `200 { status: "ready" }` (run `npm run seed:all:prod` explicitly only if catalogs are empty), CORS preflight accepts staging frontend origin and omits headers for production/localhost origins, and controlled auth/workout/nutrition/offline-sync/AI smoke tests pass.

- **Staging Go/No-Go Criteria:** All required staging secrets set cleanly on Render/Vercel; `GET /health` = `200`; `GET /ready` = `200 { status: "ready" }`; staging smoke tests (auth isolation, workout/program lifecycle, offline workout & nutrition queue replay, food search/nutrition logging, SPA deep-link reload, CORS preflight, and controlled AI/upload checks) pass without `500`s or leaked secrets in logs.

### Monitoring & Alerting Requirements (Without Adding Paid Services)
- Configure external uptime checks against **both** `GET /health` (instance availability) and `GET /ready` (alert on `503 degraded`/`unavailable`).
- Retain/review Render stdout/stderr logs for `[ERROR]` spikes, `503`, `504`, `429`, and MongoDB connection failures (note: `express-rate-limit` uses in-memory `MemoryStore` per single backend instance and does not log individual `429` rejections; `UploadConcurrencyLimiter` logs `429` saturation warnings).
- **Known Limitations:** `client` `npm run lint` carries pre-existing lint errors outside CI; `server` and `client` Jest runs emit a worker force-exit notice; Docker and GitHub Actions require container/GitHub runner execution to verify at runtime; `ProgressEntry` schema does not currently persist Cloudinary image references.

### Rollback Triggers & Procedures

| Failure Scope | Trigger | Action |
| :--- | :--- | :--- |
| **Application Rollback — Backend (Render)** | Boot crash, `/health` failing, elevated `5xx` regression, or broken API contract | Trigger **Rollback to Last Healthy Deploy** in Render Dashboard where supported (one-click rollback availability and deploy-history retention can vary by Render plan). For the free-tier staging service (`bodyforge-ai-staging` / `srv-dcho3a5bedkc73fjr7gg`), manually redeploy the previous known-good commit SHA on `feat/staging-gemini-flash-lite` as the primary fallback if one-click rollback is unavailable; verify `/health` (`200`) and `/ready` (`200`); review Render logs before re-deploying. |
| **Application Rollback — Frontend (Vercel)** | Broken UI route, auth/API mismatch, runtime crash, or bad `VITE_API_URL` build | Promote previous known-good deployment in Vercel Dashboard (**Instant Rollback**); confirm Workbox `autoUpdate` + `cleanupOutdatedCaches` serves updated bundle on reload. |
| **Configuration Rollback** | Bad `CLIENT_URL`, `AI_MODEL`, `AI_VISION_MODEL`, or rate-limit env var causing startup failure or `4xx`/`5xx` | Revert the offending env var in Render or Vercel and trigger a restart / redeploy (Vercel bakes `VITE_API_URL` at build time, so changing it requires a redeploy). |
| **Database / Index Rollback (MongoDB Atlas)** | `E11000` unique index build failure or failed catalog seed | **Never blindly drop collections or delete records.** Roll back backend deploy first if schema-incompatible; inspect `db.exercises.getIndexes()` and run the read-only duplicate aggregation in `mongosh`; manually reconcile duplicate references or drop only the newly added failing index (`db.<col>.dropIndex(...)`); for incomplete/failed catalog seeding, fix connectivity/duplicates and safely re-run idempotent `npm run seed:all:prod`, then check `npm run catalog:check:prod`. |
| **External Provider Incident — Gemini / Cloudinary** | Upstream `429` quota exhaustion, `503` outage, `504` timeout spikes, or expired API credentials | **Do not roll back app code** unless a release altered model config; non-AI/non-upload features stay live; verify Gemini quota/model status or Cloudinary credentials in provider consoles, update env vars if rotated/changed, and monitor recovery via `/api/analytics/*`, `/api/nutrition/analyze-*`, `/api/conversations/*/generate`, and `/api/upload/*`. |
