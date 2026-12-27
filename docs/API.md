# BodyForge AI — API Documentation

All API routes are mounted under `/api`. Protected endpoints require an `Authorization: Bearer <jwt>` header verified by the `authenticate` middleware, which attaches `req.authenticatedUserId`. Client-supplied user IDs, model names, or prompts are never trusted.

---

## Nutrition & Meal Image Recognition (`/api/nutrition`)

> [!IMPORTANT]
> **Approximate Estimates Only:** Image-derived food identifications and portion estimates are approximate and are **never** auto-logged. Calories and macronutrients are calculated deterministically on the server from the `Food` database (`FoodService.calculateMacros`), and users must review, adjust, and explicitly confirm items before creating a nutrition entry.

### 1. Analyze Meal Photo

`POST /api/nutrition/analyze-meal-image`

Analyzes a single uploaded meal photo using the shared `VisionService` (`FOOD_RECOGNITION_TASK`, `gemini-3.6-flash` by default), matches visually recognized foods against the `Food` database, and returns deterministic macro previews without saving anything to the user's nutrition log or uploading the image to external storage.

#### Middleware & Limits
1. `authenticate` — Requires valid JWT; derives tenant identity solely from `req.authenticatedUserId`.
2. `uploadLimiter` — 30 requests / 15 minutes per user (`429 ERR_RATE_LIMITED`).
3. `nutritionNlpLimiter` — 20 requests / 1 hour per user (`429 ERR_RATE_LIMITED`).
4. `uploadConcurrencyLimiter` — Caps concurrent in-flight image uploads to `MAX_CONCURRENT_UPLOADS` (default `2`), returning `429` with `Retry-After: 2` when saturated.
5. `uploadSingleImage` — Multer `memoryStorage` accepting single file field `image` up to `10 MB` (`jpeg`, `png`, `webp`).
6. `handleImageSanitization` — Re-encodes via Sharp (strips EXIF/metadata, auto-rotates, resizes to max `1920px`, enforces `MAX_INPUT_PIXELS` decompression-bomb guard) and validates buffer signatures (`validateSanitizedImage`).

#### Request
- **Content-Type:** `multipart/form-data`
- **Form field:** `image` (required, single binary image file: JPEG, PNG, or WebP)
- **Cancellation:** HTTP client disconnects abort the request via `AbortController` linked to `res.on("close")` and propagate `AbortSignal` to `VisionService`.

#### Response (`200 OK`)

```json
{
  "success": true,
  "data": {
    "status": "matched",
    "imageAssessment": {
      "status": "suitable",
      "isFoodImage": true,
      "isAmbiguous": false,
      "isObscured": false,
      "overallConfidence": "high",
      "notes": "Single grilled chicken breast portion on a ceramic plate.",
      "uncertaintyReasons": []
    },
    "proposals": [
      {
        "id": "meal-item-0",
        "extractedFood": "grilled chicken breast",
        "description": "Sliced grilled boneless skinless chicken breast",
        "preparationMethod": "grilled",
        "isMixedDish": false,
        "visibleIngredients": ["chicken breast"],
        "quantity": 150,
        "unit": "g",
        "estimatedGrams": 150,
        "portionConfidence": "medium",
        "recognitionConfidence": "high",
        "uncertaintyIndicators": ["Exact cooked thickness estimated visually"],
        "portionStatus": "estimated",
        "candidates": [
          {
            "food": {
              "_id": "66b1f8b1234567890abcdef1",
              "name": "Chicken, breast, grilled",
              "baseQuantity": 100,
              "baseUnit": "g",
              "servings": [],
              "perBaseNutrition": {
                "calories": 165,
                "protein": 31,
                "carbs": 0,
                "fat": 3.6
              }
            },
            "matchScore": 950,
            "matchConfidence": "high",
            "effectiveQuantity": 150,
            "effectiveUnit": "g",
            "preview": {
              "calories": 248,
              "protein": 46.5,
              "carbs": 0,
              "fat": 5.4
            }
          }
        ],
        "selectedCandidateId": "66b1f8b1234567890abcdef1",
        "requiresReview": false,
        "status": "matched"
      }
    ],
    "summary": {
      "totalCalories": 248,
      "totalProtein": 47,
      "totalCarbs": 0,
      "totalFat": 5,
      "confirmedTotals": {
        "calories": 248,
        "protein": 47,
        "carbs": 0,
        "fat": 5
      },
      "estimatedTotals": {
        "calories": 0,
        "protein": 0,
        "carbs": 0,
        "fat": 0
      },
      "itemCount": 1,
      "matchedCount": 1,
      "confirmedCount": 1,
      "estimatedCount": 0,
      "unresolvedCount": 0,
      "reviewRequiredCount": 0,
      "isPartial": false
    },
    "disclaimer": "Image-derived food identifications and portion estimates are approximate. Nutrition values are calculated deterministically from the food database—please review and adjust items and quantities before logging.",
    "metadata": {
      "taskId": "food-image-recognition",
      "taskVersion": "1.0.0",
      "modelName": "gemini-3.6-flash",
      "cached": false,
      "latencyMs": 842
    }
  }
}
```

#### Overall & Item Status Semantics
- **Top-level `status`:** `"matched"` | `"needs_review"` | `"ambiguous"` | `"no_food"` | `"unsuitable"`.
- **Proposal `status`:**
  - `"matched"`: Clear best database match (`selectedCandidateId` pre-selected).
  - `"ambiguous"`: Multiple plausible database entries or weak/low-confidence match; `selectedCandidateId` is ALWAYS `null` so the client requires explicit user selection instead of silently guessing, and excluded from confirmed/estimated totals.
  - `"not_found"`: No plausible database candidate met the minimum score threshold; `selectedCandidateId` is `null` and the UI guides the user to search/pick a food manually.
- **`portionStatus`:** `"estimated"` | `"uncertain"` | `"unavailable"`. When `quantity` and `estimatedGrams` cannot be supported visually, they are returned as `null`, `preview` is `null`, and `requiresReview` is `true` (UI leaves quantity blank until explicitly entered).

#### Error Responses

| HTTP Status | Meaning / Trigger |
| :--- | :--- |
| `400 Bad Request` | Missing `image` file, wrong field name, unsupported MIME type (`>10MB` or non-image), corrupt buffer, Sharp failure, or failed `validateSanitizedImage` magic-byte check |
| `401 Unauthorized` | Missing, expired, or invalid JWT / missing authenticated user ID |
| `422 Unprocessable Entity` | Image blocked by safety/content filters (`VisionSafetyBlockedError`) |
| `429 Too Many Requests` | Exceeded `uploadLimiter` / `nutritionNlpLimiter` (`ERR_RATE_LIMITED`) or concurrent upload ceiling (`Retry-After: 2`) |
| `502 Bad Gateway` | Malformed JSON or strict Zod schema rejection from the vision provider (e.g., forbidden model-supplied macro fields) |
| `503 Service Unavailable` | Missing/unconfigured AI provider or upstream quota exhaustion (`VisionQuotaExceededError`) |
| `504 Gateway Timeout` | Vision provider timeout (`VisionTimeoutError`) |

---

### 2. Related Nutrition & Upload Endpoints Used in the Flow

- **`GET /api/nutrition/foods/search?q=<query>`**: Searches the `Food` database (`q` trimmed, max `120` chars, single string) so users can swap matched candidates or fill `"not_found"` items manually before logging.
- **`POST /api/nutrition`**: Persists a single confirmed food entry into `NutritionEntry` after explicit user review (`{ date, foodName, quantity, unit }`; `foodName` 1–200 chars; client-supplied macros or user IDs are stripped by Zod and recomputed deterministically via `FoodService.calculateMacros`).
- **`POST /api/nutrition/analyze-log`**: Parses natural-language meal text and proposes deterministic database-backed entries without auto-saving.
- **`POST /api/upload/image`** & **`DELETE /api/upload/image?publicId=...`**: Authenticated Cloudinary media upload/deletion for user profile avatars and progress photos (not used for transient meal photo analysis).

---

## Exercise Library & Normalized Taxonomy (`/api/exercises`)

Public read-only endpoints backed by `ExerciseRepository` and the centralized taxonomy module (`server/src/utils/exerciseTaxonomy.ts`).

### 1. Search & Filter Exercises

`GET /api/exercises`

Supports searching and filtering by broad body-part region, one or more specific anatomical target muscles, activity classification, legacy `muscle` parameter, equipment, difficulty, and pagination without duplicating exercise records.

#### Body-Part Groups vs. Target Muscle Groups
- **`bodyPart` (broad training regions):** `chest`, `back`, `shoulders`, `arms`, `legs`, `core`, `full_body`. Use this for high-level split or selector filtering (e.g., `bodyPart=legs` matches all leg-region movements across quadriceps, hamstrings, glutes, calves, adductors, and abductors).
- **`targetMuscles` (specific anatomical muscles):** `chest`, `lats`, `middle_back`, `lower_back`, `traps`, `shoulders`, `neck`, `biceps`, `triceps`, `forearms`, `quadriceps`, `hamstrings`, `glutes`, `calves`, `adductors`, `abductors`, `abdominals`. Multiple muscles use **OR** semantics (e.g., `targetMuscles=quadriceps,hamstrings` returns exercises targeting either muscle), combined via **AND** with other active query parameters such as `bodyPart`, `activityType`, `equipment`, `difficulty`, and `q`.
- **Compound exercises:** Multi-joint exercises belong to every applicable `bodyParts` and `targetMuscles` value on a single canonical `Exercise` document (for example, `Barbell Bench Press` belongs to `["chest", "shoulders", "arms"]`).

#### Query Parameters

| Parameter | Type | Validation / Behavior |
| :--- | :--- | :--- |
| `q` | `string` | Optional full-text search against exercise `name` (max `100` chars; sorted by text relevance when present) |
| `bodyPart` | `BodyPartGroup` | Optional (`chest`, `back`, `shoulders`, `arms`, `legs`, `core`, `full_body`); blank `""` is treated as unset; invalid values return `400` |
| `targetMuscles` | `string \| string[]` | Optional comma-separated list (`quadriceps,hamstrings`) or repeated params (`?targetMuscles=quadriceps&targetMuscles=hamstrings`, max `20` entries, **OR** semantics); invalid muscles return `400` |
| `activityType` | `ActivityType` | Optional (`strength`, `cardio`, `mobility`, `conditioning`); `strength` matches both explicit `strength` records and legacy records missing `activityType`; invalid values return `400` |
| `muscle` | `string` | **Legacy compatibility:** broad values (`legs`, `back`, `arms`, `core`, `full_body`, `chest`, `shoulders`) resolve to normalized `bodyParts` (including pre-migration fallback); specific values (`biceps`, `abdominals`, `quadriceps`, `middle back`, etc.) resolve to `targetMuscles` + raw fallback |
| `equipment` | `string` | Optional exact equipment filter (max `50` chars) |
| `difficulty` | `string` | Optional `"beginner"`, `"intermediate"`, or `"advanced"` |
| `page` | `integer` | Page number `>= 1` (default `1`) |
| `limit` | `integer` | Page size `1..1000` (default `20`) |

#### Example Requests
- `GET /api/exercises?bodyPart=legs` — returns all leg-group exercises (`quadriceps`, `hamstrings`, `glutes`, `calves`, `adductors`, `abductors`).
- `GET /api/exercises?bodyPart=legs&targetMuscles=quadriceps` — returns leg exercises targeting quadriceps.
- `GET /api/exercises?bodyPart=legs&targetMuscles=quadriceps,hamstrings` — returns leg exercises targeting either quadriceps or hamstrings.
- `GET /api/exercises?muscle=legs` — legacy query alias resolving to the broad `legs` body-part group.
- `GET /api/exercises?activityType=cardio` / `GET /api/exercises?activityType=mobility` — filters by non-strength activity classifications.
- `GET /api/exercises` — returns the normal unfiltered paginated catalogue.

#### Response (`200 OK`)
Returns `{ success: true, data: { exercises, total, page, limit, totalPages } }`. Each exercise preserves source fields (`id`, `name`, `category`, `equipment`, `primaryMuscles`, `secondaryMuscles`, `difficulty`, `instructions`) and includes normalized taxonomy fields (`activityType`, `bodyParts`, `targetMuscles`).

### 2. Get Exercise by ID

`GET /api/exercises/:id`

Returns `{ success: true, data: { exercise } }` with full preserved and normalized taxonomy fields, `400` on invalid Mongo ObjectId format, or `404` when not found.

---

## Non-Strength Activity Catalogue (`/api/activities`)

Separate catalogue endpoints for cardio, mobility, and conditioning activities backed by [`ActivityDefinition`](../server/src/models/ActivityDefinition.ts). Requires `Authorization: Bearer <token>` and `readLimiter`.

> **Phase Scope Note:** Actual device sensor collection (GPS, step counting, HealthKit, Health Connect) is **not** implemented in this phase. `supportedMetrics` and `inputMode` declare conceptual capabilities, while session recording uses manual/live server workflows under `/api/activity-sessions`.

### 1. List / Filter Activity Definitions

`GET /api/activities`

Supports optional query parameters (strict validation — unrecognized keys and invalid enum/pagination values return `400`):

- `activityType`: `cardio` | `mobility` | `conditioning`
- `trackingProfile`: `continuous_cardio` | `interval_cardio` | `timed_mobility` | `round_based_conditioning`
- `q`: Search query string (max 100 chars; matches `name`, `slug`, `category`, or `description` case-insensitively)
- `page`: Page number (`>= 1`, default `1`)
- `limit`: Page size (`1`–`100`, default `20`)

**Examples:**
- `GET /api/activities?activityType=cardio` — lists all active cardio activities (`walking`, `outdoor-running`, `sprint-intervals`, etc.)
- `GET /api/activities?activityType=cardio&q=running` — filters cardio activities matching `running`
- `GET /api/activities?activityType=mobility` — lists active mobility activities (`dynamic-warm-up`, `static-stretching`, `mobility-flow`)
- `GET /api/activities?activityType=conditioning` — lists active conditioning activities (`hiit`, `circuit-training`, `plyometric-conditioning`)

#### Response (`200 OK`)
Returns `{ success: true, data: { activities, total, page, limit, totalPages } }` sorted stably by `name` then `slug`, excluding inactive entries (`isActive: false`) and internal database metadata (`_id`, `__v`, timestamps):

```json
{
  "success": true,
  "data": {
    "activities": [
      {
        "id": "66f1...",
        "slug": "walking",
        "name": "Walking",
        "description": "Steady-state walking outdoors or indoors for aerobic conditioning, daily movement, and low-impact recovery.",
        "activityType": "cardio",
        "category": "low_impact",
        "isActive": true,
        "trackingProfile": "continuous_cardio",
        "supportedMetrics": ["duration", "distance", "steps", "pace"],
        "inputMode": "device_optional"
      }
    ],
    "total": 12,
    "page": 1,
    "limit": 20,
    "totalPages": 1
  }
}
```

---

## Activity Session Engine (`/api/activity-sessions`)

Authenticated lifecycle and history API for non-strength cardio, mobility, and conditioning sessions backed by [`ActivitySession`](../server/src/models/ActivitySession.ts). Requires `Authorization: Bearer <token>` and `apiMethodLimiter`.

> **Known Limitations (Current Phase):** Live sessions do **not** support pause/resume; elapsed `durationSeconds` is measured from `startedAt` to server `completedAt`. Native device telemetry (GPS paths, pedometer streams, Apple HealthKit, Android Health Connect) is **not** collected, `recordingSource` is locked server-side to `"manual"`, and update/delete endpoints are omitted.

### 1. Start Live Session

`POST /api/activity-sessions/start`

Creates an `in_progress` session resolved from an active `ActivityDefinition`. Ownership (`userId`), snapshots (`activityDefinitionId`, `activitySlug`, `activityName`, `activityType`, `trackingProfile`), `entryMode: "live"`, `recordingSource: "manual"`, and server `startedAt` are derived server-side; client-supplied overrides are rejected (`400`).

- **Body:** `{ "activitySlug": "outdoor-running" }`
- **Responses:** `201 Created` (`{ success: true, data: { session } }`), `400` (inactive activity or invalid body), `404` (unknown slug), `401`.

### 2. Complete Live Session

`POST /api/activity-sessions/:id/complete`

Atomically transitions an owned `in_progress` session to `completed` (`findOneAndUpdate` guarded on `{ _id, userId, status: "in_progress" }`). Elapsed `durationSeconds` is computed from server timestamps (supplying `metrics.durationSeconds` fails `400`). Submitted `metrics`, `intervals`, and `rounds` are validated against the referenced `ActivityDefinition`'s `supportedMetrics`; interval/round profiles (`interval_cardio`, `round_based_conditioning`) require non-empty `intervals` or `rounds`.

- **Responses:** `200 OK` (`{ success: true, data: { session } }`), `400` (unsupported/invalid metrics, missing intervals/rounds, spoofed duration), `404` (missing or unowned session), `409` (`ERR_SESSION_LIFECYCLE_CONFLICT` if already `completed` or `abandoned`).

### 3. Abandon Live Session

`POST /api/activity-sessions/:id/abandon`

Atomically transitions an owned `in_progress` session to `abandoned`, recording `abandonedAt` while leaving `completedAt: null` and `durationSeconds: null`. Accepts optional `{ notes }`.

- **Responses:** `200 OK`, `404`, `409` (`ERR_SESSION_LIFECYCLE_CONFLICT` if not `in_progress`).

### 4. Log Historical Manual Session

`POST /api/activity-sessions`

Creates a completed historical record (`entryMode: "manual_log"`, `recordingSource: "manual"`) after validating `startedAt` (ISO-8601 with timezone offset, not before `2000-01-01`, not in future), `metrics.durationSeconds` (`1`–`86400`, with computed `completedAt <= now`), supported metrics, and required `intervals`/`rounds` when applicable.

```json
{
  "activitySlug": "walking",
  "startedAt": "2026-12-17T05:30:00.000Z",
  "metrics": {
    "durationSeconds": 3600,
    "distanceMeters": 5200,
    "steps": 7100
  },
  "notes": "Morning walk"
}
```

### 5. List Activity History & Get Session by ID

- `GET /api/activity-sessions` — owner-scoped paginated history sorted by `startedAt` descending. Supports optional `activityType`, `activitySlug`, `status` (`in_progress` | `completed` | `abandoned`), `from`, `to` (`YYYY-MM-DD` or ISO datetime with offset), `page`, `limit` (`1`–`100`).
- `GET /api/activity-sessions/:id` — retrieves an owned session DTO (`404` if missing or owned by another user; `_id` and `__v` omitted).

---

## Nutrition Meal Templates, Favorites, Recent Meals & Quick Log (`/api/nutrition`)

All endpoints require `Authorization: Bearer <token>` and `apiMethodLimiter`, enforce per-user ownership (returning `404` for missing or unowned template IDs), reject mass assignment via strict Zod schemas, and compute macros deterministically from the `Food` catalog without LLMs.

- `GET /api/nutrition/meal-templates` — paginated list (`page`, `limit` `1`–`50`), optional `favoritesOnly=true|false` and `category` (`breakfast` | `lunch` | `dinner` | `snack` | `pre_workout` | `post_workout` | `other`). Returns live `totals` (`null` if any item is unavailable/incompatible), `knownTotals`, and `unavailableCount`.
- `GET /api/nutrition/meal-templates/:id` — retrieves one owned template with live deterministic item previews.
- `POST /api/nutrition/meal-templates` — creates a template (`name`, `category`, optional `isFavorite`, `items[]` `1`–`30` with `foodId` or exact `foodName` lookup, positive finite `quantity <= 10000`, `unit`). Validates catalog existence and unit compatibility.
- `PATCH /api/nutrition/meal-templates/:id` — updates `name`, `category`, `isFavorite`, and/or `items` on an owned template. Never alters historical `NutritionEntry` records.
- `PATCH /api/nutrition/meal-templates/:id/favorite` — lightweight boolean toggle `{ isFavorite: boolean }`.
- `DELETE /api/nutrition/meal-templates/:id` — deletes an owned template without affecting historical logs.
- `GET /api/nutrition/recent-meals` — bounded (`limit` `1`–`30`, default `10`) deduplicated list derived from real `NutritionEntry` records, preserving immutable logged totals and reporting live food availability/scaling metadata.
- `POST /api/nutrition/quick-log` — logs `1`–`30` edited/scaled items for `date` (`YYYY-MM-DD`) and optional `mealCategory`. Supports optional `clientRequestId` (`IdempotencyRecord` replay returns `200` with original entries; mismatched payload returns `409`). Rejects unavailable/incompatible foods before writing, inserts new entries sharing a fresh `mealGroupId`, and downgrades a `complete` day status to `partial`.

---

## Offline-First Nutrition Sync & Idempotency Contract (M4.3)

Both `POST /api/nutrition` and `POST /api/nutrition/quick-log` share the hardened [`server/src/utils/idempotency.ts`](../server/src/utils/idempotency.ts) (`ownerToken` fencing, pre-reclaim `requestHash` validation, 3-attempt CAS loop, `ClientSession` propagation, and `UnknownTransactionCommitResult` lease retention) and deterministic catalog fingerprinting (`v1|baseQuantity|baseUnit|calories|protein|carbs|fat|sortedServings`):

- **`POST /api/nutrition`:** Accepts optional `foodId`, `mealCategory`, `clientRequestId` (8–100 chars; also accepts `Idempotency-Key` header as fallback), and `catalogSnapshot` (non-authoritative preview metadata with `fingerprint`). Client-submitted macros (`calories`, `protein`, `carbs`, `fat`) and user IDs are strictly ignored and recalculated via `FoodService.calculateMacrosForFood()`. Entry creation, day-status downgrade (`complete` → `partial`), and fenced idempotency completion execute inside one MongoDB transaction (`session.withTransaction()`). Returns `201` on fresh create and `200` with the canonical `NutritionEntry` on idempotent replay.
- **`POST /api/nutrition/quick-log`:** Accepts optional `catalogSnapshot` per item in `items[]`. Validates **all** items and checks fingerprints **outside** the transaction prior to insertion, returning **all** detected conflicts together in `details.conflicts[]` (never inserting partial meal groups and releasing the fenced idempotency lease on failure). Inserts entries, downgrades day status, and completes the fenced idempotency lease inside one MongoDB transaction (`session.withTransaction()`), including when `clientRequestId` is omitted.
- **Food reference DTOs:** `meal-templates` and `recent-meals` include deterministic `fingerprint` on each embedded `food` object so clients can detect catalog drift on offline sync.
- **Machine-readable error codes & `details.conflicts[]`:**
  - `404 FOOD_NOT_AVAILABLE` (`reason: "unavailable_food"`) — deleted or unavailable catalog food; client marks `needs_review`.
  - `409 FOOD_CATALOG_CHANGED` (`reason: "catalog_changed"`) — `catalogSnapshot.fingerprint` differs from current catalog; `details.conflicts[]` includes `expectedSnapshot` and `currentFood` (with current `fingerprint`); client marks `needs_review`.
  - `400 INVALID_QUANTITY_OR_UNIT` (`reason: "incompatible_unit"`) — invalid quantity or incompatible unit; client marks `needs_review`.
  - `422 FOOD_NUTRITION_UNAVAILABLE` — catalog item lacks finite nutritional values; client marks `needs_review`.
  - `409 IDEMPOTENCY_KEY_REUSE` — same `clientRequestId` reused with a different request payload (checked before replay or expired-lease reclamation); client marks `needs_review`.
  - `409 IDEMPOTENCY_REQUEST_IN_PROGRESS` — active 30s lease held by another concurrent request; client retries after short backoff.
  - `409 IDEMPOTENCY_LEASE_LOST` — ownership token no longer matched at transaction commit; transaction rolls back completely without overwriting the newer owner's record.
  - `408` / `429` (respects `Retry-After`) / `5xx` / network error — client enters `retry_wait` with bounded exponential backoff + jitter.
  - `401` — client pauses synchronization (`authRequired = true`) while preserving pending entries.
  - Plain `AppError` instances expose `code` and `details` in JSON error responses (`error.middleware.ts`); specialized subclasses such as `VisionError` keep internal `details` suppressed.
