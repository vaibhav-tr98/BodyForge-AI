# BodyForge AI

BodyForge AI is a production-grade, AI-powered fitness application built on the MERN stack. It combines deterministic fitness and nutrition calculations with Google Gemini AI to deliver personalized workout recommendations, nutrition insights, meal analysis, and progressive training analytics.

## Core Features

- **Profile & Personalization**: Grounded in deterministic metrics (Age, Gender, Activity Level, Goals).
- **Nutrition Target & Macro Engine**: Calculates Mifflin-St Jeor BMR, TDEE, and personalized macronutrient targets, backed by a deterministic `Food` catalog (`nutrition-dataset.json` + `indian-foods.json`).
- **Workout Tracking & Generation**: Track exercises from the `Exercise` catalog, build routines, and generate custom workouts via AI.
- **Progress Tracking & Training Readiness**: Analyze weight/body measurements and evaluate muscle-group recovery.
- **Multimodal AI Vision & Coaching**: Authenticated `POST /api/nutrition/analyze-meal-image`, `POST /api/nutrition/analyze-log`, and `POST /api/conversations/:id/generate` SSE streaming copilot with fail-closed security, sanitization, rate limiting, and deadline/cancellation propagation.

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS 4, React Router, React Query, React Hook Form, Zod (deployed on **Vercel**).
- **Backend**: Node.js (`>=20.9.0`), Express 5, TypeScript, Mongoose, Zod (deployed on **Render** or container).
- **Database**: MongoDB Atlas (`foods` and `exercises` reference catalogs + user/workout/nutrition/cache collections).
- **AI Provider**: Google Gemini (`@google/genai`).

---

## Local Development

### Prerequisites

- Node.js `>=20.9.0` (Node 22 LTS recommended)
- MongoDB connection string (`MONGO_URI`)
- Google Gemini API key (`GEMINI_API_KEY`)
- Optional for image uploads: Cloudinary credentials (`CLOUDINARY_*`)

### Backend Setup

```bash
cd server
npm install
# Copy server/.env.example to server/.env and fill in values
npm run dev
```

Seed the local reference catalogs (run manually when initializing a fresh database):

```bash
cd server
npm run seed:all
npm run catalog:check
```

### Frontend Setup

```bash
cd client
npm install
# Copy client/.env.example to client/.env
npm run dev
```

---

## Health & Readiness Endpoints

- `GET /health` — lightweight **liveness** probe (`200 { success: true, status: "ok" }`, zero DB queries). Used for Render `healthCheckPath` and container liveness checks.
- `GET /ready` — **readiness** probe checking MongoDB connectivity and cached reference catalog availability (`foods`, `exercises`). Returns `200` (`status: "ready"`) when healthy, or `503` (`status: "unavailable"` if DB is disconnected, `status: "degraded"` with `missingCatalogs` and remediation guidance if reference catalogs are empty).

---

## Build, Verification & Production Seeding

```bash
# Backend type-check, build, and tests
cd server
npx tsc --noEmit
npm run build
npm test

# Production reference-catalog seeding (uses compiled dist/ JS, no ts-node required)
cd server
npm run seed:all:prod
npm run catalog:check:prod

# Frontend tests and production build
cd client
npx jest
VITE_API_URL=https://your-backend-api.onrender.com npm run build
```

> **Note:** Automatic database seeding does **not** run during server startup or deployment builds. Operators run seeding explicitly during initial environment setup or controlled release jobs.

---

## Offline & PWA Behavior

- **Service Worker Isolation**: Static frontend assets are precached by Workbox (`cleanupOutdatedCaches: true`), while all `/api/` requests are configured as `NetworkOnly` and excluded from SPA navigation fallback (`denylist: [/^\/api\//]`).
- **Supported Offline Features**:
  - Viewing previously loaded allowlisted domain data persisted in IndexedDB (`workouts`, `workoutSessions`, `workoutSession`, `activeWorkout`, `analytics`, `exercises`, `nutrition`, `progress`) when a valid local token exists.
  - Logging set updates and completing an already-started `WorkoutSession` while offline; operations queue in IndexedDB under the authenticated user's ID (`bodyforge-mutation-queue`) with optimistic concurrency (`expectedUpdatedAt`) and `Idempotency-Key` protection, then replay automatically on reconnect.
  - Logging out or receiving `401`/`403`/`404` clears React Query memory cache, persisted IndexedDB cache, and the outgoing user's queued mutations.
- **Unsupported Offline Workflows** *(require online connectivity)*:
  - Registration, login, and profile updates.
  - Starting new workout sessions, creating/editing/deleting workouts or programs.
  - Food catalog search, manual/AI meal logging, meal photo recognition, progress logging, image uploads, and AI coaching/analysis.

---

## Security & Deployment Documentation

For detailed Render, Vercel, Docker, environment variable, seeding, and go-live instructions, see:

- **[Deployment & Production Readiness Guide](docs/DEPLOYMENT.md)**
- **[Database & Catalog Architecture](docs/DATABASE.md)**
- **[System Architecture](docs/ARCHITECTURE.md)**
- **[API Reference](docs/API.md)**
