# BodyForge AI — System Architecture & Technical Specifications

This document outlines the architecture, data flow, AI subsystems, and integration contracts for BodyForge AI.

---

## 1. System Overview

BodyForge AI is an AI-powered personal fitness and health intelligence platform built on the MERN stack with strict TypeScript typing, deterministic domain engines, and multimodal intelligence.

```
┌───────────────────────────────────────────────────────────┐
│                     Client (React 18 + PWA)               │
│         Vite · Tailwind CSS 4 · React Query · Zod         │
└─────────────────────────────┬─────────────────────────────┘
                              │ HTTPS / REST / SSE
┌─────────────────────────────▼─────────────────────────────┐
│                 Express 5 API Gateway                     │
│    Helmet · Rate Limiting · JWT Auth · Error Middleware   │
└──────┬──────────────────────┬──────────────────────┬──────┘
       │                      │                      │
┌──────▼──────┐       ┌───────▼───────┐       ┌──────▼──────┐
│ Deterministic│       │ Knowledge RAG │       │ AI Vision   │
│ Engines     │       │ Retrieval     │       │ Service     │
│ (BMR, TDEE, │       │ Atlas Vector  │       │ Multimodal  │
│ Fatigue)    │       │ Search        │       │ Gemini Flash│
└──────┬──────┘       └───────┬───────┘       └──────┬──────┘
       │                      │                      │
┌──────▼──────────────────────▼──────────────────────▼──────┐
│                    MongoDB Atlas Datastore                │
│       Users · Workouts · Nutrition · Progress · Cache     │
└───────────────────────────────────────────────────────────┘
```

---

## 2. AI Multimodal Vision Architecture (M4.2.3)

The Vision Subsystem provides a provider-independent, highly resilient multimodal inference pipeline for personal fitness image intelligence.

### Core Capabilities Powered by Vision Subsystem
1. **Food Image Recognition & Macro Estimation** (M4.2.4)
2. **Nutrition Label OCR & Ingredient Extraction** (M4.2.5)
3. **Body Progress Visual Analysis** (M4.2.6)
4. **Exercise Posture & Form Assessment** (Future)
5. **Multimodal AI Coach Attachments** (Future)

---

### Component Architecture

```
server/src/
  services/
    vision/
      visionProvider.interface.ts   # Provider abstraction contract
      geminiVision.provider.ts      # Google Gemini multimodal implementation
      vision.service.ts             # Orchestrator, caching, single-flight & validation
      vision.types.ts               # Core contracts, options, and metadata types
      vision.schemas.ts             # Reusable Zod numeric/confidence helpers & diagnostic schemas
      vision.prompts.ts             # Base prompts and diagnostic task
      vision.errors.ts              # Normalized AppError hierarchy
      index.ts                      # Clean public barrel exports
  utils/
    vision/
      imagePayload.util.ts          # Buffer validation, SHA-256 hashing, inline data prep
```

---

### 3. Image Input Contract & Security Boundaries

The Vision Service **never** accepts raw client-supplied base64 strings or arbitrary external image URLs. It strictly consumes server-sanitized image buffers produced by M4.2.2.2 sanitization.

```typescript
export interface SanitizedImageInput {
  buffer: Buffer;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  sizeBytes: number;
}
```

#### Validation Invariants:
- **Buffer Integrity**: Must be a non-empty `Buffer` instance (`length > 0`) with at least 12 bytes.
- **Defense-in-Depth Signature & MIME Consistency**: Re-verifies binary magic bytes (JPEG, PNG, WebP) and confirms exact match with `mimeType` and optional `format`.
- **File Size**: Bounded to `10 MB` (`MAX_VISION_FILE_SIZE_BYTES`).
- **Dimensions**: Both width and height must be positive, finite numbers `1..1920px` (`MAX_VISION_DIMENSION`).
- **Formats**: Restricted to `image/jpeg`, `image/png`, and `image/webp`.
- **Privacy & SSRF Protection**: No external URL fetching. No dependency on Cloudinary public delivery URLs. Sensitive image buffers are never written to disk, logged, or serialized into application logs.

---

### 4. Vision Task Contract & Schema Validation

To implement a new computer vision feature, domain modules declare a typed `VisionTask<TOutput>` defining system instructions, user prompts, execution options, and a strict Zod schema:

```typescript
export interface VisionTask<TOutput> {
  id: string;
  version: string;
  systemInstruction: string;
  userPrompt: string;
  schema: z.ZodType<TOutput>;
  options?: VisionTaskOptions;
}
```

#### Output Validation Rules:
- **No Unchecked Model Outputs**: All model responses pass through `cleanJsonString` to strip markdown fences, followed by `JSON.parse` and `task.schema.safeParse()`.
- **Finite Numbers**: Numerical fields reject `NaN` and `Infinity` via `boundedNumber(min, max)`.
- **Explicit Uncertainty**: Models are instructed never to invent or hallucinate data; ambiguous attributes use `ConfidenceLevelEnum` (`"high" | "medium" | "low" | "uncertain" | "unavailable"`).

---

### 5. Reliability, Deduplication & Caching

The Vision Service integrates with BodyForge AI's existing reliability infrastructure:

1. **Single-Flight Request Coalescing**:
   Concurrent requests targeting the same image and task coalesce into a single execution via `withSingleFlight()`, preventing duplicate AI billing.
2. **Exponential Backoff & Rate Limit Handling**:
   Integrates with `withGeminiRetry()` and `classifyGeminiError()`. Automatically honors Gemini `retryDelay` headers on HTTP 429 and applies exponential backoff on HTTP 503 errors.
3. **Multi-Tiered Result Caching & Tenant Isolation**:
   - **Explicit Cache Scope**: Tasks default fail-closed to `cacheScope: "user"` (requiring a valid authenticated `userId`). `"global"` is permitted only for explicitly public, context-free tasks without `userId`, `userContextHash`, or `date`.
   - **Deterministic Cache Identity**: SHA-256 digest (`hashContext`) over `{ imageHash, taskId, taskVersion, schemaSignature, systemInstruction, userPrompt, modelId, cacheScope, userContextHash }`. Single-flight keys include the same scope and identity digest.
   - **Database Cache**: User-scoped tasks persist strictly in tenant-scoped `AIAnalysisCache` (`type: "vision"`) with automatic MongoDB TTL expiration; failures never fall back to in-memory cache.
   - **In-Memory Cache**: Strictly restricted to explicit `cacheScope: "global"` context-free tasks.
   - **Zero Raw Byte Persistence**: Only the SHA-256 hash and normalized analysis result are cached. Image bytes are never persisted in the cache collection.
   - **Explicit Opt-Out**: Sensitive tasks can disable caching by setting `enableCache: false`.
4. **AbortSignal Timeout & Cancellation**:
   - Propagates `AbortSignal` through `VisionService`, `GeminiVisionProvider`, `withGeminiRetry`, and `@google/genai`'s `generateContent({ config: { abortSignal } })` so client HTTP requests and retry backoffs abort cleanly on timeout or caller cancellation.

---

### 6. Guide for Implementing Future Vision Tasks (M4.2.5+)

Future milestones do not need to implement custom Gemini clients or error handling. To add a new vision capability:

1. **Define Domain Schema & DTO** in `src/types/<feature>.types.ts` using strict Zod objects (`.strict()` + `boundedNumber`):
   - Keep visual extraction strictly separate from authoritative database calculations (e.g., never let the model invent database macros or persistence IDs).
2. **Define a Versioned `VisionTask`** in `src/services/prompts/<feature>.prompt.ts`:
   - Explicitly set `cacheScope: "user"` (or `"global"` only for strictly public, context-free tasks) and choose a deliberate `cacheTtlSeconds`.
3. **Invoke via `visionService.analyze()`** in your domain service with `userId: authenticatedUserId` and optional `abortSignal` for request cancellation.

---

## 3. M4.2.4: Food Image Recognition & Deterministic Nutrition Matching

M4.2.4 connects the multimodal `VisionService` to BodyForge AI's deterministic `Food` database and nutrition logging pipeline.

### End-to-End Architecture

```
Mobile Camera / File Picker (ImageUpload, autoUpload={false})
   │  Client EXIF-strip & resize (compressAndStripClientImage)
   ▼
POST /api/nutrition/analyze-meal-image
   │  authenticate → uploadLimiter → nutritionNlpLimiter → uploadConcurrencyLimiter
   │  uploadSingleImage (10MB memoryStorage) → handleImageSanitization (Sharp + magic-byte validation)
   ▼
NutritionController.analyzeMealImage
   │  Attaches HTTP disconnect AbortSignal (`res.on("close")`)
   │  Clears multer & sanitized buffers in `finally`
   ▼
NutritionService.analyzeMealImage
   │  createFoodRecognitionTask(userId, abortSignal)
   │  (`cacheScope: "user"`, `version: "1.0.0"`, `cacheTtlSeconds: 900`)
   ▼
VisionService.analyze → GeminiVisionProvider (gemini-3.6-flash)
   │  Validates strict `FoodRecognitionOutputSchema` (rejects extra keys incl. model calories/macros)
   ▼
FoodRecognitionMatchingService
   │  Normalizes candidate food names & units
   │  Searches `foodService.searchFoods` & ranks candidates deterministically
   │  Preserves user choice (`selectedCandidateId = null`, status = "ambiguous") on close ties
   │  Computes macros exclusively via `foodService.calculateMacros`
   ▼
Client Review UI (`MealImageLogger`)
   │  Shows approximate visual portions, confidence & uncertainty indicators
   │  Allows selecting DB candidates, searching `Food` DB, editing quantity/unit, or removing items
   │  Recomputes deterministic macro preview (`utils/nutritionPreview.ts`)
   │  Explicit confirmation only → `createNutritionEntry` (`POST /api/nutrition`)
```

### Key Architectural Guarantees

1. **Strict Separation of Recognition vs. Nutrition Calculation:** `FoodRecognitionOutputSchema` (`.strict()`) explicitly forbids calorie and macronutrient keys from Gemini. All displayed calories, protein, carbs, and fats come deterministically from `Food` records via `FoodService.calculateMacros`.
2. **Honest Portion Uncertainty & Ambiguity:** Images without food (`no_food`), obscured/blurry photos (`unsuitable`), mixed dishes, and uncertain portion weights return `null` quantities/grams and `requiresReview: true`. Multiple plausible database matches keep `selectedCandidateId = null` so the user decides.
3. **Privacy & Tenant Isolation:** `FOOD_RECOGNITION_TASK` mandates `cacheScope: "user"` with a short 15-minute (`900s`) TTL. Raw buffers, base64 payloads, and Cloudinary URLs are never persisted or logged, and no `NutritionEntry` is created automatically on analysis.

---

## 4. Exercise Taxonomy & Multi-Group Classification Architecture

The exercise library separates preserved dataset attributes from normalized query metadata via [`server/src/utils/exerciseTaxonomy.ts`](../server/src/utils/exerciseTaxonomy.ts):

1. **Two-Tier Anatomical Model:**
   - **Broad `bodyParts`:** `chest`, `back`, `shoulders`, `arms`, `legs`, `core`, `full_body` — supports high-level selector filters (e.g., `bodyPart=legs` returns all quadriceps, hamstrings, glutes, calves, adductors, and abductors exercises).
   - **Granular `targetMuscles`:** Canonical `snake_case` muscle targets (`quadriceps`, `hamstrings`, `glutes`, `calves`, `adductors`, `abductors`, `chest`, `lats`, `middle_back`, `lower_back`, `traps`, `shoulders`, `neck`, `biceps`, `triceps`, `forearms`, `abdominals`) supporting multi-muscle OR filtering (`targetMuscles=quadriceps,hamstrings`).
2. **Single-Record Compound Classification:** Compound exercises derive multiple `bodyParts` and `targetMuscles` entries on a single `Exercise` document (indexed via multikey indexes `{ bodyParts: 1 }` and `{ targetMuscles: 1 }`), avoiding duplicate records while preserving `primaryMuscles` and `secondaryMuscles`.
3. **Extensible Activity Classification:** Every exercise carries `activityType` (`strength` default, plus `cardio`, `mobility`, `conditioning`), enabling future non-strength, cardio, and mobility workouts to share the unified exercise catalog and filtering endpoints without schema redesign.
4. **Backward Compatibility:** `ExerciseRepository` translates legacy `muscle` queries (such as `muscle=legs` or `muscle=back`) through `resolveLegacyMuscleFilter()` and applies safe pre-migration fallbacks for un-backfilled MongoDB documents.

---

## 5. Non-Strength Activity Catalogue Architecture (`/api/activities`)

BodyForge AI intentionally separates non-strength training definitions ([`ActivityDefinition`](../server/src/models/ActivityDefinition.ts)) from strength exercises ([`Exercise`](../server/src/models/Exercise.ts)) and strength workout sessions ([`WorkoutSession`](../server/src/models/WorkoutSession.ts)):

1. **Why Separate from `Exercise`:** Strength exercises model anatomical muscle anatomy (`primaryMuscles`, `secondaryMuscles`, `bodyParts`, `targetMuscles`), equipment, and set/rep/weight loads. Cardio (`walking`, `outdoor-running`, `sprint-intervals`, etc.), mobility (`dynamic-warm-up`, `static-stretching`, `mobility-flow`), and conditioning (`hiit`, `circuit-training`, `plyometric-conditioning`) activities share fundamentally different tracking structures (time, distance, intervals, rounds, pace, elevation, RPE) and should not pollute muscle-group selectors or overload strength session models.
2. **Activity Types & Tracking Profiles:** Each `ActivityDefinition` declares a high-level `activityType` (`cardio`, `mobility`, or `conditioning`) and an explicit `trackingProfile`:
   - `continuous_cardio` — steady-state or tempo distance/time activities (e.g., walking, outdoor running, cycling, swimming, rowing).
   - `interval_cardio` — structured work/rest cardio bouts (e.g., sprint intervals, jump rope).
   - `timed_mobility` — sustained holds, warm-ups, or guided joint flow sessions.
   - `round_based_conditioning` — multi-round metabolic or plyometric conditioning blocks (e.g., HIIT, circuit training, plyometric conditioning).
3. **Capability Declarations vs. Captured Sensor Data:** `supportedMetrics` (chosen from `duration`, `distance`, `steps`, `pace`, `speed`, `cadence`, `elevation`, `intervals`, `rounds`, `work_duration`, `rest_duration`, `heart_rate`, `perceived_exertion`) and `inputMode` (`manual` vs. `device_optional`) declare which tracking capabilities an activity supports conceptually — not a guarantee that user hardware supplies automatic telemetry.
4. **Centralized Source of Truth & Idempotent Seeding:** Canonical definitions live in [`server/src/data/activityCatalog.ts`](../server/src/data/activityCatalog.ts) and are synced idempotently via `$set` upserts keyed by `slug` in [`server/src/scripts/seedActivities.ts`](../server/src/scripts/seedActivities.ts), with `--verify-only` support.
5. **Clean Read Architecture & Future Sessions:** `GET /api/activities` enforces JWT authentication (`authenticate`), `readLimiter`, strict Zod query validation (`activity.validation.ts`), repository-only queries (`activity.repository.ts`), and safe DTO serialization (`activity.service.ts`). Actual phone/browser sensor collection (GPS, pedometer, HealthKit, Health Connect) remains deferred to later phases.

---

## 6. Activity Session Engine Architecture (`/api/activity-sessions`)

Non-strength session execution builds on top of `ActivityDefinition` through [`ActivitySession`](../server/src/models/ActivitySession.ts) while staying strictly isolated from strength [`WorkoutSession`](../server/src/models/WorkoutSession.ts):

1. **`ActivityDefinition` vs. `ActivitySession`:** `ActivityDefinition` acts as the shared read-only template catalogue describing activity metadata and tracking capabilities; `ActivitySession` records user-owned historical and live executions referencing an active definition while snapshotting `activitySlug`, `activityName`, `activityType`, and `trackingProfile` immutably at creation so catalogue updates or deactivations never corrupt user history.
2. **Server-Derived Lifecycle & Atomicity:** All routes enforce JWT `authenticate` + `apiMethodLimiter` and derive `userId` exclusively from `req.authenticatedUserId`. Repository lookups scope strictly by `{ _id, userId }`, returning `404` for unauthorized IDs. Live completions and abandonments execute atomic `findOneAndUpdate({ _id, userId, status: "in_progress" }, ...)` guards, returning `409 ERR_SESSION_LIFECYCLE_CONFLICT` on duplicate or concurrent conflicting transitions.
3. **Live Clock vs. Manual Historical Logging:** Live sessions (`entryMode: "live"`) compute `durationSeconds` solely from server `startedAt` and `completedAt` (rejecting client-supplied elapsed duration). Historical logs (`entryMode: "manual_log"`) accept validated past `startedAt` timestamps and positive `metrics.durationSeconds` (`1`–`86400`), derive `completedAt`, and reject future timestamps.
4. **Centralized Capability Validation & Non-Redundant Derived Metrics:** [`activitySessionMetrics.ts`](../server/src/utils/activitySessionMetrics.ts) maps session measurement fields, `intervals`, and `rounds` against the referenced definition's `supportedMetrics` and `trackingProfile` (`interval_cardio` requires ordered intervals; `round_based_conditioning` requires ordered rounds). Totals and derived pace/speed metrics are calculated in [`activitySession.service.ts`](../server/src/services/activitySession.service.ts) rather than duplicated in MongoDB.
5. **Boundaries & Known Limitations:** `recordingSource` is restricted server-side to `"manual"` (future native/health adapters will populate trusted server-verified source values without client spoofing). High-frequency GPS tracks, sensor time-series, Capacitor/native tracking plugins, HealthKit/Health Connect sync, update/delete session endpoints, and pause/resume lifecycle states are explicitly out of scope in this phase.

---

## 7. Frontend Activity Tracking Architecture (`/activities`)

The React frontend integrates non-strength activity tracking under `/activities` ([`ActivitiesPage`](../client/src/pages/ActivitiesPage.tsx)) while leaving strength workout pages completely intact:

1. **`ActivityDefinition` vs. `ActivitySession` Separation:**
   - Catalogue reads are isolated in [`activity.service.ts`](../client/src/services/activity.service.ts) (`GET /api/activities`) and never hardcoded as a duplicate catalogue on the client.
   - Session lifecycle operations are isolated in [`activitySession.service.ts`](../client/src/services/activitySession.service.ts) (`POST /api/activity-sessions/start`, `POST /:id/complete`, `POST /:id/abandon`, `POST /api/activity-sessions`, `GET /api/activity-sessions`, `GET /:id`). Both services use the shared authenticated Axios client (`api.ts`).
2. **React Query Keys & Invalidation ([`useActivities.ts`](../client/src/hooks/useActivities.ts)):**
   - Catalogue queries use `buildActivityQueryKey(filters)` keying across `activityType`, `trackingProfile`, `q`, `page`, and `limit`.
   - Session queries use `ACTIVITY_SESSION_QUERY_KEYS`: `inProgress()` (`["activitySessions", "inProgress"]`), `history(filters)` (`["activitySessions", "history", normalizedFilters]`), and `detail(id)`.
   - All lifecycle mutations (`start`, `complete`, `abandon`, `createManual`) prime `detail(session.id)` and invalidate `ACTIVITY_SESSION_QUERY_KEYS.all` so active-session banners and paginated history refresh consistently.
3. **Live Session Timer & Reload Recovery:**
   - On page load or reload, `useInProgressActivitySessions()` fetches real `in_progress` server records and restores every active session cleanly (including multiple simultaneous active sessions) without auto-creating duplicate sessions.
   - [`ActivityElapsedTimer`](../client/src/components/activities/ActivityElapsedTimer.tsx) derives displayed elapsed time strictly from `currentTime - startedAt` (refreshed via interval + `visibilitychange`) rather than accumulating a counter.
4. **Capability-Gated Manual & Live Forms:**
   - [`ActivityMetricsFields`](../client/src/components/activities/ActivityMetricsFields.tsx) and `validateAndBuildActivitySessionPayload()` ([`activity.ts`](../client/src/types/activity.ts)) render and validate only fields supported by the selected `ActivityDefinition`'s `supportedMetrics` and `trackingProfile` (enforcing ordered intervals for `interval_cardio`, ordered rounds for `round_based_conditioning`, omitting elapsed `durationSeconds` on live completions, and requiring valid past `startedAt` + positive `durationSeconds` on manual logs).
5. **History Display & Deferred Telemetry:**
   - [`ActivityHistorySection`](../client/src/components/activities/ActivityHistorySection.tsx) defaults to completed sessions (keeping abandoned sessions excluded from completed totals) and displays only returned DTO measurements plus backend-derived `derivedMetrics` (`averagePaceSecondsPerKm`, `averageSpeedMetersPerSecond`, interval/round sums). Native GPS trails, pedometer streams, HealthKit, and Health Connect sensor integrations remain deferred.

---

## 8. Capacitor Native Foundation & PWA Coexistence

The same React + TypeScript + Vite SPA powers both the deployed browser PWA and native Android/iOS shells without duplicating application code:

1. **Capacitor Stack & App Identifier:**
   - Pinned Capacitor `8.7.1` across `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, and `@capacitor/ios` configured in [`client/capacitor.config.ts`](../client/capacitor.config.ts).
   - Initial bundle/application ID: `com.bodyforge.ai` (App Name: `BodyForge AI`; subject to confirmation prior to public store release).
   - Native projects live at `client/android/` (Gradle / Android Studio) and `client/ios/` (Xcode project with Swift Package Manager `CapApp-SPM` pinned to `capacitor-swift-pm` `8.7.1`). Generated build outputs, Gradle caches, and copied `public/` web assets remain gitignored.
   - `capacitor.config.ts` bundles local `dist/` assets (`webDir: "dist"`) with `androidScheme: "https"` and `iosScheme: "capacitor"`, avoiding remote `server.url` loading, cleartext overrides, or hardcoded credentials.
2. **PWA Preservation vs. Native Builds (`client/vite.config.ts`):**
   - `npm run build` (`tsc -b && vite build`) preserves full `vite-plugin-pwa` Service Worker (`dist/sw.js`, `dist/registerSW.js`) and Workbox runtime rules (`BODYFORGE_PWA_WORKBOX_CONFIG`).
   - `npm run build:native` (`tsc -b && vite build --mode native`) omits `VitePWA` cleanly so native WebView containers never register conflicting Service Workers, followed by `npm run cap:sync` (`cap sync`) to copy bundled assets into Android and iOS.
3. **Runtime Compatibility & Safe-Area Support:**
   - [`client/src/utils/platform.ts`](../client/src/utils/platform.ts) wraps `Capacitor.isNativePlatform()` and `Capacitor.getPlatform()` to expose `getAppPlatform()` (`"web" | "android" | "ios"`), `isNativePlatform()`, `isAndroidNative()`, `isIOSNative()`, and `isWebPlatform()`.
   - [`client/index.html`](../client/index.html) (`viewport-fit=cover`), [`client/src/index.css`](../client/src/index.css) (`env(safe-area-inset-*)` variables & keyboard `scroll-padding-bottom`), and [`ProtectedLayout.tsx`](../client/src/components/layout/ProtectedLayout.tsx) provide notch/bottom-bar safe-area padding without altering desktop/browser PWA geometry.
4. **Native Build Workflows & Host Prerequisites:**
   - **Android Debug Workflow:** Install Android Studio / Android SDK (API 36 `compileSdkVersion`), set `ANDROID_HOME`, run `npm run build:native && npm run cap:sync:android`, then run `.\android\gradlew.bat assembleDebug` (or open via `npm run cap:open:android`). *(Android SDK/Studio is not installed on the current Windows host, so APKs must be compiled on a machine or CI runner with Android SDK configured.)*
   - **iOS Build Prerequisites:** Requires macOS with Xcode installed (`CapApp-SPM` resolves Swift packages automatically on macOS); open via `npm run cap:open:ios`. Compiling and code-signing iOS builds are unsupported on Windows.
5. **API Connectivity & Native Backend CORS Support (`TRUSTED_CAPACITOR_NATIVE_ORIGINS`):**
   - `server/src/app.ts` explicitly allows exact Capacitor native WebView origins (`https://localhost` for Android `https` scheme without port, and `capacitor://localhost` for iOS `capacitor` scheme) across `staging`, `production`, `development`, and `test` via exact `Set.has(origin)` lookup, preserving `credentials: true` and `Authorization` preflight headers without wildcards (`*`), arbitrary `null` origins, or port-based localhost patterns in `staging`/`production`.
   - Web origins (`CLIENT_URL`, production Vercel domain in `production`/`test`, validated preview origins, and local dev ports only in `development`/`test`) remain strictly isolated.
   - Both web and native builds resolve backend URLs via `resolveApiBaseUrl()`. CORS governs only browser/WebView cross-origin access; it is **not** an authentication control or native client attestation mechanism, and JWT middleware (`auth.middleware.ts`) continues gating all protected routes independently.
6. **Deferred Integrations:** GPS trails, step counters, HealthKit, Health Connect, camera, motion plugins, and background recording remain intentionally omitted in this foundation phase.

---

## 9. Brand Assets & Reproducible Icon Generation

1. **Authoritative Source:** [`client/assets/branding/bodyforge-app-icon-master.png`](../client/assets/branding/bodyforge-app-icon-master.png) (`1254×1254` square opaque RGB PNG) is the sole source of truth for all web, PWA, Android, and iOS brand icons and native splash assets.
2. **Reproducible Pipeline (`client/`):**
   - `npm run icons:generate` executes [`client/scripts/generate-icons.mjs`](../client/scripts/generate-icons.mjs), which validates the master PNG, invokes [`client/scripts/generate-icons.py`](../client/scripts/generate-icons.py) using Python 3 + Pillow (`PIL`), and verifies the master PNG SHA-256 checksum remains unchanged.
   - Safe-area scaling keeps the full BodyForge emblem and outer green border unclipped inside platform masks: `0.72` scale on dark `#000000` for PWA maskable icons (`80%` safe circle), `0.55` scale for Android adaptive foreground layers (`66dp`/`108dp` safe circle over solid `#000000` background layers), and `0.74` scale for circular `ic_launcher_round.png` assets.
3. **Generated Outputs:**
   - **Web & PWA (`client/public/`):** Multi-size `favicon.ico` (`16×16`, `32×32`, `48×48`), `favicon.png` (`32×32`), `apple-touch-icon.png` (`180×180`), `pwa-192x192.png`, `pwa-512x512.png`, `pwa-192x192-maskable.png`, and `pwa-512x512-maskable.png` wired via [`client/index.html`](../client/index.html) and [`client/vite.config.ts`](../client/vite.config.ts).
   - **Android (`client/android/app/src/main/res/`):** `ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png`, and `ic_launcher_background.png` across `mdpi`–`xxxhdpi`, adaptive XMLs in `mipmap-anydpi-v26/`, `#000000` `values/ic_launcher_background.xml`, and centered dark `splash.png` variants across `drawable*`.
   - **iOS (`client/ios/App/App/Assets.xcassets/`):** Opaque `1024×1024` RGB `AppIcon-512@2x.png` in `AppIcon.appiconset/` and dark `2732×2732` `Splash.imageset/` launch assets.
4. **Regenerating After Future Brand Updates:** Replace [`client/assets/branding/bodyforge-app-icon-master.png`](../client/assets/branding/bodyforge-app-icon-master.png) with a square `>= 1024×1024` PNG, ensure Python 3 with Pillow (`pip install pillow`) is installed, then run `cd client && npm run icons:generate && npm run build && npm run build:native && npm run cap:sync`.

---

## 10. Adaptive Mobile Reflow & Accessibility Text-Scaling Architecture

1. **Preservation of System Font Scaling:**
   - BodyForge AI intentionally preserves user-configured OS font scaling and display size settings on Android/iOS/web. [`client/src/index.css`](../client/src/index.css) retains `-webkit-text-size-adjust: 100%; text-size-adjust: 100%;` without `text-size-adjust: none`, `@capacitor/text-zoom` overrides, or native WebView `setTextZoom(100)` locks.
   - Global body text sizes are not uniformly shrunk to squeeze multi-column layouts onto narrow viewports.
2. **Fluid + `@container` (`rem`-Proportional) Reflow Strategy:**
   - Tailwind CSS v4 CSS Container Queries (`@container`, e.g., `@[34rem]:...`, `@[30rem]:...`, `@[24rem]:...`, `@[17rem]:...`) evaluate `containerWidthPx / currentRootFontSizePx`. Because `rem` breakpoints scale proportionally when a user enlarges the system/root font size (`125%`–`200%`), dense grids (such as the Workout Session 5-column set logger and History detail table) automatically drop from tabular rows into stacked, touch-friendly cards—even on wider phones or tablets.
   - Flex/grid containers enforce `min-w-0` on shrinking text containers (`bf-page-container`, `.bf-wrap`, card metadata rows, AI Coach message columns `[overflow-wrap:anywhere]`), replace clipping utilities (`truncate`, `whitespace-nowrap`, `line-clamp-2`, fixed `h-*`) with `min-h-*` and natural wrapping across workouts, readiness muscle chips, nutrition cards, progress metrics, and navigation headers.
3. **Supported Responsive & Font-Scaling Verification Matrix (`client/e2e/responsive.spec.ts`):**
   - Verified automatically across **4 mobile viewport widths** (`320px`, `360px`, `393px`, `412px`) × **5 root typography scales** (`100%` / `16px`, `125%` / `20px`, `150%` / `24px`, `175%` / `28px`, `200%` / `32px`) covering the 10 primary application routes (`/dashboard`, `/workouts`, `/workouts/session/session-1`, `/workouts/history`, `/activities`, `/coach`, `/nutrition`, `/progress`, `/programs`, `/profile`).
4. **Known Platform Limitations:**
   - Synthetic Chromium root `html { font-size }` scaling in Playwright verifies proportional CSS `rem` and container-query reflow cleanly, but it is an approximation and not a replacement for Android native WebView verification (where OEM font-size settings combined with Android Display Size may interact with `px`-denominated utility sizes or platform keyboard insets). True on-device Android emulator verification requires an environment with Android SDK / `adb` installed.

---

## 11. Flexible Workout Session Workspace & Progression Target Architecture

1. **Planned Order vs. Actual Execution Order:**
   - `WorkoutSession.exercises` remains strictly in the original **planned order** defined by the workout template; the backend and frontend never reorder the array to reflect execution sequence.
   - Each `SessionExercise` carries an optional `executionOrder?: number` (`>= 1`, positive integer). `undefined` indicates the exercise has not yet been started.
   - `executionOrder` is assigned client-side via `ensureExerciseExecutionOrder()` on the first meaningful set-editing action (weight update, valid reps entry, valid RIR entry/clearing of an existing value, adding a set, or completing/toggling a set). Subsequent edits preserve the original number, returning to a prior exercise never changes its order, and passive actions (scrolling, viewing, or clicking overview navigation links) never trigger saves or assign an execution order.
   - Cards display both concepts explicitly (e.g., `Planned #4 · Performed #2`) alongside `Not Started` / `In Progress` / `Completed` status indicators.
2. **Persistence, Validation & Backward Compatibility:**
   - **Mongoose (`server/src/models/WorkoutSession.ts`):** `executionOrder` is optional (`min: 1`, integer validator). Existing historical and active documents without `executionOrder` remain valid without migration.
   - **Zod (`server/src/validation/workoutSession.validation.ts`):** Validates optional positive integer `executionOrder` (omitting `null`/`undefined` cleanly like `rir`) and rejects duplicate `executionOrder` values within the same session update payload via `superRefine`.
   - **DTO & Service (`server/src/services/workoutSession.service.ts`):** `startSession` leaves `executionOrder` omitted; `updateSession` sanitizes valid integers; `toWorkoutSessionResponse` emits `executionOrder` only when present as a valid positive integer.
3. **Multi-Exercise Session State & Set Isolation (`WorkoutSessionPage.tsx`):**
   - Replaces the single-exercise `currentExerciseIndex` wizard and auto-advance timer with a vertically scrollable workspace rendering every planned exercise card simultaneously, keeping all set controls independently accessible alongside a single shared `RestTimer`.
   - All set handlers accept explicit `exerciseIndex` parameters. Draft maps (`repsDrafts`, `rirDrafts`, `expandedRirKeys`), input focus refs (`repsInputRefs`), anomaly confirmation memory, saving indicators (`getSetActionKey(exerciseIndex, setIdx)`), and pending confirmation dialogs isolate state strictly per exercise and set. Rapid completion detection compares consecutive completions within the same exercise so moving to another exercise never triggers a false warning.
   - Clear reps (`onPointerDown`/`onMouseDown` `preventDefault`, explicit draft clearing, `preventScroll` refocus) and per-set `previousSets` snapshots / optional RIR are preserved across all cards.
   - Finishing a workout validates drafts across every exercise without silently marking skipped exercises complete, preserving the existing backend completion policy.
4. **Deterministic Progression Target Presentation (`ProgressionTargetPreview.tsx`):**
   - Placed directly beneath each exercise card header and above its set-tracking controls, reusing the deterministic database-backed `GET /api/progression/:exerciseName` endpoint via React Query (`staleTime: 5 min`, `refetchOnWindowFocus: false`, `refetchOnMount: false`, `retry: 1`). No LLM calls or duplicate progression algorithms are introduced.
   - Renders target weight (`Bodyweight` instead of `0 kg`), sets × rep range, confidence (`Low`/`Medium`/`High`), historical session count, human-readable rationale, and previous performance (per-set breakdown when available, explicit total reps otherwise). No-history responses provide baseline starting guidance without fabricated weights; loading uses a compact skeleton; API errors degrade to a non-blocking unavailable message so set logging continues uninterrupted.
5. **Offline Queue & Concurrency Guarantees:**
   - Reuses the existing IndexedDB queue (`client/src/lib/syncQueue.ts`) scoped to `userId` and `sessionId`, preserving `executionOrder` across offline queuing, update coalescing (retaining the original `expectedUpdatedAt` and rotating `Idempotency-Key`), and replay. Concurrency conflicts (`409 ERR_CONCURRENCY_CONFLICT`) remain surfaced and recoverable. Progression fetches may require connectivity and never block offline logging.

---

## 12. Native Gym Experience Architecture (M3 — Frontend & Android)

1. **Centralized Android Back-Button Coordination (`client/src/services/nativeApp.service.ts`, `client/src/components/native/NativeAppBridge.tsx`, `client/src/hooks/useBackOverlay.ts`):**
   - `NativeAppBridge` registers a single lifecycle-safe `App.addListener("backButton", ...)` listener alongside `<RouterProvider />` in `App.tsx`, staying mounted across layouts and canceling late-resolving plugin handles safely under React StrictMode double mounts.
   - Hardware back events execute in strict priority order:
     1. Soft keyboard dismissal (`dismissSoftKeyboardIfOpen()` reusing `useVisualViewportKeyboard`'s editable-element & viewport-delta tracking).
     2. Topmost LIFO overlay/dialog/drawer registered via `useBackOverlay()` (absorbing the event when `canDismiss()` returns `false` during in-flight modal mutations).
     3. Active workout route protection (`registerProtectedRoute()` in `WorkoutSessionPage.tsx`) presenting the **Leave active workout?** dialog (`Stay in workout` / `Leave workout`) without completing, discarding, or deleting saved sets or queued offline updates.
     4. Nested route navigation using React Router history state (`window.history.state.idx`) with safe parent fallback routes for deep links (avoiding naive `window.history.length` reliance).
     5. `App.minimizeApp()` on root routes (`/`, `/dashboard`, `/login`, `/register`); `App.exitApp()` is never called.
2. **Persistent Rest Timer & Local Notifications (`client/src/services/restTimer.service.ts`, `client/src/hooks/useRestTimer.ts`, `client/src/components/workouts/RestTimerCard.tsx`):**
   - Stores versioned, session-scoped JSON under `bodyforge:rest-timer:v1:<sessionId>` with absolute `endAt` epoch milliseconds as the source of truth when running and `remainingSeconds` when paused.
   - On mount, remount, or foreground resume, `reconcileRestTimerState()` recomputes remaining time against `Date.now()`, expires elapsed timers cleanly to `00:00` (`status: "completed"`) without restarting, and discards malformed/wrong-version/wrong-session payloads safely.
   - Native scheduling uses `@capacitor/local-notifications@8.3.2` with Android channel `workout-rest-timer`, stable reserved ID `910001`, monochrome vector icon `res/drawable/ic_stat_rest_timer.xml` (`iconColor: "#0891B2"`), and `foreground: true`. Starts/reschedules replace any prior notification under the same ID; pause, reset, dismiss, expiry, and workout completion cancel it cleanly.
   - **Permission & Exact-Alarm Discipline:** Never requests `POST_NOTIFICATIONS` at app startup and never passes default `isExactNotification: true` unless `checkExactNotificationSetting()` returns `"granted"` (preventing v8.3+'s automatic redirect to system "Alarms & reminders" settings). When exact access is unavailable, schedules explicitly with `isExactNotification: false` and offers a user-initiated **Allow exact timing** button. `USE_EXACT_ALARM` is not declared, and `allowWhileIdle` is omitted due to Android's ~1-per-9-minute Doze throttling.
   - On web/PWA, native APIs are skipped via `isNativePlatform()` while full countdown persistence and recovery continue working without native dependencies blocking startup or logging.
3. **Keep Screen Awake (`client/src/hooks/useKeepAwake.ts`):**
   - Wraps `@capacitor-community/keep-awake@8.0.1` strictly on native platforms while an active workout session is foregrounded, decoupled completely from the rest timer.
   - Uses a serialized acquire/release chain with `isSupported()` check, idempotency guard (`isHeld`), background release (`pause` / `appStateChange(false)`), foreground re-acquisition (`resume` / `appStateChange(true)` only if workout remains active), and StrictMode race-safe unmount release.
4. **App Lifecycle Recovery (`subscribeToAppLifecycle`, `client/src/hooks/useNativeAppLifecycle.ts`):**
   - Bridges Capacitor `appStateChange`, `pause`, and `resume` on native (with `document.visibilitychange` fallback on web) to keep timer state, pending notification reconciliation, permission state refresh, and keep-awake status synchronized without duplicate listeners or background Android services.
5. **Known Limitations & Deferred On-Device Validation:**
   - Notifications are not guaranteed under Android force-stop, vendor battery optimizations, or strict Doze windows.
   - Automated verification covers unit/hook/service logic, ESLint, `tsc -b`, Vite native builds, `cap sync android`, and Playwright Chromium flows. Physical Android device / AVD verification remains required for hardware back gestures, exact-alarm settings flows, heads-up notification rendering/sound, Doze/background delivery, and display wake-lock behavior. No APK is built in this milestone.

---

## 13. Frictionless Workout Logging Architecture (M4.1 — Data Boundaries & Efficiency)

1. **Exercise Matching & Reused Read Paths (`server/src/services/progression.service.ts`, `server/src/repositories/workoutSession.repository.ts`, `client/src/utils/workoutSession.ts`):**
   - `Workout` and `WorkoutSession` documents currently persist `exerciseName` without a catalog `exerciseId`, so both frontend and backend matching helpers (`exercisesMatch`, `normalizeExerciseName`) prefer exact `exerciseId` comparison when both sides supply one (never falling back to name when explicit IDs conflict) and otherwise require exact equality on whitespace-collapsed, lowercased, alphanumeric-validated names (no substring/fuzzy matching).
   - `workoutSessionRepository.findCompletedSessionsByExercise()` uses a whitespace-tolerant anchored regex (`^\s*...\s*$`) without altering existing sort order, Mongoose schemas, Zod `.strict()` contracts, or API endpoints.
   - No new backend endpoint or per-set request is introduced: `WorkoutSessionPage` reads `exercise.progressionInsight.previousSets` first and falls back to verified `latestPerformance.sets` emitted by `ProgressionTargetPreview`'s already-cached `GET /api/progression/:exerciseName` React Query response (deduped in `useEffect` via ref, using `localSessionRef.current ?? localSession` to handle child-before-parent mount effects).
2. **Three Distinct Concepts & Safe Prefill (`computePrefillFromPrevious`):**
   - Cards visually separate **Today's Progression Target**, **Previous session** (`previous-session-bar-*`), and **Actual logged performance** inputs.
   - **Use previous** matches sets strictly by `setNumber`, handles differing set counts without adding unrequested sets, displays bodyweight as `Bodyweight` / `BW` rather than `0 kg`, skips completed/drafted/manually edited sets (`modifiedSetKeysRef`), omits previous RIR (which remains visible as read-only reference), never sets `completed: true`, never assigns `executionOrder`, and never triggers an automatic `PATCH`.
3. **Copy Previous Set (`copyPreviousSetValues`):**
   - Available on sets `2+`, copying the preceding set's weight and effective reps (including a valid pending reps draft) without copying `completed` or `rir`, clearing any stale target draft, refusing empty/invalid source drafts, marking the target set modified so a later prefill cannot clobber it, and leaving `executionOrder` unassigned on unstarted exercises.
4. **Rest Timer Presets & Customization (`restTimer.service.ts`, `useRestTimer.ts`, `RestTimerCard.tsx`):**
   - Extends the single M3 timer with `REST_TIMER_PRESETS = [60, 90, 120]` and custom durations clamped to `10–600s` (`clampRestTimerDuration`).
   - `selectDuration()` persists the chosen `defaultSeconds` in `bodyforge:rest-timer:v1:<sessionId>`, and `reset()` / post-set `autoStartTrigger` now honor that persisted user choice instead of the fixed prop default. When a timer is running, `selectDuration()` immediately replaces `endAt` and reschedules native notification ID `910001` via the existing permission/exact-alarm fallback path.
5. **Known Boundaries:**
   - Because persisted workouts and sessions do not yet store catalog `exerciseId`, normalized-name matching is the live runtime path until workouts carry optional `exerciseId`.
   - Physical-device Android testing remains required for live native notification rescheduling when switching presets mid-rest, exact-alarm timing, and OEM battery/Doze behavior. No APK is built in this milestone.

---

## 14. Nutrition Meal Templates & Quick Logging Architecture (M4.2)

1. **Ownership & Persistence (`server/src/models/MealTemplate.ts`, `server/src/models/NutritionEntry.ts`):**
   - `MealTemplate` stores owner-scoped reusable meal definitions (`user`, `name`, `category`, `isFavorite` boolean, strict `items[]` with `foodId`, `foodNameSnapshot`, `quantity`, `unit`; max 30 items). Redundant calculated macro totals are intentionally **not** persisted on templates.
   - `NutritionEntry` adds optional, backwards-compatible `foodId`, `mealGroupId`, and `mealCategory` fields so quick-logged meals group cleanly and verify live food availability while preserving legacy records and immutable macro snapshots untouched.
2. **Deterministic Nutrition Calculation & Unknown Values:**
   - `FoodService.calculateMacrosForFood()` is the single backend calculation path reused by `calculateMacros()`, template reads, and `quickLogMeal()`.
   - Missing/deleted foods or incompatible units return explicit availability flags (`unavailable_food` / `incompatible_unit`) with `preview: null` and template `totals: null` (never silently `0`). Quick-log refuses to persist incomplete/unavailable items (`404`/`400`) before any insert occurs. No LLM is ever called for saved or recent meals.
3. **Recent Meals Derivation & Historical Immutability:**
   - `GET /api/nutrition/recent-meals` scans a bounded slice of real `NutritionEntry` rows, groups multi-item entries by `(date, mealGroupId)` (keeping legacy single entries distinct), deduplicates by normalized item signature, returns immutable logged totals, and attaches live catalog availability metadata for scaling previews.
   - Editing or deleting a `MealTemplate` or changing a `Food` document never modifies existing `NutritionEntry` documents.
4. **Idempotent Quick-Log & Offline Boundary:**
   - `POST /api/nutrition/quick-log` validates all items strictly, inserts all new entries via `insertMany`, downgrades confirmed-complete days via `downgradeCompleteToPartial()`, and deduplicates repeated taps/retries via `IdempotencyRecord` (`meal-log:<clientRequestId>`, atomic lease reclaim, `409 IDEMPOTENCY_KEY_REUSE` on payload mismatch).
   - `client/src/lib/syncQueue.ts` remains workout-session-only; the UI displays an explicit non-blocking online requirement for template management and quick-logging when offline rather than introducing a second queue.

---

## 15. Offline-First Nutrition Logging & Synchronization Architecture (M4.3)

1. **Dual-Store Per-User IndexedDB Isolation:**
   - **Outbox (`bodyforge:nutrition-outbox:v1:<userId>`):** Durable schema-v1 queue managed by [`nutritionOutbox.ts`](../client/src/lib/nutritionOutbox.ts) storing typed `create_entry` and `quick_log_meal` mutations with stable `clientRequestId`, intended `date` (`YYYY-MM-DD`), `timezone`, non-authoritative `catalogSnapshot` (carrying deterministic `v1|...` fingerprint), lease fields (`leaseOwner`, `leaseExpiresAt`), retry metadata (`attemptCount`, `nextRetryAt`), and machine-readable `conflicts[]`. Zero JWTs or passwords are stored.
   - **Offline Read Cache (`bodyforge:nutrition-cache:v1:<userId>`):** Managed by [`nutritionOfflineCache.ts`](../client/src/lib/nutritionOfflineCache.ts) with bounded caps (`100` foods, `50` templates, `20` recent meals, `7` days) and per-user write serialization (`withCacheWriteLock`) preventing concurrent read-modify-write clobbering. Offline-capable queries opt into `networkMode: "always"` so TanStack Query runs cache fallbacks even when `navigator.onLine` is `false`.
   - [`syncQueue.ts`](../client/src/lib/syncQueue.ts) remains strictly workout-session-only.
2. **Account Isolation & Offline Restart Recovery:**
   - `AuthContext` persists only the non-secret `bodyforge:last-verified-user-id` while online-verified and clears it on logout or `401`/`403`/`404`.
   - Logout calls `setNutritionSyncUserId(null, { canSync: false })` — clearing in-memory state and pausing sync while **preserving** the original user's IndexedDB outbox so re-login recovers pending entries and switching accounts never leaks or cross-submits entries.
   - On offline cold start (`getProfile()` fails transiently), `AuthContext` hydrates `lastVerifiedUserId` in read-only/queued mode (`canSync: false`), allowing cached access and offline queueing without sending sync traffic until verified online.
   - Switching accounts while an earlier user's flush is exiting tracks `inFlightFlush.epoch` so the new account awaits exit and starts a clean flush rather than coalescing onto the superseded promise.
3. **Retry State Machine & Lifecycle Coordination:**

```mermaid
stateDiagram-v2
    [*] --> queued : Persist to IDB
    queued --> syncing : Lease acquired (30s)
    syncing --> synced : HTTP 200/201 (canonical records)
    syncing --> retry_wait : Network / 408 / 429 / 5xx / lease busy
    syncing --> queued : HTTP 401 (authRequired pause) or stale lease recovered
    syncing --> needs_review : 404 missing / 409 catalog changed / 400 / 422 / 409 key reuse
    retry_wait --> syncing : Backoff/Retry-After elapsed or manual retry
    needs_review --> queued : User resolves (fresh clientRequestId)
    synced --> [*] : Pruned after 24h or >50 completed
```

   - Single-flight FIFO processor coordinated by [`NutritionSyncBridge.tsx`](../client/src/components/nutrition/NutritionSyncBridge.tsx), reusing M3's `subscribeToAppLifecycle()` (`appStateChange`/`resume` on native, `visibilitychange` on web), `online`/`offline` events, Web Locks (`bodyforge-nutrition-sync-lock`), per-user IndexedDB write serialization (`withOutboxWriteLock` + atomic `claimNextOutboxRecord`), exponential backoff (`2s` base, `5m` cap, `[0.8, 1.2]` jitter), and `Retry-After` parsing (`1s`–`15m`).
   - Continues processing independent valid items after a `needs_review` failure.
4. **Cross-Runtime Catalog Fingerprinting, Idempotency Fencing & Atomic Transactions:**
   - [`buildFoodCatalogFingerprint()`](../server/src/services/food.service.ts) and [`foodCatalogFingerprint.ts`](../client/src/utils/foodCatalogFingerprint.ts) emit an identical deterministic string `v1|<baseQuantity>|<baseUnit>|<cal>|<p>|<c>|<f>|<sortedServings>` without schema migrations.
   - Shared [`server/src/utils/idempotency.ts`](../server/src/utils/idempotency.ts) wraps `IdempotencyRecord` for both `POST /api/nutrition` (`nutrition-entry:<id>`) and `POST /api/nutrition/quick-log` (`meal-log:<id>`), enforcing cryptographically random `ownerToken` fencing, pre-reclaim `requestHash` validation, 3-attempt CAS lease reclamation, 30s leases, 7-day retention, `200` replay, `409 IDEMPOTENCY_KEY_REUSE`, `409 IDEMPOTENCY_LEASE_LOST`, and `UnknownTransactionCommitResult` lease retention.
   - Both single-entry creation and multi-item quick-log keep food resolution, fingerprint verification, and server-side macro calculation (`FoodService.calculateMacrosForFood()`) **outside** the transaction, and run entry insertion, `downgradeCompleteToPartial()`, and fenced idempotency completion inside a single MongoDB `session.withTransaction()` (also transactional when `clientRequestId` is omitted). Client-submitted macros and user IDs are strictly ignored.
   - Quick-log validates **all** items and collects every catalog conflict (`unavailable_food`, `catalog_changed`, `incompatible_unit`) **before** any DB insert so partial meal groups can never occur, releasing the fenced idempotency lease on error.
5. **Optimistic UI Reconciliation, Retention & Limitations:**
   - [`NutritionOutboxPanel.tsx`](../client/src/components/nutrition/NutritionOutboxPanel.tsx) displays pending mutations separately with explicit statuses (`Saved locally — waiting for network`, `Syncing`, `Retry scheduled`, `Needs your attention`) and renders `quick_log_meal` as one grouped card. Upon `200`/`201`, records transition to `synced` and trigger `syncNutritionCachesAfterEntryMutation()`, preventing duplicate entries.
   - `NutritionPage.tsx` and `MealQuickLogModal.tsx` use `resolveSubmissionClientRequestId()` so identical retries reuse the same key while edited resubmissions rotate to a fresh `clientRequestId`.
   - [`NutritionConflictReviewModal.tsx`](../client/src/components/nutrition/NutritionConflictReviewModal.tsx) lets users inspect old vs. current catalog values, confirm updated values, replace deleted foods (online or from cache), adjust quantities/units, or discard. Resubmissions always generate a fresh `clientRequestId`.
   - Synced records are pruned after `24h` or beyond `50` completed items; active/pending/`needs_review` records are never auto-deleted.
   - Offline editing/deleting of existing logged nutrition entries, template CRUD, and AI meal image recognition remain online-only. Physical Android device validation of offline background/resume delivery and OS process kills remains required outside browser/Jest/Playwright tests.
