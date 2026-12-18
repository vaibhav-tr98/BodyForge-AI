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
        overallScore: 84,
        status: "ready",
        recommendation: { muscleGroups: ["Chest", "Triceps"], reason: "Recovered 48h since last upper push." },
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
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `Horizontal overflow on ${contextLabel}: scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}`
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
        expect(await bottomNav.locator("a, button").count()).toBe(5);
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
    await page.locator('input[aria-label="Set 2 reps"]').focus();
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
});
