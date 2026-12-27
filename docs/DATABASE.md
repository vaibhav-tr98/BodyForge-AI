# BodyForge AI — Database Documentation

BodyForge AI uses MongoDB via Mongoose for persistent storage across users, training data, nutrition records, reference catalogs, and AI caches.

---

## Reference Catalog Collections (Seeding Required)

Reference catalogs must be populated explicitly by operators when provisioning a new environment. Automatic seeding is never executed during `npm start` or container boot.

> **Environment Isolation & Replica-Set Requirement:** Staging (`bodyforge-ai-staging` / `NODE_ENV=staging`) and production must use strictly separate MongoDB databases/clusters (`MONGO_URI`); never run seed scripts, tests, or index migrations against production while operating on staging. Because transactional nutrition paths (`POST /api/nutrition` and `POST /api/nutrition/quick-log`) use `session.withTransaction()`, both staging and production MongoDB deployments must be replica-set-capable (such as MongoDB Atlas; standalone `mongod` does not support multi-document transactions).

### 1. `foods` (`Food` Model — `server/src/models/Food.ts`)

Authoritative deterministic nutrition reference database seeded from `server/src/data/nutrition-dataset.json` and `server/src/data/indian-foods.json` via `server/src/scripts/seedFoods.ts`.

| Field | Type | Notes |
| :--- | :--- | :--- |
| `name` | `String` (required, **unique**) | Canonical food description (e.g., `"Chicken, breast, grilled"`) |
| `aliases` | `String[]` | Alternative names and spelling variants searched during matching |
| `category` | `String` | Food group/category |
| `baseQuantity` | `Number` (required) | Reference amount for the base nutrient values |
| `baseUnit` | `String` (required) | Base unit (`"g"`, `"ml"`, `"piece"`, etc.) |
| `calories` | `Number` (required) | Kilocalories per `baseQuantity` |
| `protein` | `Number` (required) | Grams of protein per `baseQuantity` |
| `carbs` | `Number` (required) | Grams of carbohydrates per `baseQuantity` |
| `fat` | `Number` (required) | Grams of fat per `baseQuantity` |
| `source` | `String` (required) | Dataset provenance (`"USDA FoodData Central"`, `"MVP reference dataset"`, etc.) |
| `servings` | `{ unit, quantity, equivalent }[]` | Supported countable/household unit conversions |

**Indexes:**
- Unique index on `{ name: 1 }`
- Text index on `{ name: "text", aliases: "text" }`

**Deterministic Nutrition Invariant & Empty-Catalog Guard:**
- All calorie and macronutrient calculations for manual logging (`POST /api/nutrition`, `PATCH /api/nutrition/:id`), natural-language meal logs (`POST /api/nutrition/analyze-log`), and meal photo analysis (`POST /api/nutrition/analyze-meal-image`) are computed deterministically from `Food` records by `FoodService.calculateMacros`.
- When MongoDB is connected and the `foods` collection is empty (`catalogReadinessService.isFoodCatalogAvailable() === false`), `analyzeLog`, `analyzeMealImage`, and `calculateMacros` fail fast with HTTP `503` (`FOOD_CATALOG_UNAVAILABLE`) **before** invoking Gemini, preventing wasted AI quota and returning actionable feedback.

---

### 2. `exercises` (`Exercise` Model — `server/src/models/Exercise.ts`)

Reference exercise library consumed by `/api/exercises`, workout recommendations (`workoutRecommendationService`), and AI fitness context.

| Field | Type | Notes |
| :--- | :--- | :--- |
| `name` | `String` (required, **unique**) | Canonical exercise name (`1–200` chars) |
| `category` | `String` | Source category (e.g., `"strength"`, `"cardio"`, `"stretching"`, `"plyometrics"`) |
| `equipment` | `String` | Required equipment |
| `primaryMuscles` | `String[]` | Preserved source primary muscles |
| `secondaryMuscles` | `String[]` | Preserved source secondary muscles |
| `activityType` | `"strength" \| "cardio" \| "mobility" \| "conditioning"` | Normalized activity classification (defaults to `"strength"` for existing/strength records; future cardio/mobility records use `"cardio"`, `"mobility"`, or `"conditioning"`) |
| `bodyParts` | `BodyPartGroup[]` | Normalized broad regions (`"chest"`, `"back"`, `"shoulders"`, `"arms"`, `"legs"`, `"core"`, `"full_body"`) derived deterministically without duplicating records |
| `targetMuscles` | `TargetMuscleGroup[]` | Normalized specific anatomical targets (`"quadriceps"`, `"hamstrings"`, `"glutes"`, `"calves"`, `"adductors"`, `"abductors"`, `"chest"`, `"lats"`, `"middle_back"`, `"lower_back"`, `"traps"`, `"shoulders"`, `"neck"`, `"biceps"`, `"triceps"`, `"forearms"`, `"abdominals"`) |
| `difficulty` | `"beginner" \| "intermediate" \| "advanced"` | Normalized difficulty tier |
| `instructions` | `String[]` | Step-by-step form guidance |

**Indexes:**
- Unique index on `{ name: 1 }`
- Text index on `{ name: "text" }`
- Filter indexes on `{ primaryMuscles: 1 }`, `{ activityType: 1 }`, `{ bodyParts: 1 }`, `{ targetMuscles: 1 }`, `{ equipment: 1 }`, `{ difficulty: 1 }`

**Normalized Exercise Taxonomy & Seed Idempotency:**
- `server/src/utils/exerciseTaxonomy.ts` is the single source of truth mapping raw `primaryMuscles`, `secondaryMuscles`, and `category` values into normalized `activityType`, `bodyParts`, and `targetMuscles` arrays.
- `server/src/scripts/seedExercises.ts` preserves all raw source fields, skips unrecognized muscle names safely without failing validation, and deterministically computes normalized taxonomy fields before running idempotent `bulkWrite` upserts keyed by canonical `name`.
- Existing pre-migration documents lacking `bodyParts` or `targetMuscles` remain queryable via repository fallback filters and default to `activityType: "strength"`.
- Future cardio, mobility, and conditioning entries populate `activityType` (`"cardio"`, `"mobility"`, or `"conditioning"`) using the same schema without redesigning the `exercises` collection.

**Existing Database Migration Safety (`unique: true` on `Exercise.name`):**
- **Important:** A Mongoose `unique: true` schema declaration is **not** a database migration strategy. If an existing `exercises` collection already contains duplicate names (including case-only or whitespace variants), MongoDB will fail unique index creation (`E11000 duplicate key error`), leaving duplicate records unguarded or rejecting writes. Note also that MongoDB's default `{ name: 1 }` index is **case-sensitive**, whereas incoming seed deduplication normalizes whitespace and lowercases keys (`seedExercises.ts`) and workout recommendations match exercise names case-insensitively.
- **Step 1 — Read-only duplicate detection before deploying/syncing indexes:** Run this read-only check in `mongosh` against the target database:
  ```javascript
  // Read-only aggregation detecting exact, case-only, and trimmed duplicates
  db.exercises.aggregate([
    {
      $project: {
        name: 1,
        normalizedKey: { $toLower: { $trim: { input: "$name" } } }
      }
    },
    {
      $group: {
        _id: "$normalizedKey",
        count: { $sum: 1 },
        ids: { $push: "$_id" },
        variants: { $push: "$name" }
      }
    },
    { $match: { count: { $gt: 1 } } },
    { $sort: { count: -1, _id: 1 } }
  ]);
  ```
  *(To also detect internal multi-space or tab variants in read-only `mongosh`, inspect cursor groups keyed by `doc.name.trim().replace(/\s+/g, " ").toLowerCase()`.)*
- **Step 2 — Manual operator review & remediation:** Never blindly auto-delete duplicate exercises. If duplicates appear, inspect which canonical name is referenced by existing `workouts` / `workoutSessions` documents, update references or rename/merge records deliberately, and re-run the read-only check until zero duplicate groups remain.
- **Step 3 — Verify the unique index:** Confirm `{ name: 1 }` exists with `unique: true`:
  ```javascript
  db.exercises.getIndexes();
  ```
  If missing after resolving duplicates, build it cleanly: `db.exercises.createIndex({ name: 1 }, { unique: true })`.

---

## Seeding Commands & Readiness Diagnostics

All seed scripts use idempotent batched `bulkWrite(..., { ordered: false })` upserts keyed by unique `name`, validate records before writing, and exit non-zero on partial/total failure:

| Mode | Command (`cd server`) | Runtime Requirements |
| :--- | :--- | :--- |
| Production — Seed all & verify | `npm run seed:all:prod` | Compiled `dist/` + Node only (`node dist/scripts/seedAll.js`) |
| Production — Foods only | `npm run seed:foods:prod` | Compiled `dist/` + Node only (`node dist/scripts/seedFoods.js`) |
| Production — Exercises only | `npm run seed:exercises:prod` | Compiled `dist/` + Node only (`node dist/scripts/seedExercises.js`) |
| Production — Verify readiness | `npm run catalog:check:prod` | Compiled `dist/` + Node only (`node dist/scripts/seedAll.js --verify-only`) |
| Development — Seed all & verify | `npm run seed:all` | `ts-node` devDependency |
| Development — Foods / Exercises | `npm run seed:foods` / `npm run seed:exercises` | `ts-node` devDependency |
| Production — Activities only | `npm run seed:activities:prod` | Compiled `dist/` + Node only (`node dist/scripts/seedActivities.js`) |
| Development — Activities | `npm run seed:activities` | `ts-node` devDependency |

`GET /ready` reports live MongoDB connectivity plus cached (`60s` when ready, `5s` when degraded) `foods` and `exercises` availability without sensitive connection details.

### Activity Catalogue (`activitydefinitions` — `ActivityDefinition` Model — `server/src/models/ActivityDefinition.ts`)

Stores the canonical **18 non-strength activities** (12 cardio, 3 mobility, 3 conditioning) defined centrally in [`server/src/data/activityCatalog.ts`](../server/src/data/activityCatalog.ts). Kept separate from the strength `exercises` collection so non-strength tracking capabilities do not overload strength fields (`primaryMuscles`, `secondaryMuscles`, `equipment`, `difficulty`) or workout set schemas.

- **Key Fields:** `slug` (unique, lowercase kebab-case `^[a-z0-9]+(?:-[a-z0-9]+)*$`), `name`, `description`, `activityType` (`cardio` | `mobility` | `conditioning`), optional `category`, `isActive` (default `true`), `trackingProfile` (`continuous_cardio` | `interval_cardio` | `timed_mobility` | `round_based_conditioning`), non-empty unique `supportedMetrics` capability list (`duration`, `distance`, `steps`, `pace`, `speed`, `cadence`, `elevation`, `intervals`, `rounds`, `work_duration`, `rest_duration`, `heart_rate`, `perceived_exertion`), `inputMode` (`manual` | `device_optional`), `timestamps: true`.
- **Indexes:** Unique index on `slug`, compound filter index `{ isActive: 1, activityType: 1, trackingProfile: 1, name: 1, slug: 1 }`, `{ activityType: 1, name: 1 }`, `{ trackingProfile: 1, name: 1 }`, text index `{ name: "text", description: "text" }`.
- **Seed Strategy:** [`server/src/scripts/seedActivities.ts`](../server/src/scripts/seedActivities.ts) performs idempotent `bulkWrite` upserts keyed by stable `slug`, updating managed catalogue fields exclusively via `$set` without creating duplicates or overwriting unrelated fields, and supports `--verify-only` to check missing/drifted entries without writing. Existing `seedExercises.ts` and `seedAll.ts` remain separate and unmodified.
- **Session References:** Non-strength `activitysessions` records store an immutable `activitySlug` and `activityDefinitionId` reference without mutating the strength `WorkoutSession` schema. Actual sensor collection remains out of scope.

---

## User & Vision Collections

### 3. `nutritionentries` (`NutritionEntry` Model — `server/src/models/NutritionEntry.ts`)

Stores user-confirmed daily food logs (`{ user: 1, date: -1 }` index). `POST /api/nutrition/analyze-meal-image` never auto-persists entries; logs are written only on explicit user confirmation via `POST /api/nutrition`.

### 4. `aianalysiscaches` (`AIAnalysisCache` Model — `server/src/models/AIAnalysisCache.ts`)

Stores tenant-isolated cached AI responses (`{ userId: 1, date: 1, type: 1, inputHash: 1 }` unique index, `{ expiresAt: 1 }` TTL index with `expireAfterSeconds: 0`). Raw uploaded images and secrets are never persisted.

### 5. `activitysessions` (`ActivitySession` Model — `server/src/models/ActivitySession.ts`)

Stores authenticated non-strength cardio, mobility, and conditioning sessions separately from strength `WorkoutSession` documents and immutable `ActivityDefinition` catalogue templates.

- **Ownership & Immutable Snapshots:** `userId` (`ObjectId` ref `User`), `activityDefinitionId` (`ObjectId` ref `ActivityDefinition`), `activitySlug`, `activityName`, `activityType`, `trackingProfile`, `entryMode` (`live` | `manual_log`), and `recordingSource` (`manual` only in this phase — extension point for future trusted sensor/health adapters without storing raw GPS points or high-frequency time-series telemetry). Snapshots remain unchanged if the catalogue definition is later renamed or deactivated.
- **Lifecycle & Timestamps:** `status` (`in_progress` | `completed` | `abandoned`), `startedAt`, `completedAt`, `abandonedAt`, `durationSeconds` (authoritative top-level positive integer `1`–`86400` required when `completed`, `null` when `in_progress`/`abandoned`), optional `notes` (`maxlength: 1000`), `timestamps: true`. Live transitions enforce atomic status predicates (`{ _id, userId, status: "in_progress" }`) and pause/resume is not supported.
- **Validated Metrics & Nested Intervals/Rounds:** Strict subdocument schemas reject unvalidated keys. Optional stored measurements (`distanceMeters`, `steps`, `elevationGainMeters`, `averageCadencePerMinute`, `averageHeartRateBpm`, `maximumHeartRateBpm >= averageHeartRateBpm`, integer `perceivedExertion` `1`–`10`) are validated against the referenced definition's `supportedMetrics`. Structured `intervals[]` and `rounds[]` (max 100 items, consecutive `sequence` `1..N`) store raw per-bout records without duplicating aggregate totals; `averageSpeedMetersPerSecond`, `averagePaceSecondsPerKm`, and interval/round sums are derived cleanly in DTO responses.
- **Compound Indexes (Non-Overlapping Review):**
  - `{ userId: 1, startedAt: -1 }` — default descending user history and date-range pagination (`from`/`to`) without needing `status` or activity filters.
  - `{ userId: 1, status: 1, startedAt: -1 }` — status-filtered user history (`in_progress`/`completed`/`abandoned`).
  - `{ userId: 1, activitySlug: 1, startedAt: -1 }` — per-activity user history (`walking`, `sprint-intervals`, etc.).
  - `{ userId: 1, activityType: 1, startedAt: -1 }` — modality-filtered user history (`cardio`, `mobility`, `conditioning`).
  Each index diverges cleanly on its second field (`startedAt` vs `status` vs `activitySlug` vs `activityType`), avoiding left-prefix redundancy.

### 6. `mealtemplates` (`MealTemplate` Model — `server/src/models/MealTemplate.ts`)

Stores user-owned reusable meal templates without duplicating `Food` catalog items or storing redundant calculated macro totals.

- **Key Fields:** `user` (`ObjectId` ref `User`), `name` (`1`–`100` chars), `category` (`breakfast` | `lunch` | `dinner` | `snack` | `pre_workout` | `post_workout` | `other`), `isFavorite` (`boolean`, default `false` — no separate favorites collection), `items[]` (`1`–`30` strict subdocuments: `foodId` ref `Food`, `foodNameSnapshot` display fallback, positive finite `quantity` `<= 10000`, `unit` `1`–`20` chars), `timestamps: true`.
- **Indexes:**
  - `{ user: 1, isFavorite: -1, updatedAt: -1 }` — default template listing and Favorites filter/sort.
  - `{ user: 1, category: 1, updatedAt: -1 }` — category-filtered user templates.
- **NutritionEntry Backward-Compatible Extensions:** `NutritionEntry` adds optional `foodId` (ref `Food`), `mealGroupId` (`<= 64` chars), and `mealCategory` so quick-logged meals group cleanly for `recent-meals` while leaving historical documents valid and immutable.

### 7. `IdempotencyRecord` & Client IndexedDB Stores (M4.3 Offline-First Nutrition)

No MongoDB schema migration is required for M4.3; existing `Food`, `NutritionEntry`, `MealTemplate`, and `IdempotencyRecord` collections are reused directly:

- **MongoDB `idempotencyrecords` (`server/src/models/IdempotencyRecord.ts`):** Reused via [`server/src/utils/idempotency.ts`](../server/src/utils/idempotency.ts) with unique compound index `{ user: 1, key: 1 }`, TTL index `{ expiresAt: 1 }` (`expireAfterSeconds: 0`, 7-day retention), and optional `ownerToken` for optimistic ownership fencing (leaving legacy rows and `idempotency.middleware.ts` backwards-compatible).
  - Key namespaces: `nutrition-entry:<clientRequestId>` (`POST /api/nutrition`) and `meal-log:<clientRequestId>` (`POST /api/nutrition/quick-log`).
  - Fencing & transactions: `requestHash` is verified **before** replay or expired-lease reclaim; CAS reclaim (`findOneAndUpdate`) assigns a fresh `ownerToken` without altering `requestHash`; completion (`updateOne` inside `session.withTransaction()`) requires `{ _id, user, key, status: "in_progress", ownerToken }` and throws `409 IDEMPOTENCY_LEASE_LOST` on miss so all writes roll back; release (`deleteOne`) requires the same `ownerToken` and is skipped on `UnknownTransactionCommitResult`.
  - Replica-set tests: `mealTemplate.routes.test.ts` and `nutritionOfflineSync.routes.test.ts` run against ephemeral `MongoMemoryReplSet` instances (`mongodb-memory-server`) and call `.init()` on all models before concurrent/transactional tests.
- **Client IndexedDB — Nutrition Outbox (`bodyforge:nutrition-outbox:v1:<userId>`):** Versioned per-user document (`{ version: 1, userId, records: NutritionOutboxRecord[] }`). All mutations and claim steps are serialized per `userId` via `withOutboxWriteLock`. Records store `id`, `userId`, `schemaVersion`, `operation` (`create_entry` | `quick_log_meal`), `clientRequestId`, `createdAt`, intended `date` (`YYYY-MM-DD`), `timezone`, `status` (`queued` | `syncing` | `retry_wait` | `needs_review` | `synced`), `attemptCount`, `lastAttemptAt`, `nextRetryAt`, `leaseOwner`, `leaseExpiresAt`, `lastErrorCode`, `lastErrorMessage`, `conflicts[]`, `syncedAt`, `serverMealGroupId`, `serverEntryIds[]`, and typed `payload`. Zero authentication secrets or JWTs are persisted.
  - Cleanup policy: `synced` records older than `24h` or beyond `50` completed items are pruned; `queued`, `syncing`, `retry_wait`, and `needs_review` records are never auto-deleted.
- **Client IndexedDB — Nutrition Offline Cache (`bodyforge:nutrition-cache:v1:<userId>`):** Versioned per-user read cache (`foods[]` capped at `100`, `templates[]` capped at `50`, `recentMeals[]` capped at `20`, `days{}` capped at `7` most-recently-accessed dates). Writes are serialized per `userId` via `withCacheWriteLock`.
- **Workout Queue Separation:** `client/src/lib/syncQueue.ts` continues storing workout session mutations separately and is untouched by nutrition outbox operations.
