# BodyForge AI — Deployment & Production Readiness Guide

This guide covers deploying BodyForge AI cleanly across **Render** (Backend API), **Vercel** (Frontend SPA/PWA), and optional **Docker Compose** environments, together with environment variable contracts, database seeding, and pre-launch checks.

---

## 1. Backend Deployment (Render)

Repository blueprint: [`render.yaml`](../render.yaml)

| Setting | Value |
| :--- | :--- |
| **Root Directory** | `server` |
| **Runtime** | Node.js `>=20.9.0` (Node `22.14.0` configured in `render.yaml`) |
| **Build Command** | `npm ci --include=dev && npm run build && npm prune --omit=dev` |
| **Start Command** | `npm start` (`node dist/server.js`) |
| **Health Check Path** | `/health` (liveness probe — stays `200` during initial catalog seeding) |

### Why `--include=dev` then `npm prune --omit=dev`?
When `NODE_ENV=production` is set in Render's environment, a plain `npm ci` skips TypeScript (`tsc`) and `@types/*` needed by `npm run build`. Including devDependencies for the build step and pruning afterwards keeps compilation reliable and runtime image size small. Notice `npm run build` (`tsc` with `resolveJsonModule: true`) also copies `dist/data/*.json` and compiles `dist/scripts/*.js`, so production seeding commands run with pure Node (`npm run seed:all:prod`) without requiring `ts-node`.

### Backend Health vs Readiness
- **`GET /health` (Liveness):** Lightweight (`200 { success: true, status: "ok" }`), zero DB calls.
- **`GET /ready` (Readiness):** Checks MongoDB connectivity and cached reference catalog availability (`foods`, `exercises`). Returns:
  - `200` (`status: "ready"`) when connected and both catalogs are populated.
  - `503` (`status: "degraded"`) when MongoDB is connected but catalogs are empty (includes `missingCatalogs` and remediation command).
  - `503` (`status: "unavailable"`) when MongoDB is disconnected.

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
| `CLIENT_URL` | **Yes** | HTTPS frontend origin without trailing slash (e.g. `https://bodyforge.vercel.app`) | — |
| `VERCEL_PREVIEW_ORIGIN_PATTERN` | No | Anchored regex string for trusted Vercel preview origins | BodyForge preview regex |
| `GEMINI_API_KEY` | **Yes** | Valid Google Gemini API key (non-placeholder in `staging`/`production`) | — |
| `AI_MODEL` | No | Gemini text model name | `gemini-3.6-flash` |
| `AI_VISION_MODEL` | No | Allowlisted: `gemini-3.6-flash` or `gemini-3.8-flash` | `gemini-3.6-flash` |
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
- [ ] GitHub Actions CI (`Backend Typecheck, Build & Tests` and `Frontend Tests & Production Build`) green on `main`.

---

## 7. Offline Support Scope & Limitations

- **API Cache Isolation**: Service Worker caching in [`client/src/config/pwaConfig.ts`](../client/src/config/pwaConfig.ts) uses `NetworkOnly` for `/api/` and excludes `/api/` from SPA `index.html` fallback.
- **Supported Offline**: Cached read views (`workouts`, `workoutSessions`, `activeWorkout`, `analytics`, `exercises`, `nutrition`, `progress`) and queueing in-progress `WorkoutSession` set updates and session completion for the authenticated user (auto-synced via `syncQueue` when back online).
- **Requires Online Connectivity**: Authentication, starting new workout sessions, workout/program CRUD, nutrition search/logging, progress entries, image uploads, and all Gemini AI endpoints.
