# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

## Adaptive Mobile UX & Font-Scaling Policy

- **Preserve system scaling:** Never add `text-size-adjust: none`, `@capacitor/text-zoom`, or native WebView `setTextZoom` overrides to suppress user accessibility preferences (`src/index.css` preserves `-webkit-text-size-adjust: 100%; text-size-adjust: 100%;`).
- **Prefer `@container` (`rem`) queries & fluid reflow:** Dense multi-column UI (such as `WorkoutSessionPage` set logger and `WorkoutSessionDetailPage` history tables) wraps sets in `@container` and stacks into card layouts automatically when `containerWidth / rootFontSize` drops below its `rem` threshold (e.g., `@[34rem]:`, `@[30rem]:`).
- **Allow natural wrapping:** Use `min-w-0`, `flex-wrap`, `break-words`, and `min-h-*` rather than `truncate`, `whitespace-nowrap`, `line-clamp-*`, or fixed heights on essential interactive controls and data summaries.
- **Matrix verification:** Run `npx playwright test e2e/responsive.spec.ts` to test `320px`, `360px`, `393px`, and `412px` viewports across `100%`–`200%` font scales. Note that Chromium root-font scaling approximates `rem` scaling and does not substitute for live Android WebView / Display Size testing on a physical device or AVD.

## Flexible Workout Workspace & Progression Targets

- **All-exercise scrollable workspace:** `WorkoutSessionPage` renders every exercise in `session.exercises` simultaneously in planned order rather than behind a one-at-a-time Previous/Next wizard. Users can log sets in any order, skip temporarily, and return without auto-advancement or losing per-set drafts.
- **Planned order vs. execution order:** `session.exercises` preserves the original planned order (`Planned #N`). Optional `executionOrder?: number` is assigned only on the first meaningful set-editing action (weight, valid reps, RIR, adding a set, or completing a set) and persisted via the existing `PATCH /api/workout-sessions/:id` API (`Planned #4 · Performed #2`). Scrolling or tapping overview navigation links only scrolls to the card without saving or assigning an order.
- **Per-exercise isolation:** Reps drafts, RIR drafts, Clear reps focus refs, pending anomaly/rapid confirmation dialogs, and saving indicators (`${exerciseIndex}:${setIdx}`) are keyed per exercise and set.
- **Deterministic progression targets:** Each card displays `ProgressionTargetPreview` directly below its header using the deterministic `GET /api/progression/:exerciseName` React Query cache (`staleTime: 5m`, `refetchOnMount: false`, `refetchOnWindowFocus: false`). Bodyweight exercises render `Bodyweight` instead of `0 kg`, missing history renders baseline guidance without fabricating weights, and API errors degrade gracefully without blocking set logging.
- **Offline persistence:** Updates reuse the existing IndexedDB mutation queue (`src/lib/syncQueue.ts`) scoped to the authenticated user and session, preserving `executionOrder` across queuing, coalescing, and replay.

## Native Android Gym Experience (M3)

- **Plugins (Capacitor 8-compatible, pinned exact):** `@capacitor/app@8.1.3`, `@capacitor/local-notifications@8.3.2`, and `@capacitor-community/keep-awake@8.0.1` alongside `@capacitor/*@8.7.1`.
- **Context-aware hardware back button:** `NativeAppBridge` mounts a single centralized listener (`src/services/nativeApp.service.ts`) with strict priority: dismiss open soft keyboard → dismiss topmost registered overlay/dialog (`useBackOverlay`) → protect active workouts with the Leave Workout confirmation dialog (`Stay in workout` / `Leave workout`, preserving saved & queued sets) → navigate back / fallback parent on nested routes → `App.minimizeApp()` on root routes (never calls `App.exitApp()`).
- **Persistent rest timer & native local notifications:** `useRestTimer` + `src/services/restTimer.service.ts` store versioned session-scoped state (`bodyforge:rest-timer:v1:<sessionId>`) using an absolute `endAt` epoch timestamp as the source of truth. On Android, notifications use channel `workout-rest-timer`, reserved ID `910001`, and monochrome small icon `res/drawable/ic_stat_rest_timer.xml` (`iconColor: "#0891B2"` in `capacitor.config.ts`). Notifications are cancelled on pause, reset, dismiss, completion, and workout completion.
- **Android permissions & exact-alarm behavior:**
  - `POST_NOTIFICATIONS` (Android 13+) and `SCHEDULE_EXACT_ALARM` (Android 12+) are contributed by `@capacitor/local-notifications`'s manifest merger. `USE_EXACT_ALARM` is intentionally **not** added.
  - Notification permission is never requested at app startup; it is only requested after user interaction (starting/auto-starting a timer or tapping **Enable alerts**).
  - Before scheduling, `checkExactNotificationSetting()` is checked. If exact alarms are not granted, scheduling passes `isExactNotification: false` to fall back gracefully to inexact alarms without silently opening Android settings. Users may open system settings explicitly via the **Allow exact timing** button.
  - `allowWhileIdle` is intentionally omitted because Android throttles idle wakeups (~1 per 9 minutes per app), which conflicts with repeated short gym rest intervals.
  - Delivery is **not** guaranteed under force-stop, aggressive OEM battery killers, or Doze maintenance windows; degraded notification states are surfaced transparently without blocking workout logging.
- **Keep screen awake:** `useKeepAwake` activates `@capacitor-community/keep-awake` strictly while an active workout session is foregrounded, independent of the rest timer. It releases idempotently on backgrounding (`pause` / `appStateChange`), route exit, workout completion, and StrictMode unmount races.
- **Web/PWA fallback & testing notes:** Native APIs are feature-gated via `isNativePlatform()` so browser/PWA builds stay clean. Automated Jest and Playwright tests verify state recovery, coordinator precedence, permission fallbacks, and responsive layout; physical Android device/AVD verification is still required for real hardware back gestures, OEM Doze/exact-alarm delivery, notification sound/icon appearance, and screen-timeout wake lock behavior.

## Frictionless Workout Logging (M4.1)

- **Strict separation of concepts:** Each exercise card keeps **Today's Progression Target** (`ProgressionTargetPreview`), **Previous session** (`previous-session-bar-*`), and **Actual logged performance** (editable weight, reps, optional RIR, and completion inputs) visually and semantically separate.
- **Previous-session prefill:** Uses `exercise.progressionInsight.previousSets` captured at session start, falling back cleanly to verified `latestPerformance.sets` from the already-cached `GET /api/progression/:exerciseName` React Query response (zero extra per-set requests). Matching prefers exact `exerciseId` when both sides provide one (rejecting conflicting IDs) and falls back to whitespace-collapsed, lowercased exact name equality (`normalizeExerciseName` / `exercisesMatch`). One-tap **Use previous** populates editable `weight` and `reps` strictly by `setNumber`, handles different set counts without inventing extra sets, formats bodyweight as `Bodyweight`/`BW` (never `0 kg`), preserves manually edited/drafted/completed sets, never copies previous RIR, never marks sets completed, and never assigns `executionOrder` or sends an automatic `PATCH`.
- **Copy previous set:** Sets `2+` expose **Copy set N** (`copy-prev-set-*`, `44px` minimum mobile touch target), copying the preceding set's weight and effective reps (including a valid pending reps draft) without copying `completed` or `rir`, blocking invalid/empty source drafts, and leaving `executionOrder` unassigned on unstarted exercises. Clear reps (`18 → Clear → 8`), RIR, anomaly checks, rapid-completion checks, and offline queuing remain intact.
- **Rest timer shortcuts & customization:** Extends the single M3 timer (`useRestTimer` + `RestTimerCard`) with `60s`, `90s`, and `120s` presets plus an inline **Custom** duration (`10–600s`). Selected durations persist in session-scoped `defaultSeconds` and apply to future resets and post-set auto-starts. Changing a preset while running recalculates `endAt` and reschedules the native notification (reserved ID `910001`), preserving permission checks and exact-alarm fallback.

## Nutrition Meal Templates & Quick Logging (M4.2)

- **Saved meals & favorites:** Users can save multi-item meals (with name, category, and canonical `Food` references) from the catalog, a recent meal, or an existing logged entry. Favorite state lives directly on `MealTemplate.isFavorite` (owner-scoped toggle + Favorites filter; no separate favorites collection).
- **Recent meals:** Derived directly from real `NutritionEntry` logs via `GET /api/nutrition/recent-meals`, grouping multi-item quick logs by `mealGroupId` and deduplicating repeated meal signatures without duplicating history storage or inventing nutrition values.
- **Preview, scaling & deterministic quick-log:** `MealQuickLogModal` previews every item, supports `0.5×`–`2×` portion scaling (warning instead of producing fractional count units), recalculates totals deterministically using `computeCandidateMacroPreview`, and submits through `POST /api/nutrition/quick-log` with a per-modal `clientRequestId` (`IdempotencyRecord` dedupe) so repeated taps never duplicate log entries.
- **Offline behavior:** `src/lib/syncQueue.ts` remains strictly workout-session-only. Template management and quick-logging display an explicit non-blocking online requirement when offline instead of silently failing or creating a second offline queue.
- **Historical immutability:** Quick-logging always creates new `NutritionEntry` snapshots with fresh `mealGroupId`. Editing or deleting templates or updating catalog foods never alters past nutrition logs; unavailable foods display explicit unknown states instead of `0`.

## Offline-First Nutrition Logging & Synchronization (M4.3)

- **Durable typed outbox (`src/lib/nutritionOutbox.ts`):** Persists schema-v1 nutrition mutations (`create_entry`, `quick_log_meal`) under per-user IndexedDB keys (`bodyforge:nutrition-outbox:v1:<userId>`) via `idb-keyval` **before** reporting `"Saved locally — waiting for network"`. All read-modify-write mutations and lease claims are serialized per user via `withOutboxWriteLock`. No JWT tokens or secrets are stored in the outbox.
- **Per-user offline cache (`src/lib/nutritionOfflineCache.ts`):** Bounded per-user IndexedDB cache (`bodyforge:nutrition-cache:v1:<userId>`, capped at `100` foods, `50` templates, `20` recent meals, and `7` days) with a per-user write lock (`withCacheWriteLock`) so concurrent queries cannot clobber each other. Offline-capable queries use `networkMode: "always"` so TanStack Query resolves cached fallbacks while offline.
- **Account isolation & logout:** Logout and `401`/`403`/`404` clear `token` and `bodyforge:last-verified-user-id`, hide User A's records from memory, and pause sync **without** deleting User A's durable IndexedDB outbox. Re-login recovers User A's queue; switching to User B never displays or syncs User A's entries. Offline app startup hydrates `lastVerifiedUserId` in read-only/queued mode (`canSync: false`) until `/api/users/me` succeeds online.
- **Synchronization engine & conflict resolution:** Single-flight FIFO processor with Web Locks multi-tab exclusivity (`bodyforge-nutrition-sync-lock`), durable 30s per-record leases (`leaseOwner`/`leaseExpiresAt`), exponential backoff with bounded jitter, `Retry-After` handling for `429`, `401` pause, and M3 `subscribeToAppLifecycle` resume triggers. `NutritionOutboxPanel` displays grouped pending meals as one logical unit; `NutritionConflictReviewModal` compares old snapshots vs. current catalog values and assigns a fresh `clientRequestId` on intentional resubmission.
- **Idempotency key safety:** Retrying the exact same manual entry or quick-log payload reuses `clientRequestId` for safe replay; editing any payload field after a prior attempt rotates to a fresh `clientRequestId` (`resolveSubmissionClientRequestId`).
- **Online-only boundaries:** Template CRUD (create/edit/delete/favorite), editing or deleting existing logged nutrition entries, and AI meal image recognition remain explicitly online-only; cached templates and recent meals remain previewable and queueable offline.
- **Retention & cleanup:** Synced records are pruned after `24h` or beyond `50` completed items. `queued`, `syncing`, `retry_wait`, and `needs_review` items are never deleted automatically.

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
