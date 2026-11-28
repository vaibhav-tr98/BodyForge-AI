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
