# BodyForge AI — Database Documentation

BodyForge AI uses MongoDB via Mongoose for persistent storage across users, training data, nutrition records, and AI caches.

---

## Nutrition & Vision Collections

### 1. `foods` (`Food` Model — `server/src/models/Food.ts`)

Authoritative deterministic nutrition reference database seeded from `server/src/data/nutrition-dataset.json` and `server/src/data/indian-foods.json` via `server/src/scripts/seedFoods.ts`.

| Field | Type | Notes |
| :--- | :--- | :--- |
| `name` | `String` (required, unique) | Canonical food description (e.g., `"Chicken, breast, grilled"`) |
| `aliases` | `String[]` | Alternative names and spelling variants searched during matching |
| `category` | `String` | Food group/category |
| `baseQuantity` | `Number` (required, default `100`) | Reference amount for the base nutrient values |
| `baseUnit` | `String` (required, default `"g"`) | Base unit (`"g"`, `"ml"`, etc.) |
| `calories` | `Number` (required) | Kilocalories per `baseQuantity` |
| `protein` | `Number` (required) | Grams of protein per `baseQuantity` |
| `carbs` | `Number` (required) | Grams of carbohydrates per `baseQuantity` |
| `fat` | `Number` (required) | Grams of fat per `baseQuantity` |
| `source` | `"USDA" \| "MVP"` (required) | Dataset provenance |
| `servings` | `{ unit, quantity, equivalent }[]` | Supported countable/household unit conversions |

**Deterministic Nutrition Invariant:** All calorie and macronutrient calculations for both natural-language meal logs (M4.2.1/M4.2.2) and meal photo analysis (M4.2.4) are computed exclusively from `Food` records by `FoodService.calculateMacros`. Model-generated calorie or macro numbers are strictly rejected by `FoodRecognitionOutputSchema`.

---

### 2. `nutritionentries` (`NutritionEntry` Model — `server/src/models/NutritionEntry.ts`)

Stores user-confirmed daily food logs.

| Field | Type | Notes |
| :--- | :--- | :--- |
| `user` | `ObjectId` (ref `"User"`, required) | Tenant owner derived from JWT `req.authenticatedUserId` |
| `date` | `String` (required, `YYYY-MM-DD`) | Log date |
| `foodName` | `String` (required, 1–200 chars) | Logged food name (accommodates 134-char USDA entries) |
| `quantity` | `Number` (required, `>= 0`) | Confirmed portion quantity |
| `unit` | `String` (required, 1–20 chars) | Confirmed unit |
| `calories` | `Number` (required, `>= 0`) | Calculated calories |
| `protein` | `Number` (required, `>= 0`) | Calculated protein (g) |
| `carbs` | `Number` (required, `>= 0`) | Calculated carbs (g) |
| `fat` | `Number` (required, `>= 0`) | Calculated fat (g) |

**Indexes:** `{ user: 1, date: -1 }` for tenant-scoped daily log queries.

**No Auto-Logging Guarantee:** `POST /api/nutrition/analyze-meal-image` never writes to `nutritionentries`. Records are written only when the user reviews approximate image estimates, optionally adjusts food matches and portions, and explicitly confirms via `POST /api/nutrition`.

---

### 3. `aianalysiscaches` (`AIAnalysisCache` Model — `server/src/models/AIAnalysisCache.ts`)

Stores tenant-isolated AI outputs to avoid duplicate inference calls while automatically expiring stale data.

| Field | Type | Notes |
| :--- | :--- | :--- |
| `userId` | `ObjectId` (ref `"User"`, required) | Authenticated owner (`"user"` scope) or explicit sentinel ObjectId only for `"global"` scope tasks |
| `date` | `String` (required) | `YYYY-MM-DD` for date-bound text AI, or cache scope date key |
| `type` | Enum (`"nutrition" \| "workout" \| "readiness" \| "daily-summary" \| "progress" \| "coaching" \| "vision"`) | Analysis category |
| `inputHash` | `String` (required) | SHA-256 identity digest (for vision: sanitized image hash, task ID/version, system instruction, user prompt, model ID, scope, and context digest) |
| `result` | `Mixed` (required) | Validated structured JSON result |
| `modelName` | `String` (required) | Server-controlled Gemini model ID (e.g., `gemini-3.6-flash`) |
| `expiresAt` | `Date` (required) | Expiration timestamp |

**Indexes:**
- Unique compound index: `{ userId: 1, date: 1, type: 1, inputHash: 1 }`
- MongoDB TTL index: `{ expiresAt: 1 }` with `{ expireAfterSeconds: 0 }`

**M4.2.4 Privacy & Cache Policy:**
- `FOOD_RECOGNITION_TASK` enforces `cacheScope: "user"` and requires a valid authenticated `userId` (never falling back to in-memory or global caching).
- Meal recognition cache entries use a short `900s` (15-minute) TTL (`FOOD_RECOGNITION_CACHE_TTL_SECONDS`) rather than indefinite retention.
- **Zero Image Persistence:** Raw uploaded buffers, base64 image payloads, and public Cloudinary URLs are **never** stored in `AIAnalysisCache`, `NutritionEntry`, or application logs.
