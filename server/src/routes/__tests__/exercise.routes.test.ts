import request from "supertest";
import mongoose from "mongoose";
import app from "../../app";
import Exercise from "../../models/Exercise";

describe("GET /api/exercises — Normalized Taxonomy & Filtering", () => {
  const baseMongoUri =
    process.env.MONGO_URI && process.env.MONGO_URI.startsWith("mongodb")
      ? process.env.MONGO_URI.replace(/\/[^/?]+(\?|$)/, "/bodyforge_test_exercise_taxonomy$1")
      : "mongodb://127.0.0.1:27017/bodyforge_test_exercise_taxonomy";

  let seededExercises: Record<string, any> = {};

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(baseMongoUri);
    }
    await Exercise.deleteMany({});
    await Exercise.init();

    const docs = await Exercise.create([
      {
        name: "Barbell Back Squat",
        category: "strength",
        equipment: "barbell",
        primaryMuscles: ["quadriceps"],
        secondaryMuscles: ["glutes", "hamstrings", "lower back"],
        difficulty: "intermediate",
        instructions: ["Squat to parallel and drive up."],
      },
      {
        name: "Leg Extension",
        category: "strength",
        equipment: "machine",
        primaryMuscles: ["quadriceps"],
        secondaryMuscles: [],
        difficulty: "beginner",
        instructions: ["Extend knees smoothly."],
      },
      {
        name: "Romanian Deadlift",
        category: "strength",
        equipment: "barbell",
        primaryMuscles: ["hamstrings"],
        secondaryMuscles: ["glutes", "lower back"],
        difficulty: "intermediate",
        instructions: ["Hinge at hips keeping back neutral."],
      },
      {
        name: "Hip Thrust",
        category: "strength",
        equipment: "barbell",
        primaryMuscles: ["glutes"],
        secondaryMuscles: ["hamstrings"],
        difficulty: "beginner",
        instructions: ["Drive hips upward squeezing glutes."],
      },
      {
        name: "Standing Calf Raise",
        category: "strength",
        equipment: "machine",
        primaryMuscles: ["calves"],
        secondaryMuscles: [],
        difficulty: "beginner",
        instructions: ["Raise onto toes and lower slowly."],
      },
      {
        name: "Cable Hip Adduction",
        category: "strength",
        equipment: "cable",
        primaryMuscles: ["adductors"],
        secondaryMuscles: [],
        difficulty: "beginner",
        instructions: ["Pull leg across midline."],
      },
      {
        name: "Seated Hip Abduction",
        category: "strength",
        equipment: "machine",
        primaryMuscles: ["abductors"],
        secondaryMuscles: ["glutes"],
        difficulty: "beginner",
        instructions: ["Press knees outward against pads."],
      },
      {
        name: "Barbell Bench Press",
        category: "strength",
        equipment: "barbell",
        primaryMuscles: ["chest"],
        secondaryMuscles: ["shoulders", "triceps"],
        difficulty: "intermediate",
        instructions: ["Lower bar to chest and press."],
      },
      {
        name: "Pull-Up",
        category: "strength",
        equipment: "body only",
        primaryMuscles: ["lats"],
        secondaryMuscles: ["biceps", "middle back"],
        difficulty: "intermediate",
        instructions: ["Pull chin above bar."],
      },
      {
        name: "Hanging Leg Raise",
        category: "strength",
        equipment: "body only",
        primaryMuscles: ["abdominals"],
        secondaryMuscles: [],
        difficulty: "intermediate",
        instructions: ["Lift legs keeping core braced."],
      },
      {
        name: "Kettlebell Thruster",
        category: "olympic weightlifting",
        equipment: "kettlebell",
        primaryMuscles: ["quadriceps"],
        secondaryMuscles: ["shoulders", "triceps", "glutes"],
        difficulty: "advanced",
        instructions: ["Squat and press overhead in one motion."],
      },
      {
        name: "Tempo Treadmill Run",
        category: "cardio",
        activityType: "cardio",
        equipment: "machine",
        primaryMuscles: ["quadriceps", "hamstrings", "calves"],
        secondaryMuscles: ["glutes"],
        difficulty: "beginner",
        instructions: ["Maintain steady aerobic pace."],
      },
      {
        name: "90/90 Hip Mobility Flow",
        category: "stretching",
        activityType: "mobility",
        equipment: "body only",
        primaryMuscles: ["glutes", "adductors"],
        secondaryMuscles: ["abductors"],
        difficulty: "beginner",
        instructions: ["Rotate hips smoothly between sides."],
      },
      {
        name: "Box Jump Conditioning",
        category: "plyometrics",
        activityType: "conditioning",
        equipment: "other",
        primaryMuscles: ["quadriceps", "calves"],
        secondaryMuscles: ["glutes"],
        difficulty: "intermediate",
        instructions: ["Jump explosively onto box and step down."],
      },
    ]);

    for (const doc of docs) {
      seededExercises[doc.name] = doc;
    }

    // Insert an un-backfilled legacy document directly to verify pre-migration compatibility
    await Exercise.collection.insertOne({
      name: "Legacy Unbackfilled Goblet Squat",
      category: "strength",
      equipment: "dumbbell",
      primaryMuscles: ["quadriceps"],
      secondaryMuscles: ["glutes"],
      difficulty: "beginner",
      instructions: ["Hold dumbbell at chest and squat."],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it("returns the unfiltered catalogue with preserved source fields and normalized taxonomy", async () => {
    const res = await request(app).get("/api/exercises?limit=100");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.total).toBe(15);

    const bench = res.body.data.exercises.find(
      (e: any) => e.name === "Barbell Bench Press"
    );
    expect(bench).toMatchObject({
      name: "Barbell Bench Press",
      category: "strength",
      equipment: "barbell",
      primaryMuscles: ["chest"],
      secondaryMuscles: ["shoulders", "triceps"],
      activityType: "strength",
      bodyParts: ["chest", "shoulders", "arms"],
      targetMuscles: ["chest", "shoulders", "triceps"],
      difficulty: "intermediate",
    });

    const legacySquat = res.body.data.exercises.find(
      (e: any) => e.name === "Legacy Unbackfilled Goblet Squat"
    );
    expect(legacySquat).toMatchObject({
      activityType: "strength",
      bodyParts: ["legs"],
      targetMuscles: ["quadriceps", "glutes"],
    });
  });

  it("returns all leg subgroup exercises when filtering by bodyPart=legs", async () => {
    const res = await request(app).get("/api/exercises?bodyPart=legs&limit=100");
    expect(res.status).toBe(200);
    const names = res.body.data.exercises.map((e: any) => e.name);

    expect(names).toEqual(
      expect.arrayContaining([
        "Barbell Back Squat",
        "Leg Extension",
        "Romanian Deadlift",
        "Hip Thrust",
        "Standing Calf Raise",
        "Cable Hip Adduction",
        "Seated Hip Abduction",
        "Kettlebell Thruster",
        "Tempo Treadmill Run",
        "90/90 Hip Mobility Flow",
        "Box Jump Conditioning",
        "Legacy Unbackfilled Goblet Squat",
      ])
    );
    expect(names).not.toContain("Barbell Bench Press");
    expect(names).not.toContain("Pull-Up");
    expect(names).not.toContain("Hanging Leg Raise");
    // No duplicate records
    expect(new Set(names).size).toBe(names.length);
  });

  it("filters each individual leg subgroup accurately", async () => {
    const expectedBySubgroup: Record<string, string[]> = {
      quadriceps: [
        "Barbell Back Squat",
        "Leg Extension",
        "Kettlebell Thruster",
        "Tempo Treadmill Run",
        "Box Jump Conditioning",
        "Legacy Unbackfilled Goblet Squat",
      ],
      hamstrings: ["Barbell Back Squat", "Romanian Deadlift", "Hip Thrust", "Tempo Treadmill Run"],
      glutes: [
        "Barbell Back Squat",
        "Romanian Deadlift",
        "Hip Thrust",
        "Seated Hip Abduction",
        "Kettlebell Thruster",
        "Tempo Treadmill Run",
        "90/90 Hip Mobility Flow",
        "Box Jump Conditioning",
        "Legacy Unbackfilled Goblet Squat",
      ],
      calves: ["Standing Calf Raise", "Tempo Treadmill Run", "Box Jump Conditioning"],
      adductors: ["Cable Hip Adduction", "90/90 Hip Mobility Flow"],
      abductors: ["Seated Hip Abduction", "90/90 Hip Mobility Flow"],
    };

    for (const [subgroup, expectedNames] of Object.entries(expectedBySubgroup)) {
      const res = await request(app).get(
        `/api/exercises?bodyPart=legs&targetMuscles=${subgroup}&limit=100`
      );
      expect(res.status).toBe(200);
      const returnedNames = res.body.data.exercises.map((e: any) => e.name);
      expect(returnedNames.sort()).toEqual([...expectedNames].sort());
    }
  });

  it("supports OR semantics for multiple targetMuscles via comma-separated and repeated query params", async () => {
    const commaRes = await request(app).get(
      "/api/exercises?bodyPart=legs&targetMuscles=quadriceps,hamstrings&activityType=strength&limit=100"
    );
    expect(commaRes.status).toBe(200);
    const commaNames = commaRes.body.data.exercises.map((e: any) => e.name);
    expect(commaNames.sort()).toEqual(
      [
        "Barbell Back Squat",
        "Hip Thrust",
        "Kettlebell Thruster",
        "Leg Extension",
        "Legacy Unbackfilled Goblet Squat",
        "Romanian Deadlift",
      ].sort()
    );
    expect(commaNames).not.toContain("Standing Calf Raise");
    expect(commaNames).not.toContain("Cable Hip Adduction");

    const arrayRes = await request(app).get(
      "/api/exercises?bodyPart=legs&targetMuscles=calves&targetMuscles=adductors&activityType=strength&limit=100"
    );
    expect(arrayRes.status).toBe(200);
    const arrayNames = arrayRes.body.data.exercises.map((e: any) => e.name);
    expect(arrayNames.sort()).toEqual(["Cable Hip Adduction", "Standing Calf Raise"]);
  });

  it("returns compound exercises under each matching bodyPart without duplicating records", async () => {
    const chestRes = await request(app).get("/api/exercises?bodyPart=chest");
    expect(chestRes.status).toBe(200);
    expect(chestRes.body.data.exercises.map((e: any) => e.name)).toEqual(["Barbell Bench Press"]);

    const armsRes = await request(app).get("/api/exercises?bodyPart=arms");
    expect(armsRes.status).toBe(200);
    expect(armsRes.body.data.exercises.map((e: any) => e.name).sort()).toEqual([
      "Barbell Bench Press",
      "Kettlebell Thruster",
      "Pull-Up",
    ]);

    const backRes = await request(app).get("/api/exercises?bodyPart=back");
    expect(backRes.status).toBe(200);
    expect(backRes.body.data.exercises.map((e: any) => e.name).sort()).toEqual([
      "Barbell Back Squat",
      "Pull-Up",
      "Romanian Deadlift",
    ]);

    const fullBodyRes = await request(app).get("/api/exercises?bodyPart=full_body");
    expect(fullBodyRes.status).toBe(200);
    expect(fullBodyRes.body.data.exercises.map((e: any) => e.name)).toEqual([
      "Kettlebell Thruster",
    ]);
  });

  it("maintains backward compatibility for legacy muscle query parameters including muscle=legs", async () => {
    const legsRes = await request(app).get("/api/exercises?muscle=legs&limit=100");
    expect(legsRes.status).toBe(200);
    const legNames = legsRes.body.data.exercises.map((e: any) => e.name);
    expect(legNames).toContain("Barbell Back Squat");
    expect(legNames).toContain("Standing Calf Raise");
    expect(legNames).toContain("Cable Hip Adduction");
    expect(legNames).toContain("Seated Hip Abduction");
    expect(legNames).toContain("Legacy Unbackfilled Goblet Squat");
    expect(legNames).not.toContain("Barbell Bench Press");

    const backRes = await request(app).get("/api/exercises?muscle=back");
    expect(backRes.status).toBe(200);
    expect(backRes.body.data.exercises.map((e: any) => e.name)).toContain("Pull-Up");

    const bicepsRes = await request(app).get("/api/exercises?muscle=biceps");
    expect(bicepsRes.status).toBe(200);
    expect(bicepsRes.body.data.exercises.map((e: any) => e.name)).toEqual(["Pull-Up"]);

    const absRes = await request(app).get("/api/exercises?muscle=abdominals");
    expect(absRes.status).toBe(200);
    expect(absRes.body.data.exercises.map((e: any) => e.name)).toEqual(["Hanging Leg Raise"]);
  });

  it("filters by activityType cleanly across strength, cardio, mobility, and conditioning", async () => {
    const cardioRes = await request(app).get("/api/exercises?activityType=cardio");
    expect(cardioRes.status).toBe(200);
    expect(cardioRes.body.data.exercises.map((e: any) => e.name)).toEqual([
      "Tempo Treadmill Run",
    ]);

    const mobilityRes = await request(app).get("/api/exercises?activityType=mobility");
    expect(mobilityRes.status).toBe(200);
    expect(mobilityRes.body.data.exercises.map((e: any) => e.name)).toEqual([
      "90/90 Hip Mobility Flow",
    ]);

    const condRes = await request(app).get("/api/exercises?activityType=conditioning");
    expect(condRes.status).toBe(200);
    expect(condRes.body.data.exercises.map((e: any) => e.name)).toEqual([
      "Box Jump Conditioning",
    ]);

    const strengthLegsRes = await request(app).get(
      "/api/exercises?bodyPart=legs&activityType=strength&limit=100"
    );
    expect(strengthLegsRes.status).toBe(200);
    const strengthLegNames = strengthLegsRes.body.data.exercises.map((e: any) => e.name);
    expect(strengthLegNames).toContain("Legacy Unbackfilled Goblet Squat");
    expect(strengthLegNames).not.toContain("Tempo Treadmill Run");
    expect(strengthLegNames).not.toContain("90/90 Hip Mobility Flow");
    expect(strengthLegNames).not.toContain("Box Jump Conditioning");
  });

  it("combines search q, equipment, difficulty, and taxonomy filters accurately", async () => {
    const res = await request(app).get(
      "/api/exercises?q=squat&bodyPart=legs&targetMuscles=quadriceps&equipment=barbell&difficulty=intermediate"
    );
    expect(res.status).toBe(200);
    expect(res.body.data.exercises.map((e: any) => e.name)).toEqual(["Barbell Back Squat"]);

    // Blank filter strings behave identically to an unfiltered request
    const blankRes = await request(app).get(
      "/api/exercises?bodyPart=&targetMuscles=&activityType=&muscle=&difficulty=&limit=100"
    );
    expect(blankRes.status).toBe(200);
    expect(blankRes.body.data.total).toBe(15);

    // Legacy muscle=legs combines cleanly with q and equipment
    const legacyCombo = await request(app).get(
      "/api/exercises?muscle=legs&q=squat&equipment=barbell"
    );
    expect(legacyCombo.status).toBe(200);
    expect(legacyCombo.body.data.exercises.map((e: any) => e.name)).toEqual([
      "Barbell Back Squat",
    ]);
  });

  it("rejects invalid taxonomy and query parameters with 400", async () => {
    const invalidUrls = [
      "/api/exercises?bodyPart=invalid_region",
      "/api/exercises?bodyPart=quadriceps",
      "/api/exercises?targetMuscles=not_a_muscle",
      "/api/exercises?targetMuscles=quadriceps,unknown_muscle",
      "/api/exercises?activityType=pilates",
      "/api/exercises?difficulty=expert_only",
      "/api/exercises?unexpectedFilter=true",
    ];

    for (const url of invalidUrls) {
      const res = await request(app).get(url);
      expect(res.status).toBe(400);
    }
  });

  it("preserves pagination behavior and returns taxonomy on GET /api/exercises/:id", async () => {
    const page1 = await request(app).get("/api/exercises?bodyPart=legs&page=1&limit=4");
    const page2 = await request(app).get("/api/exercises?bodyPart=legs&page=2&limit=4");

    expect(page1.status).toBe(200);
    expect(page2.status).toBe(200);
    expect(page1.body.data.total).toBe(12);
    expect(page1.body.data.totalPages).toBe(3);
    expect(page1.body.data.page).toBe(1);
    expect(page1.body.data.exercises).toHaveLength(4);
    expect(page2.body.data.exercises).toHaveLength(4);

    const ids1 = new Set(page1.body.data.exercises.map((e: any) => e.id));
    const ids2 = new Set(page2.body.data.exercises.map((e: any) => e.id));
    for (const id of ids2) {
      expect(ids1.has(id)).toBe(false);
    }

    const squatId = seededExercises["Barbell Back Squat"]._id.toString();
    const byIdRes = await request(app).get(`/api/exercises/${squatId}`);
    expect(byIdRes.status).toBe(200);
    expect(byIdRes.body.data.exercise).toMatchObject({
      id: squatId,
      name: "Barbell Back Squat",
      activityType: "strength",
      bodyParts: ["back", "legs"],
      targetMuscles: ["quadriceps", "glutes", "hamstrings", "lower_back"],
    });
  });
});
