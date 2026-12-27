import { test, expect, type Page, type Route } from "@playwright/test";

interface ViewportCase {
  name: string;
  width: number;
  height: number;
}

const CORE_VIEWPORTS: readonly ViewportCase[] = [
  { name: "small-phone", width: 320, height: 640 },
  { name: "android-phone", width: 360, height: 800 },
  { name: "iphone", width: 390, height: 844 },
  { name: "pixel", width: 412, height: 915 },
  { name: "tablet-portrait", width: 768, height: 1024 },
  { name: "small-laptop", width: 1024, height: 768 },
  { name: "laptop-hd", width: 1280, height: 720 },
  { name: "windows-laptop", width: 1366, height: 768 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "large-desktop", width: 1920, height: 1080 },
];

const LANDSCAPE_VIEWPORTS: readonly ViewportCase[] = [
  { name: "phone-landscape", width: 640, height: 360 },
  { name: "iphone-landscape", width: 844, height: 390 },
];

const FEATURE_ROUTES: readonly string[] = [
  "/dashboard",
  "/workouts",
  "/workouts/new",
  "/workouts/history",
  "/workouts/session/session-done-1/detail",
  "/activities",
  "/coach",
  "/nutrition",
  "/progress",
  "/programs",
  "/programs/builder",
  "/programs/prog-1/analytics",
  "/profile",
  "/onboarding",
  "/workouts/session/session-1",
];

const MOCK_USER = {
  id: "user-1",
  name: "Jordan Avery",
  email: "jordan.avery.responsive.test@bodyforge.example",
  height: 178,
  weight: 76,
  age: 29,
  gender: "male",
  activityLevel: "moderately_active",
  fitnessGoal: "build_muscle",
};

const MOCK_EXERCISES = [
  {
    id: "ex-bench",
    name: "Barbell Bench Press",
    category: "strength",
    equipment: "barbell",
    primaryMuscles: ["chest"],
    secondaryMuscles: ["triceps", "shoulders"],
    activityType: "strength",
    bodyParts: ["chest", "arms", "shoulders"],
    targetMuscles: ["chest", "triceps", "shoulders"],
    difficulty: "intermediate",
    instructions: ["Lower bar to mid-chest and press up."],
  },
  {
    id: "ex-squat",
    name: "Barbell Back Squat",
    category: "strength",
    equipment: "barbell",
    primaryMuscles: ["quadriceps"],
    secondaryMuscles: ["glutes", "hamstrings"],
    activityType: "strength",
    bodyParts: ["legs", "back"],
    targetMuscles: ["quadriceps", "glutes", "hamstrings"],
    difficulty: "intermediate",
    instructions: ["Squat cleanly to parallel."],
  },
];

const MOCK_WORKOUT = {
  id: "workout-1",
  _id: "workout-1",
  name: "Upper Body Strength A",
  description: "Heavy barbell push and pull compounds",
  createdAt: "2026-12-01T10:00:00.000Z",
  exercises: [
    { name: "Barbell Bench Press", sets: 3, reps: 8, weight: 80 },
    { name: "Barbell Back Squat", sets: 3, reps: 5, weight: 110 },
  ],
};

const MOCK_ACTIVE_SESSION = {
  id: "session-1",
  _id: "session-1",
  workout: { _id: "workout-1", id: "workout-1", name: "Upper Body Strength A" },
  status: "in_progress",
  startedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
  updatedAt: new Date().toISOString(),
  exercises: [
    {
      exerciseName: "Barbell Bench Press",
      plannedSets: 3,
      plannedReps: 8,
      plannedWeight: 80,
      sets: [
        { setNumber: 1, weight: 80, reps: 8, completed: true },
        { setNumber: 2, weight: 80, reps: 8, completed: false },
      ],
      progressionInsight: {
        previousWeight: 77.5,
        previousReps: 8,
        reason: "Add 2.5 kg since all 3 sets succeeded last session.",
      },
    },
  ],
};

const MOCK_COMPLETED_SESSION = {
  ...MOCK_ACTIVE_SESSION,
  id: "session-done-1",
  _id: "session-done-1",
  status: "completed",
  completedAt: new Date(Date.now() - 86_400_000).toISOString(),
};

const MOCK_ACTIVITIES = [
  {
    id: "act-run",
    slug: "outdoor-running",
    name: "Outdoor Running",
    description: "Outdoor road or trail running session with distance and pace.",
    activityType: "cardio",
    trackingProfile: "continuous_cardio",
    supportedMetrics: ["duration", "distance", "pace", "speed", "cadence"],
    inputMode: "device_optional",
    isActive: true,
  },
  {
    id: "act-stretch",
    slug: "static-stretching",
    name: "Static Stretching",
    description: "Focused full-body mobility and flexibility work.",
    activityType: "mobility",
    trackingProfile: "timed_mobility",
    supportedMetrics: ["duration", "perceived_exertion"],
    inputMode: "manual",
    isActive: true,
  },
];

async function installMockApi(page: Page) {
  await page.route("**/api/**", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;

    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });

    if (pathname === "/api/users/me/profile") return ok({ user: MOCK_USER });
    if (pathname === "/api/workout-sessions/active") return ok({ session: null });
    if (pathname === "/api/workout-sessions/session-1") return ok({ session: MOCK_ACTIVE_SESSION });
    if (
      pathname === "/api/workout-sessions/session-1/detail" ||
      pathname === "/api/workout-sessions/session-done-1"
    ) {
      return ok({ session: MOCK_COMPLETED_SESSION });
    }
    if (pathname === "/api/workout-sessions") {
      return ok({ sessions: [MOCK_COMPLETED_SESSION], total: 1, page: 1, limit: 20 });
    }
    if (pathname === "/api/workouts/recommendation/today") return ok({ recommendation: null });
    if (pathname === "/api/workouts") return ok({ workouts: [MOCK_WORKOUT] });
    if (pathname.startsWith("/api/workouts/")) return ok({ workout: MOCK_WORKOUT });

    if (pathname === "/api/exercises") {
      return ok({ exercises: MOCK_EXERCISES, total: 2, page: 1, limit: 20, totalPages: 1 });
    }

    if (pathname === "/api/programs/active/today") {
      return ok({
        schedule: {
          hasActiveProgram: true,
          programId: "prog-1",
          currentWeek: 0,
          currentDay: 0,
          workout: MOCK_WORKOUT,
          isCompletedToday: false,
          isRestDay: false,
          isProgramFinished: false,
        },
      });
    }
    if (pathname === "/api/programs") {
      return ok({
        programs: [
          {
            id: "prog-1",
            name: "Foundations Push/Pull/Legs",
            goal: "Build lean mass and strength cleanly",
            status: "active",
            weeks: [
              {
                days: Array.from({ length: 7 }, (_, dayIndex) => ({
                  dayIndex,
                  workoutId: dayIndex % 2 === 0 ? "workout-1" : null,
                })),
              },
            ],
          },
        ],
      });
    }
    if (pathname === "/api/programs/prog-1/analytics") {
      return ok({
        adherence: { scheduledDaysElapsed: 6, completedSessions: 5, percentage: 83 },
        volume: {
          totalCompletedSets: 36,
          totalReps: 312,
          exerciseVolume: [
            { exerciseName: "Barbell Bench Press", completedSets: 18, totalReps: 144, loadVolume: 11520 },
          ],
        },
      });
    }

    if (pathname === "/api/activities") {
      return ok({ activities: MOCK_ACTIVITIES, total: 2, page: 1, limit: 50, totalPages: 1 });
    }
    if (pathname === "/api/activity-sessions") {
      return ok({
        sessions: [
          {
            id: "asess-1",
            activityDefinitionId: "act-run",
            activitySlug: "outdoor-running",
            activityName: "Outdoor Running",
            activityType: "cardio",
            trackingProfile: "continuous_cardio",
            status: "completed",
            entryMode: "manual",
            recordingSource: "manual",
            startedAt: "2026-12-17T07:00:00.000Z",
            completedAt: "2026-12-17T07:32:00.000Z",
            abandonedAt: null,
            durationSeconds: 1920,
            metrics: { distanceMeters: 5200, perceivedExertion: 7 },
            derivedMetrics: { averagePaceSecondsPerKm: 369, averageSpeedMetersPerSecond: 2.71 },
          },
        ],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      });
    }

    if (pathname === "/api/conversations") {
      return ok({
        conversations: [
          {
            _id: "conv-1",
            title: "Bench Progression Strategy",
            lastMessageAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });
    }
    if (pathname === "/api/conversations/conv-1/messages") {
      return ok({
        messages: [
          { id: "m1", role: "user", content: "How should I progress my bench press?", createdAt: new Date().toISOString() },
          {
            id: "m2",
            role: "assistant",
            content: "Aim for **3x8 at 80 kg**. When all sets succeed with solid bar speed, add 2.5 kg next session.",
            createdAt: new Date().toISOString(),
          },
        ],
      });
    }
    if (pathname.startsWith("/api/conversations/conv-1")) {
      return ok({ conversation: { _id: "conv-1", title: "Bench Progression Strategy" } });
    }

    if (pathname === "/api/nutrition/today-overview") {
      return ok({
        nutrition: { calories: 1850, protein: 145, carbs: 205, fat: 52 },
        targets: { calories: 2400, protein: 160 },
        progress: { caloriesPercent: 77, proteinPercent: 91 },
        workout: { hasWorkout: true, workoutName: "Upper Body Strength A" },
        status: { calories: "on_track", protein: "on_track" },
      });
    }
    if (pathname === "/api/nutrition/history") {
      return ok({
        averageCalories: 2150,
        averageProtein: 152,
        averageCarbs: 230,
        averageFat: 64,
        days: [
          { date: "2026-12-12", calories: 2100, protein: 150, carbs: 220, fat: 62 },
          { date: "2026-12-13", calories: 2200, protein: 155, carbs: 240, fat: 66 },
        ],
      });
    }
    if (pathname === "/api/nutrition") {
      return ok([
        {
          _id: "nut-1",
          foodName: "Grilled Chicken Bowl",
          quantity: 350,
          unit: "g",
          calories: 560,
          protein: 52,
          carbs: 48,
          fat: 14,
        },
      ]);
    }
    if (pathname === "/api/nutrition/meal-templates") {
      return ok({ templates: [], total: 0, page: 1, limit: 50, totalPages: 1 });
    }
    if (pathname === "/api/nutrition/recent-meals") {
      return ok([]);
    }

    if (pathname === "/api/progress/summary") {
      return ok({
        summary: {
          currentWeight: 76.2,
          startingWeight: 78.5,
          weightChange: -2.3,
          weightChangePercentage: -2.9,
          trend: "losing",
          totalEntries: 2,
        },
      });
    }
    if (pathname === "/api/progress") {
      return ok({
        history: [
          { _id: "prog-e2", date: "2026-12-17", weight: 76.2, bodyFatPercentage: 14.5 },
          { _id: "prog-e1", date: "2026-12-10", weight: 77.0, bodyFatPercentage: 15.1 },
        ],
      });
    }

    if (pathname.startsWith("/api/progression/")) {
      const exerciseName = decodeURIComponent(pathname.replace("/api/progression/", ""));
      if (exerciseName.toLowerCase().includes("pull up")) {
        return ok({
          exerciseName,
          recommendation: { weight: 0, sets: 3, minReps: 10, maxReps: 14 },
          reason: "Great progress on reps. Increase your rep target while staying bodyweight.",
          confidence: "medium",
          basedOnSessions: 2,
          latestPerformance: {
            weight: 0,
            setsCompleted: 2,
            totalReps: 22,
            sets: [
              { setNumber: 1, weight: 0, reps: 12 },
              { setNumber: 2, weight: 0, reps: 10 },
            ],
          },
        });
      }
      if (exerciseName.toLowerCase().includes("cable fly")) {
        return ok({
          exerciseName,
          recommendation: null,
          reason: "No previous performance data for this exercise yet.",
          confidence: "low",
          basedOnSessions: 0,
          latestPerformance: null,
        });
      }
      return ok({
        exerciseName,
        recommendation: { weight: 62.5, sets: 3, minReps: 10, maxReps: 12 },
        reason: "Your estimated strength improved compared with the previous session.",
        confidence: "high",
        basedOnSessions: 5,
        latestPerformance: {
          weight: 60,
          setsCompleted: 3,
          totalReps: 33,
          sets: [
            { setNumber: 1, weight: 60, reps: 12 },
            { setNumber: 2, weight: 60, reps: 11 },
            { setNumber: 3, weight: 60, reps: 10 },
          ],
        },
      });
    }

    if (pathname.startsWith("/api/analytics/workout-activity")) {
      return ok({ totalWorkouts: 12, totalWorkoutDays: 9, calendar: [] });
    }
    if (pathname.startsWith("/api/analytics/dashboard")) {
      return ok({
        summary: { totalWorkouts: 12, totalVolume: 18500, totalExercises: 42, currentStreak: 4 },
        recentWorkouts: [
          {
            id: "rw-1",
            workoutName: "Upper Body Strength A",
            completedAt: new Date(Date.now() - 86_400_000).toISOString(),
            exerciseCount: 5,
            totalVolume: 5400,
          },
        ],
      });
    }
    if (pathname.startsWith("/api/analytics/readiness")) {
      return ok({
        overallScore: 76,
        status: "ready",
        recommendation: {
          muscleGroups: ["Quadriceps", "Hamstrings", "Glutes", "Upper Back"],
          reason:
            "Chest shows residual fatigue from pressing volume yesterday, while lower-body prime movers recovered well with 48h rest and strong sleep efficiency—focus today on controlled compound lower-body progression.",
        },
      });
    }
    if (pathname.startsWith("/api/analytics/coaching")) {
      return ok({
        summary:
          "Readiness is solid at 76 and recent pull/upper recovery supports a crisp lower-body hypertrophy stimulus while keeping chest fresh until tomorrow.",
        primaryAction:
          "Prioritize Quadriceps + Hamstrings compounds today and hit at least 150 g protein across 3–4 spaced meals with steady hydration before bed.",
        trainingGuidance: {
          status: "ready",
          recommendation: "Execute heavy back squats and Romanian deadlifts within RIR 2.",
        },
        nutritionGuidance: {
          status: "needs_attention",
          recommendation: "Add 40 g lean protein at dinner to hit daily recovery target.",
        },
        progressInsight: {
          observation: "Average volume load climbed 3.8% over the past two weeks.",
        },
      });
    }
    if (pathname.startsWith("/api/analytics/personal-records")) {
      return ok({
        personalRecords: [
          {
            exerciseName: "Barbell Bench Press",
            totalSessions: 8,
            heaviestWeight: 85,
            weightImprovementPercent: 12.5,
            bestReps: 10,
            bestSessionVolume: 2100,
            lastPerformedAt: "2026-12-16T10:00:00.000Z",
          },
        ],
        insights: [{ title: "Strongest Lift", exerciseName: "Barbell Bench Press", value: "85 kg" }],
      });
    }
    if (pathname.startsWith("/api/analytics/daily-summary")) {
      return ok({
        summary: "Solid consistency this week. Protein and recovery readiness support progression today.",
        topPositive: "Protein adherence at 91% of daily target.",
        mainAttention: "Stay hydrated before evening session.",
        nextAction: "Complete Upper Body Strength A at 80 kg.",
      });
    }
    if (pathname.startsWith("/api/analytics/")) {
      return ok({
        summary: "All training and recovery signals look steady.",
        positives: ["Consistent training cadence"],
        attention: ["Keep progressive overload steady"],
        nextAction: "Follow today's planned sets.",
      });
    }

    return ok({});
  });
}

async function seedAuthenticatedSession(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem("token", "mock-playwright-jwt-token");
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => {
    const innerWidth = window.innerWidth;
    const offenders: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const htmlEl = el as HTMLElement;
      if (htmlEl.closest(".overflow-x-auto")) continue;
      const style = window.getComputedStyle(htmlEl);
      if (style.position === "fixed" || style.display === "none") continue;
      const rect = htmlEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.right > innerWidth + 1) {
        const tag = htmlEl.tagName.toLowerCase();
        const cls = typeof htmlEl.className === "string" ? htmlEl.className.slice(0, 60) : "";
        const txt = (htmlEl.textContent || "").trim().slice(0, 30);
        offenders.push(`${tag}[right=${Math.round(rect.right)}](${cls}):"${txt}"`);
        if (offenders.length >= 5) break;
      }
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      offenders,
    };
  });
  expect(
    overflow.scrollWidth,
    `Horizontal overflow on ${contextLabel}: scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}; offenders=${overflow.offenders.join(" | ")}`
  ).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

async function waitForPageSettled(page: Page) {
  await page.locator("main h1:visible, main h2:visible").first().waitFor({ state: "visible" });
}

test.describe("Cross-Device Responsive Layout Matrix", () => {
  test("Public routes (Home, Login, Register) fit cleanly with zero horizontal overflow across key viewports", async ({
    page,
  }) => {
    const publicViewports = [
      CORE_VIEWPORTS[0],
      CORE_VIEWPORTS[2],
      CORE_VIEWPORTS[4],
      CORE_VIEWPORTS[6],
      CORE_VIEWPORTS[9],
    ];

    for (const vp of publicViewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const routePath of ["/", "/login", "/register"]) {
        await page.goto(routePath, { waitUntil: "domcontentloaded" });
        await page.locator("h1:visible, h2:visible").first().waitFor({ state: "visible" });
        await assertNoHorizontalOverflow(page, `${routePath} @ ${vp.name}`);
      }
    }
  });

  for (const vp of [...CORE_VIEWPORTS, ...LANDSCAPE_VIEWPORTS]) {
    test(`Viewport ${vp.name} (${vp.width}x${vp.height}) renders adaptive shell & all 15 protected routes without overflow`, async ({
      page,
    }) => {
      await installMockApi(page);
      await seedAuthenticatedSession(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });

      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await waitForPageSettled(page);

      if (vp.width < 640) {
        const bottomNav = page.getByRole("navigation", {
          name: "Mobile bottom navigation",
        });
        await expect(bottomNav).toBeVisible();
        await expect(
          page.getByRole("complementary", { name: "Desktop navigation" })
        ).toBeHidden();
        await expect(
          page.getByRole("complementary", { name: "Tablet navigation" })
        ).toBeHidden();

        const items = bottomNav.locator("a, button");
        const itemCount = await items.count();
        expect(itemCount).toBe(5);
        const navLabels = await items.evaluateAll((els) =>
          els.map((el) => (el.textContent || "").trim())
        );
        expect(navLabels).toEqual(["Home", "Workouts", "Activities", "Coach", "More"]);

        for (let i = 0; i < itemCount; i++) {
          const itemBox = await items.nth(i).boundingBox();
          expect(itemBox).not.toBeNull();
          expect(itemBox!.x).toBeGreaterThanOrEqual(-1);
          expect(itemBox!.x + itemBox!.width).toBeLessThanOrEqual(vp.width + 1);
          expect(itemBox!.height).toBeGreaterThanOrEqual(44);
        }
      } else if (vp.width < 1024) {
        const tabletRail = page.getByRole("complementary", {
          name: "Tablet navigation",
        });
        await expect(tabletRail).toBeVisible();
        await expect(
          page.getByRole("navigation", { name: "Mobile bottom navigation" })
        ).toBeHidden();
      } else {
        const sidebar = page.getByRole("complementary", {
          name: "Desktop navigation",
        });
        await expect(sidebar).toBeVisible();
        const containerBox = await page.locator("main.bf-page-container").boundingBox();
        expect(containerBox?.width ?? 0).toBeLessThanOrEqual(1441);
      }

      for (const routePath of FEATURE_ROUTES) {
        await page.goto(routePath, { waitUntil: "domcontentloaded" });
        await waitForPageSettled(page);
        await assertNoHorizontalOverflow(
          page,
          `${routePath} @ ${vp.name} (${vp.width}x${vp.height})`
        );

        const bodyBg = await page.evaluate(
          () => getComputedStyle(document.body).backgroundColor
        );
        expect(bodyBg).not.toBe("rgb(2, 6, 23)");
      }
    });
  }

  test("Mobile More drawer, touch targets, modals, and keyboard viewport resilience at 320x640", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);
    await page.setViewportSize({ width: 320, height: 640 });

    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    const moreButton = page.getByRole("button", { name: /More navigation/i });
    const moreRect = await moreButton.boundingBox();
    expect(moreRect?.height ?? 0).toBeGreaterThanOrEqual(44);

    await moreButton.click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();

    await drawer.getByRole("link", { name: /Nutrition/i }).click();
    await expect(page).toHaveURL(/\/nutrition/);
    await expect(
      page.getByRole("button", { name: /More navigation \(active section\)/i })
    ).toHaveAttribute("data-more-active", "true");

    // ExerciseSelector modal fits cleanly on 320x640 phone
    await page.goto("/workouts/new", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await page.getByRole("button", { name: "Select Exercise" }).click();
    await expect(page.getByRole("dialog", { name: "Select exercise" })).toBeVisible();
    await assertNoHorizontalOverflow(page, "ExerciseSelector @ 320x640");
    await page.getByRole("button", { name: "Close exercise selector" }).click();

    // Activities manual log modal fits cleanly on 320x640 phone
    await page.goto("/activities", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await page.getByRole("button", { name: /Log Past Activity/i }).click();
    await expect(page.getByRole("dialog", { name: /Log Past Activity Session/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, "ManualActivityLogModal @ 320x640");

    // Live workout session fits 320x640 and survives shrunk keyboard height
    await page.goto("/workouts/session/session-1", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await assertNoHorizontalOverflow(page, "LiveWorkout @ 320x640");
    const finishBtn = page.getByRole("button", { name: "Finish Workout" });
    await expect(finishBtn).toBeVisible();
    const finishBox = await finishBtn.boundingBox();
    expect((finishBox?.y ?? 0) + (finishBox?.height ?? 0)).toBeLessThanOrEqual(641);

    // Simulate soft keyboard viewport height reduction while focusing reps input
    await page.getByTestId("reps-input-0-2").focus();
    await page.setViewportSize({ width: 320, height: 340 });
    await page.waitForTimeout(180);
    await assertNoHorizontalOverflow(page, "LiveWorkout keyboard open @ 320x340");
  });

  test("Text scaling / 200% zoom resilience preserves layout without horizontal clipping", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    await page.setViewportSize({ width: 640, height: 720 });
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.style.fontSize = "20px";
      });
    });

    for (const routePath of ["/dashboard", "/workouts", "/activities", "/nutrition", "/progress"]) {
      await page.goto(routePath, { waitUntil: "domcontentloaded" });
      await waitForPageSettled(page);
      await assertNoHorizontalOverflow(page, `LargeText 20px ${routePath} @ 640x720`);
    }
  });

  test("Second-pass geometry & UX regressions: Dashboard cards, Progress tabs, AI Coach keyboard & Meal upload multipart/errors", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    // 1 & 3. Dashboard readiness/coach text containment & exact 5-item mobile bar across phone widths
    for (const phoneVp of [
      { name: "large-display-320", width: 320, height: 640, dpr: 3 },
      { name: "default-display-360", width: 360, height: 800, dpr: 3 },
      { name: "iphone-390", width: 390, height: 844, dpr: 3 },
      { name: "small-display-412", width: 412, height: 915, dpr: 2.625 },
    ]) {
      await page.setViewportSize({ width: phoneVp.width, height: phoneVp.height });
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await waitForPageSettled(page);

      const readinessCard = page.getByTestId("readiness-card");
      const readinessReason = page.getByTestId("readiness-reason");
      await expect(readinessReason).toBeVisible();
      const rCardBox = await readinessCard.boundingBox();
      const rReasonBox = await readinessReason.boundingBox();
      expect(rCardBox).not.toBeNull();
      expect(rReasonBox).not.toBeNull();
      expect(rCardBox!.x).toBeGreaterThanOrEqual(-1);
      expect(rCardBox!.x + rCardBox!.width).toBeLessThanOrEqual(phoneVp.width + 1);
      expect(rReasonBox!.x).toBeGreaterThanOrEqual(rCardBox!.x - 1);
      expect(rReasonBox!.x + rReasonBox!.width).toBeLessThanOrEqual(rCardBox!.x + rCardBox!.width + 1);

      const coachCard = page.getByTestId("coach-card");
      const coachSummary = page.getByTestId("coach-summary");
      const coachAction = page.getByTestId("coach-primary-action");
      await expect(coachAction).toBeVisible();
      const cCardBox = await coachCard.boundingBox();
      const cSumBox = await coachSummary.boundingBox();
      const cActBox = await coachAction.boundingBox();
      expect(cCardBox).not.toBeNull();
      expect(cSumBox).not.toBeNull();
      expect(cActBox).not.toBeNull();
      expect(cCardBox!.x + cCardBox!.width).toBeLessThanOrEqual(phoneVp.width + 1);
      expect(cSumBox!.x + cSumBox!.width).toBeLessThanOrEqual(cCardBox!.x + cCardBox!.width + 1);
      expect(cActBox!.x + cActBox!.width).toBeLessThanOrEqual(cCardBox!.x + cCardBox!.width + 1);

      // 2. Progress tabs: all 3 tabs visible & unclipped on every phone width
      await page.goto("/progress", { waitUntil: "domcontentloaded" });
      await waitForPageSettled(page);
      const tablist = page.getByRole("tablist", { name: "Progress sections" });
      await expect(tablist).toBeVisible();
      const tabs = tablist.locator('[role="tab"]');
      expect(await tabs.count()).toBe(3);
      for (let t = 0; t < 3; t++) {
        const tBox = await tabs.nth(t).boundingBox();
        expect(tBox).not.toBeNull();
        expect(tBox!.x).toBeGreaterThanOrEqual(0);
        expect(tBox!.x + tBox!.width).toBeLessThanOrEqual(phoneVp.width + 1);
        expect(tBox!.height).toBeGreaterThanOrEqual(44);
      }
      await page.getByRole("tab", { name: /Personal Records/i }).click();
      await expect(page.getByRole("tab", { name: /Personal Records/i })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await assertNoHorizontalOverflow(page, `Progress PRs @ ${phoneVp.name}`);
    }

    // 5. AI Coach composer keyboard lifecycle on 360x800 phone
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/coach", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    const input = page.locator("#ai-chat-input");
    const sendBtn = page.getByRole("button", { name: "Send message" });
    const mobileNav = page.getByRole("navigation", { name: "Mobile bottom navigation" });
    await expect(input).toBeVisible();
    await expect(sendBtn).toBeVisible();
    await expect(mobileNav).toBeVisible();

    const preNavBox = await mobileNav.boundingBox();
    const preSendBox = await sendBtn.boundingBox();
    expect(preSendBox!.y + preSendBox!.height).toBeLessThanOrEqual(preNavBox!.y + 1);

    await input.click();
    await input.fill("Keep shoulder joints warm on heavy incline press");
    await page.setViewportSize({ width: 360, height: 390 });
    await page.waitForTimeout(200);

    await expect(mobileNav).toBeHidden();
    const openSendBox = await sendBtn.boundingBox();
    const openInputBox = await input.boundingBox();
    expect(openInputBox).not.toBeNull();
    expect(openSendBox).not.toBeNull();
    expect(openSendBox!.y + openSendBox!.height).toBeLessThanOrEqual(391);
    expect(await input.inputValue()).toBe("Keep shoulder joints warm on heavy incline press");

    await input.blur();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(200);
    await expect(mobileNav).toBeVisible();
    expect(await input.inputValue()).toBe("Keep shoulder joints warm on heavy incline press");

    // 4. Meal photo upload multipart headers, Auth JWT, & HTTP error discrimination
    let lastContentType: string | null = null;
    let lastAuthHeader: string | null = null;
    let uploadAttempt = 0;

    await page.route("**/api/nutrition/analyze-meal-image", async (route) => {
      uploadAttempt += 1;
      const headers = route.request().headers();
      lastContentType = headers["content-type"] || null;
      lastAuthHeader = headers["authorization"] || null;

      if (uploadAttempt === 1) {
        return route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            message: "Nutrition parsing limit reached",
          }),
        });
      }
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          success: false,
          message: "Nutrition food catalog is unavailable.",
        }),
      });
    });

    await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Z0AAAAASUVORK5CYII=";
    await page.getByTestId("file-input").setInputFiles({
      name: "meal-photo.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBase64, "base64"),
    });
    await page.getByTestId("analyze-meal-image-button").click();
    await expect(page.getByTestId("meal-image-error")).toContainText(
      "Nutrition parsing limit reached"
    );
    expect(lastAuthHeader).toBe("Bearer mock-playwright-jwt-token");
    expect(lastContentType).toMatch(/^multipart\/form-data;\s*boundary=/i);

    await page.getByTestId("retry-meal-analysis-button").click();
    await expect(page.getByTestId("meal-image-error")).toContainText(
      "Nutrition food catalog is unavailable."
    );

    // 6. Capture viewport telemetry snapshot cleanly
    const metrics = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      vvWidth: window.visualViewport?.width ?? null,
      vvHeight: window.visualViewport?.height ?? null,
    }));
    expect(metrics.innerWidth).toBe(360);
    expect(metrics.innerHeight).toBe(800);
  });

  test("Mobile workout logger numeric reps entry & per-set previous performance regression", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    const savedPayloads: Array<{ exercises: Array<{ exerciseName: string; sets: Array<{ setNumber: number; reps: number; completed: boolean }> }> }> = [];
    const customSession = {
      id: "session-1",
      _id: "session-1",
      workout: { _id: "workout-1", id: "workout-1", name: "Upper Pull" },
      status: "active",
      startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      updatedAt: "2026-12-19T10:00:00.000Z",
      exercises: [
        {
          exerciseName: "Incline Dumbbell Curl",
          plannedSets: 3,
          plannedReps: 15,
          plannedWeight: 20.5,
          sets: [],
          progressionInsight: {
            reason: "Maintain 20.5 kg and aim to increase total reps.",
            previousWeight: 20.5,
            previousReps: 36,
            previousTotalReps: 36,
            previousSets: [
              { setNumber: 1, weight: 20.5, reps: 15 },
              { setNumber: 2, weight: 20.5, reps: 12 },
              { setNumber: 3, weight: 20.5, reps: 9 },
            ],
          },
        },
        {
          exerciseName: "Pull Up",
          plannedSets: 2,
          plannedReps: 10,
          plannedWeight: 0,
          sets: [],
          progressionInsight: {
            reason: "Great progress on reps.",
            previousWeight: 0,
            previousReps: 22,
            previousTotalReps: 22,
            previousSets: [
              { setNumber: 1, weight: 0, reps: 12 },
              { setNumber: 2, weight: 0, reps: 10 },
            ],
          },
        },
      ],
    };

    await page.route("**/api/workout-sessions/session-1", async (route) => {
      const req = route.request();
      if (req.method() === "PATCH") {
        const body = req.postDataJSON();
        savedPayloads.push(body);
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              session: {
                ...customSession,
                exercises: body.exercises,
                updatedAt: "2026-12-19T10:05:00.000Z",
              },
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { session: customSession } }),
      });
    });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/workouts/session/session-1", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    // Per-set previous performance rendering (not aggregate 36)
    await expect(page.getByTestId("previous-set-0-1")).toHaveText("20.5 × 15");
    await expect(page.getByTestId("previous-set-0-2")).toHaveText("20.5 × 12");
    await expect(page.getByTestId("previous-set-0-3")).toHaveText("20.5 × 9");

    // Numeric text input selects existing value on focus and replaces 15 -> 8 directly
    const set1Reps = page.getByTestId("reps-input-0-1");
    await expect(set1Reps).toHaveAttribute("type", "text");
    await expect(set1Reps).toHaveAttribute("inputmode", "numeric");
    await set1Reps.click();
    const selectionRange = await set1Reps.evaluate((el) => {
      const input = el as HTMLInputElement;
      return { start: input.selectionStart, end: input.selectionEnd, val: input.value };
    });
    expect(selectionRange).toEqual({ start: 0, end: 2, val: "15" });
    await page.keyboard.type("8");
    await expect(set1Reps).toHaveValue("8");

    // Clearing Set 2 temporarily leaves "" (not 1), rejects invalid chars, and blocks completing while blank
    const set2Reps = page.getByTestId("reps-input-0-2");
    await set2Reps.click();
    await page.keyboard.press("Backspace");
    await expect(set2Reps).toHaveValue("");
    await page.keyboard.type("-.");
    await page.keyboard.type("a");
    await expect(set2Reps).toHaveValue("");

    const patchCountBeforeBlockedComplete = savedPayloads.length;
    await page.getByTestId("complete-set-0-2").click();
    expect(savedPayloads.length).toBe(patchCountBeforeBlockedComplete);

    // Optional RIR entry on Set 1
    await page.getByTestId("toggle-rir-0-1").click();
    const set1Rir = page.getByTestId("rir-input-0-1");
    await expect(set1Rir).toBeVisible();
    await set1Rir.fill("2");
    await expect(set1Rir).toHaveValue("2");

    // Enter multi-digit value 108 (vs previous 12) -> triggers anomaly confirmation dialog -> confirm once
    await set2Reps.click();
    await page.keyboard.type("108");
    await expect(set2Reps).toHaveValue("108");
    await page.getByTestId("complete-set-0-2").click();
    await expect(page.getByRole("dialog")).toContainText("Unusual performance detected");
    await page.getByRole("button", { name: "Yes, I completed this set" }).click();

    await expect.poll(() => savedPayloads.length).toBe(1);
    expect(savedPayloads[0].exercises[0].sets[0]).toMatchObject({ reps: 8, rir: 2 });
    expect(savedPayloads[0].exercises[0].sets[1]).toMatchObject({ reps: 108, completed: true });

    // Adding Set 4 shows em dash for missing historical set
    await page.getByTestId("add-set-0").click();
    await expect(page.getByTestId("previous-set-0-4")).toHaveText("—");

    // Second exercise is simultaneously visible in the scrollable workspace with bodyweight previous sets
    await expect(page.getByTestId("previous-set-1-1")).toHaveText("BW × 12");
    await expect(page.getByTestId("previous-set-1-2")).toHaveText("BW × 10");
    await expect(page.getByTestId("reps-input-0-1")).toHaveValue("8");
  });

  test("Mobile beta milestone: Coach non-overlapping Latest messages, Progress CTA, and Activity filters", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    // 1. AI Coach: Latest messages control never covers assistant response content
    const longMessages = Array.from({ length: 14 }, (_, idx) => ({
      id: `coach-m-${idx}`,
      role: idx % 2 === 0 ? "user" : "assistant",
      content:
        idx % 2 === 0
          ? `Question ${idx}: How do I adjust training volume this week?`
          : `Answer ${idx}: Focus on quality working sets at 1-2 RIR, stop shy of form breakdown, and track progressive overload week over week.`,
      createdAt: new Date(Date.now() - (14 - idx) * 60_000).toISOString(),
    }));

    await page.route("**/api/conversations/conv-1/messages**", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { messages: longMessages } }),
      })
    );

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/coach", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    const scrollContainer = page.getByLabel("Conversation messages", { exact: true });
    await expect(scrollContainer).toBeVisible();
    await expect(page.getByText(/Focus on quality working sets/i).first()).toBeVisible();
    await scrollContainer.evaluate((el) => {
      el.scrollTop = 0;
      el.dispatchEvent(new Event("scroll"));
    });

    const latestBar = page.getByTestId("latest-messages-bar");
    await expect(latestBar).toBeVisible();

    const scrollBox = await scrollContainer.boundingBox();
    const barBox = await latestBar.boundingBox();
    expect(scrollBox).not.toBeNull();
    expect(barBox).not.toBeNull();
    // Docked bar sits below the scrollable message viewport (no vertical overlap!)
    expect(barBox!.y).toBeGreaterThanOrEqual(scrollBox!.y + scrollBox!.height - 1);

    await page.getByRole("button", { name: "Scroll to newest messages" }).click();
    await expect(latestBar).toBeHidden();

    // 2. Progress empty state CTA focuses the measurement form
    await page.route("**/api/progress/summary", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            summary: {
              currentWeight: null,
              startingWeight: null,
              weightChange: null,
              weightChangePercentage: null,
              trend: "no_history",
              totalEntries: 0,
            },
          },
        }),
      })
    );
    await page.route("**/api/progress", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { history: [] } }),
      })
    );

    await page.goto("/progress", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("progress-empty-onboarding")).toBeVisible();
    await expect(page.getByText("Start tracking your progress")).toBeVisible();
    await page.getByRole("button", { name: "+ Add First Measurement" }).click();
    await expect(page.locator("#progress-weight-input")).toBeFocused();

    // 3. Activity History mobile filters start collapsed, toggle cleanly, and reset
    await page.goto("/activities", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    const toggleFiltersBtn = page.getByTestId("toggle-activity-filters");
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#activity-history-filters")).toBeHidden();

    await toggleFiltersBtn.click();
    await expect(toggleFiltersBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#activity-history-filters")).toBeVisible();

    await page.locator("#history-filter-type").selectOption("cardio");
    await expect(page.getByTestId("active-filter-count")).toHaveText("1");
    await page.getByTestId("mobile-reset-filters").click();
    await expect(page.locator("#history-filter-type")).toHaveValue("");
  });

  test("mobile nutrition completeness flips from complete to partial after logging or deleting an entry", async ({ page }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    let trackingStatus: "unknown" | "partial" | "complete" = "unknown";
    let entries = [
      {
        _id: "nut-1",
        date: "2026-12-19",
        foodName: "Grilled Chicken Bowl",
        quantity: 350,
        unit: "g",
        calories: 560,
        protein: 52,
        carbs: 48,
        fat: 14,
      },
    ];

    await page.route("**/api/nutrition/today-overview**", async (route) => {
      const totalCalories = entries.reduce((sum, item) => sum + item.calories, 0);
      const totalProtein = entries.reduce((sum, item) => sum + item.protein, 0);
      const totalCarbs = entries.reduce((sum, item) => sum + item.carbs, 0);
      const totalFat = entries.reduce((sum, item) => sum + item.fat, 0);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            date: "2026-12-19",
            nutrition: {
              calories: totalCalories,
              protein: totalProtein,
              carbs: totalCarbs,
              fat: totalFat,
            },
            entryCount: entries.length,
            trackingStatus,
            isDayComplete: trackingStatus === "complete",
            valuesAreEstimates: true,
            targetsAreEstimates: true,
            targets: { calories: 2400, protein: 160 },
            progress: { caloriesPercent: Math.round((totalCalories / 2400) * 100), proteinPercent: Math.round((totalProtein / 160) * 100) },
            workout: { hasWorkout: true, workoutName: "Upper Body Strength A" },
            status: { calories: "below_target", protein: "below_target" },
          },
        }),
      });
    });

    await page.route("**/api/nutrition/day-status", async (route) => {
      const body = route.request().postDataJSON() as { date: string; trackingStatus: "unknown" | "partial" | "complete" };
      trackingStatus = body.trackingStatus;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            date: body.date,
            trackingStatus,
            isDayComplete: trackingStatus === "complete",
          },
        }),
      });
    });

    await page.route("**/api/nutrition?*", async (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: entries }),
        });
      }
      return route.fallback();
    });

    await page.route(/\/api\/nutrition\/[^/?]+$/, async (route) => {
      if (route.request().method() === "DELETE") {
        const id = route.request().url().split("/").pop();
        entries = entries.filter((e) => e._id !== id);
        if (trackingStatus === "complete") {
          trackingStatus = "partial";
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, message: "Deleted" }),
        });
      }
      return route.fallback();
    });

    await page.route("**/api/ai/nutrition-analysis**", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            summary:
              trackingStatus === "complete"
                ? "Your confirmed full-day intake totals an estimated 560 kcal."
                : "Your logged food intake is currently incomplete or unconfirmed. I cannot accurately assess your full-day calorie intake yet.",
            positives: [],
            attention: [],
            nextAction: "Mark day complete once all meals are logged.",
          },
        }),
      })
    );

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    const badge = page.getByTestId("nutrition-tracking-badge");
    await expect(badge).toContainText("Completeness Unconfirmed");

    await page.getByRole("button", { name: "Mark Day Complete" }).click();
    await expect(badge).toContainText("Day Confirmed Complete");

    await page.getByRole("button", { name: "Delete entry" }).click();
    await expect(badge).toContainText("Partial Log (Still Logging)");
  });

  test("Android touch workout reps Clear control replaces 18 -> 8 and 15 -> 12 without blurring input across re-renders", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 360, height: 800 },
      deviceScaleFactor: 3,
    });
    const page = await context.newPage();

    try {
      await installMockApi(page);
      await seedAuthenticatedSession(page);

      const savedPayloads: Array<{
        exercises: Array<{
          exerciseName: string;
          sets: Array<{ setNumber: number; reps: number; completed: boolean }>;
        }>;
      }> = [];

      const sessionFixture = {
        id: "session-1",
        _id: "session-1",
        workout: { _id: "workout-1", id: "workout-1", name: "Upper Body Strength A" },
        status: "in_progress",
        startedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
        updatedAt: new Date().toISOString(),
        exercises: [
          {
            exerciseName: "Incline Dumbbell Curl",
            plannedSets: 3,
            plannedReps: 18,
            plannedWeight: 20.5,
            sets: [
              { setNumber: 1, weight: 20.5, reps: 18, completed: false },
              { setNumber: 2, weight: 20.5, reps: 15, completed: false },
              { setNumber: 3, weight: 20.5, reps: 18, completed: false },
            ],
            progressionInsight: {
              reason: "Aim for clean controlled reps.",
              previousWeight: 20.5,
              previousReps: 45,
              previousTotalReps: 45,
              previousSets: [
                { setNumber: 1, weight: 20.5, reps: 18 },
                { setNumber: 2, weight: 20.5, reps: 15 },
                { setNumber: 3, weight: 20.5, reps: 12 },
              ],
            },
          },
          {
            exerciseName: "Pull Up",
            plannedSets: 2,
            plannedReps: 10,
            plannedWeight: 0,
            sets: [
              { setNumber: 1, weight: 0, reps: 10, completed: false },
              { setNumber: 2, weight: 0, reps: 10, completed: false },
            ],
          },
        ],
      };

      await page.route("**/api/workout-sessions/session-1", async (route) => {
        if (route.request().method() === "PATCH") {
          const body = route.request().postDataJSON() as typeof sessionFixture;
          savedPayloads.push({ exercises: body.exercises });
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: {
                session: {
                  ...sessionFixture,
                  exercises: body.exercises,
                  updatedAt: new Date().toISOString(),
                },
              },
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { session: sessionFixture } }),
        });
      });

      await page.goto("/workouts/session/session-1", { waitUntil: "domcontentloaded" });
      await waitForPageSettled(page);

      // Verify responsive layout & non-overlap on 320px and 360px touch viewports
      for (const width of [320, 360]) {
        await page.setViewportSize({ width, height: width === 320 ? 640 : 800 });
        await assertNoHorizontalOverflow(page, `Reps clear control @ ${width}px`);

        const repsBox = await page.getByTestId("reps-input-0-1").boundingBox();
        const clearBox = await page.getByTestId("clear-reps-0-1").boundingBox();
        expect(repsBox).not.toBeNull();
        expect(clearBox).not.toBeNull();
        expect(clearBox!.height).toBeGreaterThanOrEqual(44);
        expect(clearBox!.x + clearBox!.width).toBeLessThanOrEqual(width + 1);
        const disjoint =
          clearBox!.y >= repsBox!.y + repsBox!.height - 1 ||
          repsBox!.y >= clearBox!.y + clearBox!.height - 1 ||
          clearBox!.x >= repsBox!.x + repsBox!.width - 1 ||
          repsBox!.x >= clearBox!.x + clearBox!.width - 1;
        expect(disjoint).toBe(true);
      }

      // Scenario A: Set 1 starts with "18" -> simulate Android collapsing cursor at end -> tap Clear -> stays focused -> type "8" -> "8"
      const set1Reps = page.getByTestId("reps-input-0-1");
      const clearSet1 = page.getByTestId("clear-reps-0-1");
      await expect(set1Reps).toHaveValue("18");
      await set1Reps.tap();

      await page.evaluate(() => {
        const input = document.querySelector('[data-testid="reps-input-0-1"]') as HTMLInputElement | null;
        if (!input) throw new Error("Set 1 reps input not found");
        // Simulate Android WebView soft-keyboard dropping the initial selection to caret at end
        input.setSelectionRange(input.value.length, input.value.length);
        (window as unknown as { __set1BlurCount: number }).__set1BlurCount = 0;
        input.addEventListener("blur", () => {
          (window as unknown as { __set1BlurCount: number }).__set1BlurCount += 1;
        });
      });

      await clearSet1.tap();
      await expect(set1Reps).toHaveValue("");

      const focusCheckA = await page.evaluate(() => ({
        blurCount: (window as unknown as { __set1BlurCount: number }).__set1BlurCount,
        isActive: document.activeElement?.getAttribute("data-testid") === "reps-input-0-1",
      }));
      expect(focusCheckA.blurCount).toBe(0);
      expect(focusCheckA.isActive).toBe(true);

      // User types immediately without re-focusing input
      await page.keyboard.type("8");
      await expect(set1Reps).toHaveValue("8");

      // Scenario B: Set 2 starts with "15" -> tap Clear -> survive React re-render -> type "12"
      const set2Reps = page.getByTestId("reps-input-0-2");
      const clearSet2 = page.getByTestId("clear-reps-0-2");
      await expect(set2Reps).toHaveValue("15");
      await set2Reps.tap();
      await clearSet2.tap();
      await expect(set2Reps).toHaveValue("");

      // Trigger React re-render via RIR toggle; Set 2 empty draft must survive without reverting to 15
      await page.getByTestId("toggle-rir-0-1").tap();
      await expect(page.getByTestId("rir-panel-0-1")).toBeVisible();
      await expect(set2Reps).toHaveValue("");
      await page.getByTestId("toggle-rir-0-1").tap();

      await set2Reps.tap();
      await clearSet2.tap();
      await page.keyboard.type("12");
      await expect(set2Reps).toHaveValue("12");

      // Scenario C: Clear Set 3 ("18") -> Save & Complete blocked -> enter "9" -> Save persists [8, 12, 9]
      const set3Reps = page.getByTestId("reps-input-0-3");
      const clearSet3 = page.getByTestId("clear-reps-0-3");
      await set3Reps.tap();
      await clearSet3.tap();
      await expect(set3Reps).toHaveValue("");
      await expect(set3Reps).toHaveAttribute("aria-invalid", "true");

      const patchesBeforeBlocked = savedPayloads.length;
      await page.getByRole("button", { name: "Save" }).tap();
      await page.getByTestId("complete-set-0-3").tap();
      expect(savedPayloads.length).toBe(patchesBeforeBlocked);

      await clearSet3.tap();
      await page.keyboard.type("9");
      await expect(set3Reps).toHaveValue("9");

      // Scroll to Exercise 2 card and back without losing Exercise 1 edits
      await page.getByTestId("mobile-overview-nav-1").tap();
      await page.getByTestId("mobile-overview-nav-0").tap();
      await expect(set1Reps).toHaveValue("8");
      await expect(set2Reps).toHaveValue("12");
      await expect(set3Reps).toHaveValue("9");

      // Save explicit edited values
      await page.getByRole("button", { name: "Save" }).tap();
      await expect.poll(() => savedPayloads.length).toBeGreaterThanOrEqual(1);
      const latestPayload = savedPayloads[savedPayloads.length - 1];
      expect(latestPayload.exercises[0].sets.map((s) => s.reps)).toEqual([8, 12, 9]);

      // Completed set disables its Clear control
      await page.getByTestId("complete-set-0-1").tap();
      await expect(clearSet1).toBeDisabled();
    } finally {
      await context.close();
    }
  });
});

const MOBILE_MATRIX_VIEWPORTS: readonly ViewportCase[] = [
  { name: "small-android-320", width: 320, height: 640 },
  { name: "standard-android-360", width: 360, height: 800 },
  { name: "modern-phone-393", width: 393, height: 852 },
  { name: "larger-phone-412", width: 412, height: 915 },
];

const FONT_SCALE_CASES: readonly { label: string; percent: number; rootPx: number }[] = [
  { label: "100%", percent: 100, rootPx: 16 },
  { label: "125%", percent: 125, rootPx: 20 },
  { label: "150%", percent: 150, rootPx: 24 },
  { label: "175%", percent: 175, rootPx: 28 },
  { label: "200%", percent: 200, rootPx: 32 },
];

const MAJOR_MATRIX_ROUTES: readonly string[] = [
  "/dashboard",
  "/workouts",
  "/workouts/session/session-1",
  "/workouts/history",
  "/activities",
  "/coach",
  "/nutrition",
  "/progress",
  "/programs",
  "/profile",
];

test.describe("Adaptive Font-Scale & Mobile Width Matrix (100%-200% across 320px-412px)", () => {
  for (const scaleCase of FONT_SCALE_CASES) {
    test(`Scaled typography ${scaleCase.label} (${scaleCase.rootPx}px root) reflows all 10 routes cleanly across 320-412px`, async ({
      page,
    }) => {
      test.setTimeout(120000);
      await installMockApi(page);
      await seedAuthenticatedSession(page);

      // Synthetic browser font-scale harness: set html font-size before render and preserve native text-size-adjust
      await page.addInitScript((rootPx: number) => {
        const applyScale = () => {
          document.documentElement.style.fontSize = `${rootPx}px`;
        };
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", applyScale);
        } else {
          applyScale();
        }
      }, scaleCase.rootPx);

      for (const routePath of MAJOR_MATRIX_ROUTES) {
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto(routePath, { waitUntil: "domcontentloaded" });
        await waitForPageSettled(page);
        await page.evaluate((rootPx: number) => {
          document.documentElement.style.fontSize = `${rootPx}px`;
        }, scaleCase.rootPx);

        for (const vp of MOBILE_MATRIX_VIEWPORTS) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
              )
          );

          const label = `${routePath} @ ${vp.name} (${scaleCase.label})`;
          await assertNoHorizontalOverflow(page, label);

          const layoutCheck = await page.evaluate(
            ({ expectedRootPx, viewportWidth }) => {
              const docStyle = window.getComputedStyle(document.documentElement);
              const computedRoot = parseFloat(docStyle.fontSize);
              const webkitAdjust = docStyle.getPropertyValue("-webkit-text-size-adjust");
              const textAdjust = docStyle.getPropertyValue("text-size-adjust");

              const clippedControls: string[] = [];
              const candidates = document.querySelectorAll(
                "main h1, main h2, main a, main button, main input, main textarea, main select, button, [role='tab']"
              );

              for (const el of candidates) {
                const htmlEl = el as HTMLElement;
                if (htmlEl.closest(".overflow-x-auto")) continue;
                const rect = htmlEl.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) continue;
                const style = window.getComputedStyle(htmlEl);
                if (style.display === "none" || style.visibility === "hidden") continue;

                if (rect.left < -1 || rect.right > viewportWidth + 1) {
                  const desc =
                    htmlEl.getAttribute("aria-label") ||
                    htmlEl.textContent?.trim().slice(0, 30) ||
                    htmlEl.tagName;
                  clippedControls.push(`${desc} [left=${Math.round(rect.left)}, right=${Math.round(rect.right)}]`);
                }
              }

              return {
                computedRoot,
                expectedRootPx,
                webkitAdjust,
                textAdjust,
                clippedControls,
              };
            },
            { expectedRootPx: scaleCase.rootPx, viewportWidth: vp.width }
          );

          expect(
            Math.abs(layoutCheck.computedRoot - layoutCheck.expectedRootPx),
            `Expected root font size ${layoutCheck.expectedRootPx}px on ${label}, got ${layoutCheck.computedRoot}px`
          ).toBeLessThanOrEqual(0.5);
          expect(layoutCheck.textAdjust).not.toBe("none");
          expect(layoutCheck.webkitAdjust).not.toBe("none");
          expect(
            layoutCheck.clippedControls,
            `Viewport-overflowing controls on ${label}: ${layoutCheck.clippedControls.join(", ")}`
          ).toEqual([]);

          if (routePath === "/workouts/session/session-1") {
            const setOverlap = await page.evaluate(() => {
              const overlapPairs: string[] = [];
              const intersects = (a: DOMRect, b: DOMRect) =>
                a.left < b.right - 1 &&
                a.right > b.left + 1 &&
                a.top < b.bottom - 1 &&
                a.bottom > b.top + 1;

              for (const setNum of [1, 2]) {
                const selectors: Array<[string, string]> = [
                  [`Set ${setNum} weight`, `[data-testid="weight-input-0-${setNum}"]`],
                  [`Set ${setNum} reps`, `[data-testid="reps-input-0-${setNum}"]`],
                  [`Clear set ${setNum}`, `[data-testid="clear-reps-0-${setNum}"]`],
                  [`Complete set ${setNum}`, `[data-testid="complete-set-0-${setNum}"]`],
                ];
                const boxes = selectors
                  .map(([name, sel]) => {
                    const node = document.querySelector(sel);
                    return node ? { name, rect: node.getBoundingClientRect() } : null;
                  })
                  .filter((item): item is { name: string; rect: DOMRect } => item !== null && item.rect.width > 0);

                for (let i = 0; i < boxes.length; i++) {
                  for (let j = i + 1; j < boxes.length; j++) {
                    if (intersects(boxes[i].rect, boxes[j].rect)) {
                      overlapPairs.push(`${boxes[i].name} overlaps ${boxes[j].name}`);
                    }
                  }
                }
              }
              return overlapPairs;
            });

            expect(
              setOverlap,
              `Overlapping workout controls on ${label}: ${setOverlap.join(", ")}`
            ).toEqual([]);
          }
        }
      }
    });
  }

  test("200% font scale at 320px keeps + Add Set unobstructed by Finish bar and preserves Clear reps flow", async ({
    page,
  }) => {
    const browser = page.context().browser()!;
    const context = await browser.newContext({
      viewport: { width: 320, height: 640 },
      hasTouch: true,
      isMobile: true,
    });
    const touchPage = await context.newPage();

    try {
      await touchPage.addInitScript(() => {
        const applyScale = () => {
          document.documentElement.style.fontSize = "32px";
        };
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", applyScale);
        } else {
          applyScale();
        }
      });

      await installMockApi(touchPage);
      await touchPage.route("**/api/workout-sessions/session-1", async (route) => {
        if (route.request().method() === "GET") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              data: {
                session: {
                  ...MOCK_ACTIVE_SESSION,
                  exercises: [
                    {
                      ...MOCK_ACTIVE_SESSION.exercises[0],
                      sets: [
                        { setNumber: 1, weight: 80, reps: 18, completed: false },
                        { setNumber: 2, weight: 80, reps: 15, completed: false },
                      ],
                    },
                  ],
                },
              },
            }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { session: MOCK_ACTIVE_SESSION } }),
        });
      });

      await touchPage.addInitScript(() => {
        window.localStorage.setItem("token", "mock-playwright-jwt-token");
      });

      await touchPage.goto("/workouts/session/session-1", { waitUntil: "domcontentloaded" });
      await waitForPageSettled(touchPage);
      await touchPage.evaluate(() => {
        document.documentElement.style.fontSize = "32px";
      });

      await assertNoHorizontalOverflow(touchPage, "Workout session 320px @ 200%");

      // Scroll bottom-most "+ Add Set" button into view and verify Finish bar does not obscure it
      const addSetBtn = touchPage.getByTestId("add-set-0");
      await addSetBtn.scrollIntoViewIfNeeded();
      await touchPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await touchPage.waitForTimeout(100);
      const addSetBox = await addSetBtn.boundingBox();
      const finishBtnBox = await touchPage.getByRole("button", { name: "Finish Workout" }).boundingBox();
      expect(addSetBox).not.toBeNull();
      expect(finishBtnBox).not.toBeNull();
      expect(addSetBox!.y + addSetBox!.height).toBeLessThanOrEqual(finishBtnBox!.y + 1);

      // Verify Clear reps interaction still cleanly turns 18 -> empty -> 8 at 320px @ 200%
      const set1Reps = touchPage.getByTestId("reps-input-0-1");
      const clearSet1 = touchPage.getByTestId("clear-reps-0-1");
      await touchPage.evaluate(() => {
        document.querySelector('[data-testid="reps-input-0-1"]')?.scrollIntoView({ block: "center" });
      });
      await expect(set1Reps).toHaveValue("18");
      await set1Reps.tap();
      await clearSet1.scrollIntoViewIfNeeded();
      await clearSet1.tap();
      await expect(set1Reps).toHaveValue("");
      await touchPage.keyboard.type("8");
      await expect(set1Reps).toHaveValue("8");
      await assertNoHorizontalOverflow(touchPage, "Workout session after 18->Clear->8 @ 320px 200%");
    } finally {
      await context.close();
    }
  });

  test("Flexible workout workspace supports out-of-order execution, persistence across reload, non-blocking progression errors, and mobile wrapping", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    let persistedSession = {
      id: "session-flex-1",
      _id: "session-flex-1",
      workout: { _id: "workout-flex", id: "workout-flex", name: "Push Flexible" },
      status: "active",
      startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
      updatedAt: "2026-12-24T08:00:00.000Z",
      exercises: [
        {
          exerciseName: "Bench Press",
          plannedSets: 2,
          plannedReps: 18,
          plannedWeight: 60,
          progressionInsight: {
            reason: "Progress gradually.",
            previousWeight: 57.5,
            previousReps: 20,
            previousTotalReps: 20,
            previousSets: [
              { setNumber: 1, weight: 57.5, reps: 10, rir: 2 },
              { setNumber: 2, weight: 57.5, reps: 10, rir: 1 },
            ],
          },
          sets: [] as Array<{ setNumber: number; weight: number; reps: number; completed: boolean; rir?: number }>,
        },
        { exerciseName: "Incline Dumbbell Press", plannedSets: 2, plannedReps: 10, plannedWeight: 25, sets: [] },
        { exerciseName: "Cable Fly", plannedSets: 2, plannedReps: 15, plannedWeight: 12.5, sets: [] },
        { exerciseName: "Shoulder Press", plannedSets: 2, plannedReps: 12, plannedWeight: 40, sets: [] },
        { exerciseName: "Lateral Raise", plannedSets: 2, plannedReps: 15, plannedWeight: 8, sets: [] },
        { exerciseName: "Triceps Pushdown", plannedSets: 2, plannedReps: 15, plannedWeight: 20, sets: [] },
      ],
    };
    let patchRequests = 0;

    await page.route("**/api/workout-sessions/session-flex-1", async (route) => {
      if (route.request().method() === "PATCH") {
        patchRequests += 1;
        const body = route.request().postDataJSON() as { exercises: typeof persistedSession.exercises };
        persistedSession = {
          ...persistedSession,
          exercises: body.exercises,
          updatedAt: `2026-12-24T08:0${patchRequests}:00.000Z`,
        };
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { session: persistedSession } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { session: persistedSession } }),
      });
    });

    // Simulate progression API failure specifically for Shoulder Press; logging must stay completely unblocked
    await page.route("**/api/progression/Shoulder%20Press**", async (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "Progression service unavailable" }),
      })
    );

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/workouts/session/session-flex-1", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    // All 6 cards rendered simultaneously without Previous/Next wizard buttons
    await expect(page.getByRole("button", { name: "Previous exercise" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next exercise" })).toHaveCount(0);
    for (let i = 0; i < 6; i++) {
      await expect(page.getByTestId(`exercise-card-${i}`)).toBeVisible();
    }
    await expect(page.getByTestId("rest-timer")).toHaveCount(1);

    // Progression cards show real weighted target, no-history state, and non-blocking error state
    await expect(page.getByTestId("exercise-card-0").getByTestId("progression-target-card")).toContainText("62.5 kg");
    await expect(page.getByTestId("exercise-card-0").getByTestId("progression-target-confidence")).toContainText("Confidence: High");
    await expect(page.getByTestId("exercise-card-2").getByTestId("progression-target-empty")).toContainText("No history yet");
    await expect(page.getByTestId("exercise-card-3").getByTestId("progression-target-error")).toContainText("unavailable right now");

    // Scrolling/navigating via mobile overview must NOT trigger PATCH or assign executionOrder
    await page.getByTestId("mobile-overview-nav-3").click();
    expect(patchRequests).toBe(0);
    await expect(page.getByTestId("exercise-order-3")).toHaveText("Planned #4");

    // Previous session prefill populates editable drafts without assigning executionOrder or calling PATCH
    await page.getByTestId("mobile-overview-nav-0").click();
    await expect(page.getByTestId("previous-session-bar-0")).toContainText("Previous session");
    await expect(page.getByTestId("previous-session-summary-0")).toContainText("57.5 kg");
    await page.getByTestId("prefill-previous-0").click();
    expect(patchRequests).toBe(0);
    await expect(page.getByTestId("exercise-order-0")).toHaveText("Planned #1");
    await expect(page.getByTestId("weight-input-0-1")).toHaveValue("57.5");
    await expect(page.getByTestId("reps-input-0-1")).toHaveValue("10");

    // Start Exercise 1 (Planned #1 · Performed #1) and verify Clear reps -> 8, then Copy set 1 -> Set 2
    await page.getByTestId("clear-reps-0-1").click();
    await page.getByTestId("reps-input-0-1").type("8");
    await page.getByTestId("copy-prev-set-0-2").click();
    await expect(page.getByTestId("reps-input-0-2")).toHaveValue("8");
    await expect(page.getByTestId("weight-input-0-2")).toHaveValue("57.5");
    await page.getByTestId("complete-set-0-1").click();
    await expect(page.getByTestId("exercise-order-0")).toContainText("Planned #1 · Performed #1");

    // Jump to Exercise 4 (Shoulder Press, whose progression API errored!) and log Set 1 -> Performed #2
    await page.getByTestId("mobile-overview-nav-3").click();
    await page.getByTestId("clear-reps-3-1").click();
    await page.getByTestId("reps-input-3-1").type("10");
    await page.getByTestId("complete-set-3-1").click();
    await expect(page.getByTestId("exercise-order-3")).toContainText("Planned #4 · Performed #2");

    // Exercise 6 (last exercise) Clear 15 -> 12 -> Performed #3
    await page.getByTestId("mobile-overview-nav-5").click();
    await page.getByTestId("clear-reps-5-1").click();
    await page.getByTestId("reps-input-5-1").type("12");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("exercise-order-5")).toContainText("Planned #6 · Performed #3");

    // Return to Exercise 1 and confirm values & order #1 remained intact
    await page.getByTestId("mobile-overview-nav-0").click();
    await expect(page.getByTestId("reps-input-0-1")).toHaveValue("8");
    await expect(page.getByTestId("exercise-order-0")).toContainText("Planned #1 · Performed #1");

    // Reload page and confirm persisted executionOrder + set values restored cleanly
    await expect.poll(() => patchRequests).toBeGreaterThanOrEqual(3);
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("exercise-order-0")).toContainText("Planned #1 · Performed #1");
    await expect(page.getByTestId("exercise-order-3")).toContainText("Planned #4 · Performed #2");
    await expect(page.getByTestId("exercise-order-5")).toContainText("Planned #6 · Performed #3");
    await expect(page.getByTestId("exercise-order-1")).toHaveText("Planned #2");
    await expect(page.getByTestId("reps-input-0-1")).toHaveValue("8");
    await expect(page.getByTestId("reps-input-3-1")).toHaveValue("10");
    await expect(page.getByTestId("reps-input-5-1")).toHaveValue("12");

    // Active workout protects against accidental back navigation without completing the workout
    await page.getByRole("button", { name: "Go back" }).click();
    await expect(page.getByTestId("leave-workout-dialog")).toBeVisible();
    await expect(page.getByTestId("leave-workout-dialog")).toContainText("Leave active workout?");
    await page.getByTestId("stay-in-workout-button").click();
    await expect(page.getByTestId("leave-workout-dialog")).toBeHidden();
    await expect(page.getByTestId("reps-input-0-1")).toHaveValue("8");

    // Rest timer card remains rendered cleanly and supports 60/90/120/Custom presets
    await expect(page.getByTestId("rest-timer")).toBeVisible();
    await page.getByTestId("rest-preset-60").click();
    await expect(page.getByTestId("rest-timer-display")).toHaveText("01:00");
    await page.getByTestId("rest-preset-120").click();
    await expect(page.getByTestId("rest-timer-display")).toHaveText("02:00");
    await page.getByTestId("rest-preset-custom-toggle").click();
    await page.getByTestId("rest-custom-seconds-input").fill("150");
    await page.getByTestId("rest-custom-seconds-apply").click();
    await expect(page.getByTestId("rest-timer-display")).toHaveText("02:30");

    // Verify clean wrapping and zero horizontal overflow across 320px, 360px, 393px, and 412px (plus 200% font scale)
    for (const width of [320, 360, 393, 412]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page, `Flexible workspace @ ${width}px (100%)`);
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "Flexible workspace @ 320px (200%)");
  });

  test("Nutrition meal templates support save, favorites filter, recent meals, portion scaling quick-log, and zero overflow across 320/360/393px", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    const chickenFood = {
      _id: "507f1f77bcf86cd799439011",
      name: "Chicken Breast, raw",
      aliases: ["chicken breast"],
      category: "meat",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 165,
      protein: 31,
      carbs: 0,
      fat: 3.6,
      servings: [],
    };
    const riceFood = {
      _id: "507f1f77bcf86cd799439012",
      name: "White Rice, cooked",
      aliases: ["rice"],
      category: "grain",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 130,
      protein: 2.7,
      carbs: 28,
      fat: 0.3,
      servings: [],
    };

    const templates: Array<Record<string, unknown>> = [];
    const loggedEntries: Array<Record<string, unknown>> = [];
    const seenRequestIds = new Set<string>();

    await page.route("**/api/nutrition/foods/search**", async (route) => {
      const url = new URL(route.request().url());
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const results = [chickenFood, riceFood].filter((f) =>
        f.name.toLowerCase().includes(q)
      );
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: results }),
      });
    });

    await page.route("**/api/nutrition/meal-templates**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const method = req.method();

      if (method === "GET") {
        const favOnly = url.searchParams.get("favoritesOnly") === "true";
        const filtered = favOnly ? templates.filter((t) => t.isFavorite) : templates;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: { templates: filtered, total: filtered.length, page: 1, limit: 50, totalPages: 1 },
          }),
        });
      }

      if (method === "POST") {
        const body = req.postDataJSON() as {
          name: string;
          category: string;
          isFavorite: boolean;
          items: Array<{ foodId: string; quantity: number; unit: string }>;
        };
        const resolvedItems = body.items.map((item) => {
          const food = [chickenFood, riceFood].find((f) => f._id === item.foodId)!;
          const mult = item.quantity / food.baseQuantity;
          return {
            foodId: food._id,
            foodName: food.name,
            quantity: item.quantity,
            unit: item.unit,
            availability: "available",
            unavailableReason: null,
            food: {
              ...food,
              perBaseNutrition: {
                calories: food.calories,
                protein: food.protein,
                carbs: food.carbs,
                fat: food.fat,
              },
            },
            preview: {
              calories: Math.round(food.calories * mult),
              protein: Math.round(food.protein * mult),
              carbs: Math.round(food.carbs * mult),
              fat: Math.round(food.fat * mult),
            },
          };
        });
        const totals = resolvedItems.reduce(
          (acc, it) => ({
            calories: acc.calories + it.preview.calories,
            protein: acc.protein + it.preview.protein,
            carbs: acc.carbs + it.preview.carbs,
            fat: acc.fat + it.preview.fat,
          }),
          { calories: 0, protein: 0, carbs: 0, fat: 0 }
        );
        const created = {
          id: "tpl-e2e-1",
          name: body.name,
          category: body.category,
          isFavorite: body.isFavorite,
          items: resolvedItems,
          totals,
          knownTotals: totals,
          unavailableCount: 0,
          createdAt: "2026-12-25T10:00:00.000Z",
          updatedAt: "2026-12-25T10:00:00.000Z",
        };
        templates.push(created);
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: created }),
        });
      }

      if (method === "PATCH" && url.pathname.endsWith("/favorite")) {
        const body = req.postDataJSON() as { isFavorite: boolean };
        templates[0].isFavorite = body.isFavorite;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: templates[0] }),
        });
      }

      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: null }),
      });
    });

    await page.route("**/api/nutrition/recent-meals**", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [
            {
              id: "2026-12-24::group::rg1",
              date: "2026-12-24",
              mealGroupId: "rg1",
              mealCategory: "lunch",
              label: "Chicken Breast, raw",
              items: [
                {
                  foodId: chickenFood._id,
                  foodName: chickenFood.name,
                  quantity: 150,
                  unit: "g",
                  availability: "available",
                  unavailableReason: null,
                  food: {
                    ...chickenFood,
                    perBaseNutrition: {
                      calories: chickenFood.calories,
                      protein: chickenFood.protein,
                      carbs: chickenFood.carbs,
                      fat: chickenFood.fat,
                    },
                  },
                  preview: { calories: 248, protein: 47, carbs: 0, fat: 5 },
                  loggedMacros: { calories: 248, protein: 47, carbs: 0, fat: 5 },
                },
              ],
              loggedTotals: { calories: 248, protein: 47, carbs: 0, fat: 5 },
              unavailableCount: 0,
              lastLoggedAt: "2026-12-24T12:00:00.000Z",
            },
          ],
        }),
      })
    );

    await page.route("**/api/nutrition/quick-log", async (route) => {
      const body = route.request().postDataJSON() as {
        date: string;
        mealCategory?: string;
        clientRequestId?: string;
        items: Array<{ foodId: string; quantity: number; unit: string }>;
      };
      if (body.clientRequestId && seenRequestIds.has(body.clientRequestId)) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              mealGroupId: "mg-1",
              date: body.date,
              mealCategory: body.mealCategory ?? null,
              entries: loggedEntries,
              totals: { calories: 443, protein: 51, carbs: 42, fat: 6 },
            },
          }),
        });
      }
      if (body.clientRequestId) seenRequestIds.add(body.clientRequestId);
      const created = body.items.map((item, idx) => {
        const food = [chickenFood, riceFood].find((f) => f._id === item.foodId)!;
        const mult = item.quantity / food.baseQuantity;
        return {
          _id: `ql-${idx + 1}`,
          date: body.date,
          foodName: food.name,
          quantity: item.quantity,
          unit: item.unit,
          calories: Math.round(food.calories * mult),
          protein: Math.round(food.protein * mult),
          carbs: Math.round(food.carbs * mult),
          fat: Math.round(food.fat * mult),
        };
      });
      loggedEntries.push(...created);
      const totals = created.reduce(
        (acc, e) => ({
          calories: acc.calories + e.calories,
          protein: acc.protein + e.protein,
          carbs: acc.carbs + e.carbs,
          fat: acc.fat + e.fat,
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      );
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { mealGroupId: "mg-1", date: body.date, mealCategory: body.mealCategory ?? null, entries: created, totals },
        }),
      });
    });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    // Recent meals visible
    await expect(page.getByTestId("recent-meals-section")).toContainText("Chicken Breast, raw");
    await expect(page.getByTestId("recent-meals-section")).toContainText("248 kcal");

    // Create Post-workout meal template with 2 catalog foods
    await page.getByTestId("create-meal-template-button").click();
    await expect(page.getByTestId("meal-template-editor")).toBeVisible();
    await page.getByTestId("meal-template-name-input").fill("Post-workout meal");
    await page.getByTestId("meal-template-category-select").selectOption("post_workout");
    await page.getByTestId("meal-template-food-search").fill("chicken");
    await page.getByTestId("template-add-food-0").click();
    await page.getByTestId("meal-template-food-search").fill("rice");
    await page.getByTestId("template-add-food-0").click();
    await page.getByTestId("save-meal-template-submit").click();
    await expect(page.getByTestId("meal-template-editor")).toBeHidden();
    await expect(page.getByTestId("meal-template-card-tpl-e2e-1")).toContainText("Post-workout meal");

    // Toggle favorite and filter Favorites
    await page.getByTestId("favorite-template-tpl-e2e-1").click();
    await page.getByTestId("templates-filter-favorites").click();
    await expect(page.getByTestId("meal-template-card-tpl-e2e-1")).toBeVisible();

    // Quick log with 1.5x portion scaling and verify recalculated deterministic total
    await page.getByTestId("quick-log-template-tpl-e2e-1").click();
    await expect(page.getByTestId("meal-quick-log-modal")).toBeVisible();
    await expect(page.getByTestId("quick-log-totals")).toContainText("295 kcal");
    await page.getByTestId("quick-log-scale-1.5").click();
    await expect(page.getByTestId("quick-log-totals")).toContainText("443 kcal");
    await page.getByTestId("confirm-quick-log-button").click();
    await expect(page.getByTestId("meal-quick-log-modal")).toBeHidden();
    expect(loggedEntries).toHaveLength(2);

    // Zero horizontal overflow across 320px, 360px, and 393px
    for (const width of [320, 360, 393]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page, `Nutrition templates @ ${width}px`);
    }
  });

  test("M4.3 offline-first nutrition: cached access, outbox persistence across reload, sync reconciliation, and conflict review", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    let apiOffline = false;
    let firstChickenAttempt = true;
    const seenSingleIds: string[] = [];
    const loggedEntries: Array<{
      _id: string;
      user: string;
      date: string;
      foodName: string;
      quantity: number;
      unit: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
      createdAt: string;
      updatedAt: string;
    }> = [];

    const chickenFood = {
      _id: "f-off-chicken",
      name: "Chicken Breast, raw",
      aliases: ["chicken"],
      category: "meat",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 165,
      protein: 31,
      carbs: 0,
      fat: 3.6,
      servings: [],
    };
    const riceFood = {
      _id: "f-off-rice",
      name: "White Rice, cooked",
      aliases: ["rice"],
      category: "grain",
      baseQuantity: 100,
      baseUnit: "g",
      calories: 130,
      protein: 2.7,
      carbs: 28,
      fat: 0.3,
      servings: [],
    };

    const cachedTemplate = {
      id: "tpl-off-1",
      name: "Post-workout meal",
      category: "post_workout",
      isFavorite: true,
      items: [chickenFood, riceFood].map((food) => ({
        foodId: food._id,
        foodName: food.name,
        quantity: 100,
        unit: "g",
        availability: "available",
        unavailableReason: null,
        food: {
          ...food,
          perBaseNutrition: {
            calories: food.calories,
            protein: food.protein,
            carbs: food.carbs,
            fat: food.fat,
          },
        },
        preview: {
          calories: food.calories,
          protein: Math.round(food.protein),
          carbs: Math.round(food.carbs),
          fat: Math.round(food.fat),
        },
      })),
      totals: { calories: 295, protein: 34, carbs: 28, fat: 4 },
      knownTotals: { calories: 295, protein: 34, carbs: 28, fat: 4 },
      unavailableCount: 0,
      createdAt: "2026-12-25T10:00:00.000Z",
      updatedAt: "2026-12-25T10:00:00.000Z",
    };

    await page.addInitScript(() => {
      const flag = window.sessionStorage.getItem("__e2e_offline__") === "1";
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        get: () => !flag,
      });
    });

    await page.route("**/api/users/me/profile", async (route) => {
      if (apiOffline) return route.abort("failed");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { user: { id: "user-e2e-1", name: "Test User", email: "test@example.com" } },
        }),
      });
    });

    await page.route("**/api/nutrition/foods/search**", async (route) => {
      if (apiOffline) return route.abort("failed");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: [chickenFood, riceFood] }),
      });
    });

    await page.route("**/api/nutrition/meal-templates**", async (route) => {
      if (apiOffline) return route.abort("failed");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { templates: [cachedTemplate], total: 1, page: 1, limit: 50, totalPages: 1 },
        }),
      });
    });

    await page.route("**/api/nutrition/recent-meals**", async (route) => {
      if (apiOffline) return route.abort("failed");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: [] }),
      });
    });

    await page.route("**/api/nutrition/today-overview**", async (route) => {
      if (apiOffline) return route.abort("failed");
      const totals = loggedEntries.reduce(
        (acc, e) => ({
          calories: acc.calories + e.calories,
          protein: acc.protein + e.protein,
          carbs: acc.carbs + e.carbs,
          fat: acc.fat + e.fat,
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      );
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            date: "2026-12-25",
            nutrition: totals,
            entryCount: loggedEntries.length,
            trackingStatus: "unknown",
            isDayComplete: false,
            valuesAreEstimates: true,
            targetsAreEstimates: true,
            targets: { calories: 2200, protein: 160 },
            progress: { caloriesPercent: 10, proteinPercent: 15 },
            workout: { hasWorkout: false },
            status: { calories: "below_target", protein: "below_target" },
          },
        }),
      });
    });

    await page.route("**/api/nutrition/quick-log", async (route) => {
      if (apiOffline) return route.abort("failed");
      const body = route.request().postDataJSON() as { date: string; items: Array<{ foodId: string; quantity: number; unit: string }> };
      const created = body.items.map((item, idx) => {
        const food = [chickenFood, riceFood].find((f) => f._id === item.foodId)!;
        return {
          _id: `ql-sync-${idx + 1}`,
          user: "user-e2e-1",
          date: body.date,
          foodName: food.name,
          quantity: item.quantity,
          unit: item.unit,
          calories: food.calories,
          protein: Math.round(food.protein),
          carbs: Math.round(food.carbs),
          fat: Math.round(food.fat),
          createdAt: "2026-12-25T10:00:00.000Z",
          updatedAt: "2026-12-25T10:00:00.000Z",
        };
      });
      loggedEntries.push(...created);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            mealGroupId: "mg-sync-1",
            date: body.date,
            mealCategory: "post_workout",
            entries: created,
            totals: { calories: 295, protein: 34, carbs: 28, fat: 4 },
          },
        }),
      });
    });

    await page.route(/\/api\/nutrition(\?.*)?$/, async (route) => {
      if (apiOffline) return route.abort("failed");
      const req = route.request();
      if (req.method() === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: loggedEntries }),
        });
      }
      if (req.method() === "POST") {
        const body = req.postDataJSON() as {
          date: string;
          foodName: string;
          quantity: number;
          unit: string;
          clientRequestId?: string;
        };
        if (body.clientRequestId) seenSingleIds.push(body.clientRequestId);
        if (firstChickenAttempt) {
          firstChickenAttempt = false;
          return route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              success: false,
              code: "FOOD_CATALOG_CHANGED",
              message: "Catalog nutrition changed for Chicken Breast, raw.",
              details: {
                conflicts: [
                  {
                    itemIndex: 0,
                    foodId: chickenFood._id,
                    foodName: chickenFood.name,
                    reason: "catalog_changed",
                    message: "Catalog nutrition updated from 165 to 180 kcal.",
                    expectedSnapshot: {
                      fingerprint: "v1|100|g|165|31|0|3.6|",
                      foodName: chickenFood.name,
                      baseQuantity: 100,
                      baseUnit: "g",
                      calories: 165,
                      protein: 31,
                      carbs: 0,
                      fat: 3.6,
                      servings: [],
                    },
                    currentFood: {
                      ...chickenFood,
                      perBaseNutrition: { calories: 180, protein: 32, carbs: 0, fat: 4 },
                      fingerprint: "v1|100|g|180|32|0|4|",
                    },
                  },
                ],
              },
            }),
          });
        }
        const entry = {
          _id: "single-sync-1",
          user: "user-e2e-1",
          date: body.date,
          foodName: body.foodName,
          quantity: body.quantity,
          unit: body.unit,
          calories: 180,
          protein: 32,
          carbs: 0,
          fat: 4,
          createdAt: "2026-12-25T10:05:00.000Z",
          updatedAt: "2026-12-25T10:05:00.000Z",
        };
        loggedEntries.push(entry);
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: entry }),
        });
      }
      return route.continue();
    });

    // 1. Initial online load caches template and foods
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("meal-template-card-tpl-off-1")).toBeVisible();
    await page.waitForFunction(async () => {
      return await new Promise<boolean>((resolve) => {
        const req = indexedDB.open("keyval-store");
        req.onerror = () => resolve(false);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction("keyval", "readonly");
            const getReq = tx.objectStore("keyval").get("bodyforge:nutrition-cache:v1:user-e2e-1");
            getReq.onsuccess = () => {
              const cached = getReq.result as { templates?: Array<{ id?: string }> } | undefined;
              db.close();
              resolve(Boolean(cached?.templates?.some((t) => t.id === "tpl-off-1")));
            };
            getReq.onerror = () => {
              db.close();
              resolve(false);
            };
          } catch {
            db.close();
            resolve(false);
          }
        };
      });
    });

    // 2. Switch offline
    apiOffline = true;
    await page.evaluate(() => {
      window.sessionStorage.setItem("__e2e_offline__", "1");
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      window.dispatchEvent(new Event("offline"));
    });
    await expect(page.getByTestId("nutrition-offline-banner")).toBeVisible();

    // 3. Log individual food from cached foods while offline
    await page.getByRole("button", { name: "Log Manually" }).click();
    await page.getByLabel("Food Name").fill("chicken");
    await page.getByRole("button", { name: /Chicken Breast, raw/i }).click();
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Saved locally — waiting for network");

    // 4. Quick-log cached meal template while offline (must appear as ONE grouped meal card)
    await page.getByTestId("quick-log-template-tpl-off-1").click();
    await expect(page.getByTestId("meal-quick-log-modal")).toBeVisible();
    await page.getByTestId("confirm-quick-log-button").click();
    await expect(page.getByTestId("meal-quick-log-modal")).toBeHidden();
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Meal Group · 2 items");

    // 5. Reload while offline — both pending entries survive and hydrate from IndexedDB
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Chicken Breast, raw");
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Meal Group · 2 items");

    // 6. Reconnect online — template auto-syncs cleanly, single entry hits 409 conflict
    apiOffline = false;
    await page.evaluate(() => {
      window.sessionStorage.removeItem("__e2e_offline__");
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Needs your attention");
    await expect(page.getByTestId("nutrition-outbox-panel")).not.toContainText("Meal Group · 2 items");

    // 7. Resolve conflict in modal -> confirms updated values -> resubmits with fresh clientRequestId
    await page.getByRole("button", { name: "Review & Fix" }).click();
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toBeVisible();
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toContainText("165 kcal");
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toContainText("180 kcal");
    await page.getByTestId("confirm-updated-values-item-0").click();
    await page.getByTestId("conflict-resubmit-button").click();
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toBeHidden();
    await expect(page.getByTestId("nutrition-outbox-panel")).toBeHidden();

    expect(seenSingleIds).toHaveLength(2);
    expect(seenSingleIds[1]).not.toBe(seenSingleIds[0]);
    expect(loggedEntries).toHaveLength(3);

    // 8. Responsive overflow check across 320px, 360px, and 393px
    for (const width of [320, 360, 393]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page, `Offline nutrition @ ${width}px`);
    }
  });

  test("M4.3 integration: manual entry rotates idempotency key after edit and falls back offline on network abort", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    const requestLog: Array<{ clientRequestId?: string; quantity: number }> = [];
    let attempt = 0;

    await page.route("**/api/users/me/profile", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { user: { id: "user-e2e-rot", name: "Rot User", email: "rot@example.com" } },
        }),
      })
    );

    await page.route("**/api/nutrition/foods/search**", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [
            {
              _id: "f-rot-rice",
              name: "White Rice, cooked",
              aliases: ["rice"],
              category: "grain",
              baseQuantity: 100,
              baseUnit: "g",
              calories: 130,
              protein: 2.7,
              carbs: 28,
              fat: 0.3,
              servings: [],
            },
          ],
        }),
      })
    );

    await page.route(/\/api\/nutrition(\?.*)?$/, async (route) => {
      const req = route.request();
      if (req.method() === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: [] }),
        });
      }
      if (req.method() === "POST") {
        attempt += 1;
        const body = req.postDataJSON() as {
          date: string;
          foodName: string;
          quantity: number;
          unit: string;
          clientRequestId?: string;
        };
        requestLog.push({ clientRequestId: body.clientRequestId, quantity: body.quantity });

        if (attempt === 1) {
          return route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              success: false,
              code: "IDEMPOTENCY_REQUEST_IN_PROGRESS",
              message: "Request still processing",
            }),
          });
        }
        if (attempt === 2) {
          return route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              success: false,
              code: "IDEMPOTENCY_KEY_REUSE",
              message: "Please edit and retry",
            }),
          });
        }
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              _id: "rot-saved-1",
              user: "user-e2e-rot",
              date: body.date,
              foodName: body.foodName,
              quantity: body.quantity,
              unit: body.unit,
              calories: 260,
              protein: 5.4,
              carbs: 56,
              fat: 0.6,
              createdAt: "2026-12-25T10:00:00.000Z",
              updatedAt: "2026-12-25T10:00:00.000Z",
            },
          }),
        });
      }
      return route.continue();
    });

    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    await page.getByRole("button", { name: "Log Manually" }).click();
    await page.getByLabel("Food Name").fill("rice");
    await page.getByRole("button", { name: /White Rice, cooked/i }).click();
    await page.getByLabel("Quantity").fill("100");
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect.poll(() => requestLog.length).toBe(1);

    // Retrying exact same payload reuses the same clientRequestId.
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect.poll(() => requestLog.length).toBe(2);
    expect(requestLog[1].clientRequestId).toBe(requestLog[0].clientRequestId);

    // Editing quantity rotates to a fresh clientRequestId and succeeds cleanly.
    await page.getByLabel("Quantity").fill("200");
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect.poll(() => requestLog.length).toBe(3);
    expect(requestLog[2].quantity).toBe(200);
    expect(requestLog[2].clientRequestId).not.toBe(requestLog[0].clientRequestId);

    // Online transient network abort falls back cleanly into durable outbox.
    await page.route(/\/api\/nutrition(\?.*)?$/, async (route) => {
      if (route.request().method() === "POST") {
        return route.abort("failed");
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: [] }),
      });
    });

    await page.getByRole("button", { name: "Log Manually" }).click();
    await page.getByLabel("Food Name").fill("rice");
    await page.getByRole("button", { name: /White Rice, cooked/i }).click();
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("White Rice, cooked");
  });

  test("M4.3 remediation: Retry-After deferral, malformed 200 handling, 401 auth banner, and active-lease discard feedback", async ({
    page,
  }) => {
    await installMockApi(page);
    await seedAuthenticatedSession(page);

    let postCount = 0;
    let postMode: "429" | "malformed" | "401" = "429";

    await page.route("**/api/users/me/profile", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { user: { id: "user-e2e-rem", name: "Rem User", email: "rem@example.com" } },
        }),
      })
    );

    await page.route("**/api/nutrition/foods/search**", async (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: [
            {
              _id: "f-rem-rice",
              name: "White Rice, cooked",
              aliases: ["rice"],
              category: "grain",
              baseQuantity: 100,
              baseUnit: "g",
              calories: 130,
              protein: 2.7,
              carbs: 28,
              fat: 0.3,
              servings: [],
            },
          ],
        }),
      })
    );

    await page.route(/\/api\/nutrition(\?.*)?$/, async (route) => {
      const req = route.request();
      if (req.method() === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: [] }),
        });
      }
      if (req.method() === "POST") {
        postCount += 1;
        if (postMode === "429") {
          return route.fulfill({
            status: 429,
            headers: { "Retry-After": "60" },
            contentType: "application/json",
            body: JSON.stringify({ success: false, message: "Rate limit exceeded" }),
          });
        }
        if (postMode === "malformed") {
          return route.fulfill({
            status: 200,
            contentType: "text/html",
            body: "<!doctype html><html><body>proxy error</body></html>",
          });
        }
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ success: false, message: "Token expired" }),
        });
      }
      return route.continue();
    });

    await page.setViewportSize({ width: 393, height: 852 });
    await page.goto("/nutrition", { waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);

    // 1. Online 429 Retry-After: 60 enqueues into retry_wait with disabled cooldown controls and NO burst POST.
    await page.getByRole("button", { name: "Log Manually" }).click();
    await page.getByLabel("Food Name").fill("rice");
    await page.getByRole("button", { name: /White Rice, cooked/i }).click();
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Retry scheduled");
    const retryBtn = page.locator('[data-testid^="outbox-retry-"]');
    await expect(retryBtn).toBeDisabled();
    await expect(retryBtn).toContainText(/Retry in \d+/);
    await expect(page.getByTestId("outbox-sync-now-button")).toBeDisabled();
    await page.waitForTimeout(300);
    expect(postCount).toBe(1);

    // 2. After cooldown deadline expires, Retry re-enables; malformed 200 HTML transitions cleanly to needs_review
    //    with an error/attention toast (NOT "Saved locally — waiting for network").
    const mutateOutboxInIdb = async (fn: (record: Record<string, unknown>) => void) => {
      await page.evaluate(async (source) => {
        const updater = new Function("record", source) as (record: Record<string, unknown>) => void;
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open("keyval-store");
          req.onerror = () => reject(req.error ?? new Error("Failed to open IDB"));
          req.onblocked = () => reject(new Error("IDB open blocked"));
          req.onsuccess = () => {
            const db = req.result;
            try {
              const tx = db.transaction("keyval", "readwrite");
              const store = tx.objectStore("keyval");
              const getReq = store.get("bodyforge:nutrition-outbox:v1:user-e2e-rem");
              getReq.onerror = () => reject(getReq.error ?? new Error("IDB get failed"));
              getReq.onsuccess = () => {
                try {
                  const val = getReq.result as
                    | { version: number; userId: string; records: Array<Record<string, unknown>> }
                    | undefined;
                  if (!val?.records?.length) {
                    reject(new Error("Outbox record missing in IDB"));
                    return;
                  }
                  updater(val.records[0]);
                  store.put(val, "bodyforge:nutrition-outbox:v1:user-e2e-rem");
                } catch (err) {
                  reject(err);
                }
              };
              tx.oncomplete = () => {
                db.close();
                resolve();
              };
              tx.onerror = () => {
                db.close();
                reject(tx.error ?? new Error("IDB tx failed"));
              };
              tx.onabort = () => {
                db.close();
                reject(tx.error ?? new Error("IDB tx aborted"));
              };
            } catch (err) {
              db.close();
              reject(err);
            }
          };
        });
      }, `return (${fn.toString()})(record);`);
    };

    postMode = "malformed";
    await mutateOutboxInIdb((rec) => {
      rec.nextRetryAt = Date.now() - 1000;
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("nutrition-outbox-panel")).toContainText("Needs your attention");
    await expect(page.getByTestId("nutrition-outbox-panel")).not.toContainText("proxy error");
    expect(postCount).toBe(2);

    // 2b. Online malformed 200 HTML response shows invalid-response error toast (never waiting-for-network success).
    await page.getByRole("button", { name: "Log Manually" }).click();
    await page.getByLabel("Food Name").fill("rice");
    await page.getByRole("button", { name: /White Rice, cooked/i }).click();
    await page.getByRole("button", { name: "Save Entry" }).click();
    await expect(
      page.getByText("Server returned an invalid response. Please review this entry before retrying.")
    ).toBeVisible();
    await expect(page.getByText("Saved locally — waiting for network")).toHaveCount(0);
    expect(postCount).toBe(3);

    // 3. Discard AND Resubmit inside conflict modal blocked by an active syncing lease keep modal open with honest error.
    await page.getByRole("button", { name: "Review & Fix" }).first().click();
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toBeVisible();
    await mutateOutboxInIdb((rec) => {
      rec.status = "syncing";
      rec.leaseOwner = "other-tab";
      rec.leaseExpiresAt = Date.now() + 60_000;
    });
    await page.getByTestId("conflict-resubmit-button").click();
    await expect(page.getByText(/currently syncing/i).first()).toBeVisible();
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByTestId("nutrition-conflict-review-modal").getByRole("button", { name: "Discard" }).click();
    await expect(page.getByText(/currently syncing/i).first()).toBeVisible();
    await expect(page.getByTestId("nutrition-conflict-review-modal")).toBeVisible();

    // 4. Outbox sync receiving 401 opts out of hard redirect, shows auth banner with accessible Sign In Again link,
    //    navigates to /login?reauth=1 WITHOUT bouncing to /dashboard, and preserves pending outbox entries.
    postMode = "401";
    await mutateOutboxInIdb((rec) => {
      rec.status = "queued";
      rec.leaseOwner = null;
      rec.leaseToken = null;
      rec.leaseExpiresAt = null;
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForPageSettled(page);
    await expect(page.getByTestId("outbox-auth-required-banner")).toBeVisible();
    expect(page.url()).toContain("/nutrition");
    expect(postCount).toBe(4);

    const reauthLink = page.getByTestId("outbox-reauth-button");
    await expect(reauthLink).toBeVisible();
    await expect(reauthLink).toHaveAttribute("href", "/login?reauth=1");
    await reauthLink.click();
    await expect(page).toHaveURL(/\/login\?reauth=1$/);
    await expect(page.locator("#login-form")).toBeVisible();
  });
});
