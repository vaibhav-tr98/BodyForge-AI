import request from "supertest";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import app from "../../app";
import User from "../../models/User";
import Food from "../../models/Food";
import MealTemplate from "../../models/MealTemplate";
import NutritionEntry from "../../models/NutritionEntry";
import NutritionDayStatus from "../../models/NutritionDayStatus";
import IdempotencyRecord from "../../models/IdempotencyRecord";
import { env } from "../../config/env";

describe("Meal Templates, Favorites, Recent Meals & Quick Log API (MongoDB Integration)", () => {
  const userAId = new mongoose.Types.ObjectId().toString();
  const userBId = new mongoose.Types.ObjectId().toString();
  const tokenA = jwt.sign(
    { id: userAId, email: "meal-a@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );
  const tokenB = jwt.sign(
    { id: userBId, email: "meal-b@example.com" },
    env.jwtSecret,
    { expiresIn: "1h", algorithm: "HS256" }
  );

  let chickenId: string;
  let riceId: string;
  let curdId: string;
  let eggId: string;
  let deletedFoodId: string;

  beforeAll(async () => {
    const mongoUri = "mongodb://127.0.0.1:27017/bodyforge_test_meal_templates";
    await mongoose.connect(mongoUri);
    await Promise.all([
      User.deleteMany({}),
      Food.deleteMany({}),
      MealTemplate.deleteMany({}),
      NutritionEntry.deleteMany({}),
      NutritionDayStatus.deleteMany({}),
      IdempotencyRecord.deleteMany({}),
    ]);

    await User.insertMany([
      { _id: userAId, name: "User A", email: "meal-a@example.com", password: "HashedPassword123!" },
      { _id: userBId, name: "User B", email: "meal-b@example.com", password: "HashedPassword123!" },
    ]);

    const foods = await Food.insertMany([
      {
        name: "Chicken Breast, raw",
        aliases: ["chicken breast"],
        category: "meat",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 165,
        protein: 31,
        carbs: 0,
        fat: 3.6,
        source: "test-seed",
        servings: [],
      },
      {
        name: "White Rice, cooked",
        aliases: ["rice"],
        category: "grain",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 130,
        protein: 2.7,
        carbs: 28,
        fat: 0.3,
        source: "test-seed",
        servings: [],
      },
      {
        name: "Curd, plain",
        aliases: ["curd", "dahi"],
        category: "dairy",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 61,
        protein: 3.5,
        carbs: 4.7,
        fat: 3.3,
        source: "test-seed",
        servings: [],
      },
      {
        name: "Egg, whole, boiled",
        aliases: ["egg", "boiled egg"],
        category: "egg",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 155,
        protein: 13,
        carbs: 1.1,
        fat: 11,
        source: "test-seed",
        servings: [{ unit: "piece", quantity: 1, equivalent: 50 }],
      },
      {
        name: "Temp Protein Bar",
        aliases: [],
        category: "snack",
        baseQuantity: 100,
        baseUnit: "g",
        calories: 400,
        protein: 30,
        carbs: 40,
        fat: 12,
        source: "test-seed",
        servings: [],
      },
    ]);

    chickenId = String(foods[0]._id);
    riceId = String(foods[1]._id);
    curdId = String(foods[2]._id);
    eggId = String(foods[3]._id);
    deletedFoodId = String(foods[4]._id);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("creates, validates, lists, edits, favorites, quick-logs idempotently, and preserves historical immutability", async () => {
    // 1. Rejects empty template, invalid quantity, and mass-assigned user ID
    const emptyRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ name: "Empty", category: "snack", items: [] });
    expect(emptyRes.status).toBe(400);

    const badQtyRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Bad Qty",
        items: [{ foodId: chickenId, quantity: -10, unit: "g" }],
      });
    expect(badQtyRes.status).toBe(400);

    const massAssignRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Hijack",
        user: userBId,
        items: [{ foodId: chickenId, quantity: 100, unit: "g" }],
      });
    expect(massAssignRes.status).toBe(400);

    // Rejects fractional count-based unit
    const badCountRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Half egg",
        items: [{ foodId: eggId, quantity: 1.5, unit: "piece" }],
      });
    expect(badCountRes.status).toBe(400);

    // 2. Creates Post-workout meal template with deterministic live totals
    const createRes = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Post-workout meal",
        category: "post_workout",
        items: [
          { foodId: chickenId, quantity: 200, unit: "g" },
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      });

    expect(createRes.status).toBe(201);
    const created = createRes.body.data;
    expect(created.name).toBe("Post-workout meal");
    expect(created.category).toBe("post_workout");
    expect(created.isFavorite).toBe(false);
    expect(created.unavailableCount).toBe(0);
    // 200g chicken: 330/62/0/7, 150g rice: 195/4/42/0, 100g curd: 61/4/5/3
    expect(created.totals).toEqual({ calories: 586, protein: 70, carbs: 47, fat: 10 });

    // Does not create duplicate catalog food entries
    expect(await Food.countDocuments()).toBe(5);

    // 3. Ownership & authorization checks: User B cannot read, update, favorite, or delete User A's template
    expect(
      (await request(app).get(`/api/nutrition/meal-templates/${created.id}`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/nutrition/meal-templates/${created.id}`).set("Authorization", `Bearer ${tokenB}`).send({ name: "Stolen" })).status
    ).toBe(404);
    expect(
      (await request(app).patch(`/api/nutrition/meal-templates/${created.id}/favorite`).set("Authorization", `Bearer ${tokenB}`).send({ isFavorite: true })).status
    ).toBe(404);
    expect(
      (await request(app).delete(`/api/nutrition/meal-templates/${created.id}`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);
    expect((await request(app).get("/api/nutrition/meal-templates")).status).toBe(401);

    // 4. Favorite toggle & favoritesOnly filtering
    const favRes = await request(app)
      .patch(`/api/nutrition/meal-templates/${created.id}/favorite`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ isFavorite: true });
    expect(favRes.status).toBe(200);
    expect(favRes.body.data.isFavorite).toBe(true);

    const favListA = await request(app)
      .get("/api/nutrition/meal-templates?favoritesOnly=true")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(favListA.status).toBe(200);
    expect(favListA.body.data.templates).toHaveLength(1);

    const favListB = await request(app)
      .get("/api/nutrition/meal-templates?favoritesOnly=true")
      .set("Authorization", `Bearer ${tokenB}`);
    expect(favListB.body.data.templates).toHaveLength(0);

    // 5. Quick log on a confirmed-complete day downgrades completeness to partial & is idempotent on clientRequestId
    await NutritionDayStatus.create({
      user: userAId,
      date: "2026-12-25",
      trackingStatus: "complete",
      confirmedAt: new Date(),
    });

    const quickLogPayload = {
      date: "2026-12-25",
      mealCategory: "post_workout",
      clientRequestId: "quick-log-req-0001",
      items: [
        { foodId: chickenId, quantity: 200, unit: "g" },
        { foodId: riceId, quantity: 150, unit: "g" },
        { foodId: curdId, quantity: 100, unit: "g" },
      ],
    };

    const logRes1 = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(quickLogPayload);
    expect(logRes1.status).toBe(201);
    expect(logRes1.body.data.entries).toHaveLength(3);
    expect(logRes1.body.data.totals).toEqual({ calories: 586, protein: 70, carbs: 47, fat: 10 });

    const dayStatusAfter = await NutritionDayStatus.findOne({ user: userAId, date: "2026-12-25" });
    expect(dayStatusAfter?.trackingStatus).toBe("partial");

    // Retry with same clientRequestId -> replays original 200 response with zero duplicate entries
    const logRes2 = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send(quickLogPayload);
    expect(logRes2.status).toBe(200);
    expect(logRes2.body.data.mealGroupId).toBe(logRes1.body.data.mealGroupId);
    expect(await NutritionEntry.countDocuments({ user: userAId, date: "2026-12-25" })).toBe(3);

    // 6. Reused clientRequestId with different payload -> 409 IDEMPOTENCY_KEY_REUSE
    const reuseMismatch = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        ...quickLogPayload,
        items: [{ foodId: chickenId, quantity: 100, unit: "g" }],
      });
    expect(reuseMismatch.status).toBe(409);

    // 7. Editing template & changing catalog food never overwrites historical logged entries
    const editRes = await request(app)
      .patch(`/api/nutrition/meal-templates/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Post-workout meal XL",
        items: [{ foodId: chickenId, quantity: 300, unit: "g" }],
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.name).toBe("Post-workout meal XL");
    expect(editRes.body.data.totals.calories).toBe(495);

    await Food.updateOne({ _id: chickenId }, { $set: { calories: 200 } });
    const historicalEntries = await NutritionEntry.find({ user: userAId, date: "2026-12-25" }).sort({ foodName: 1 });
    expect(historicalEntries.find((e) => e.foodName === "Chicken Breast, raw")?.calories).toBe(330);

    // 8. Deleting template does NOT touch historical nutrition entries
    const delRes = await request(app)
      .delete(`/api/nutrition/meal-templates/${created.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(delRes.status).toBe(200);
    expect(await NutritionEntry.countDocuments({ user: userAId, date: "2026-12-25" })).toBe(3);

    // 9. Recent meals deduplicates identical meals & reports deleted food safely without fabricating zero macros
    const logDupRes = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-24",
        mealCategory: "post_workout",
        items: [
          { foodId: chickenId, quantity: 200, unit: "g" },
          { foodId: riceId, quantity: 150, unit: "g" },
          { foodId: curdId, quantity: 100, unit: "g" },
        ],
      });
    expect(logDupRes.status).toBe(201);

    const tempBarTpl = await request(app)
      .post("/api/nutrition/meal-templates")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        name: "Bar Snack",
        category: "snack",
        items: [{ foodId: deletedFoodId, quantity: 50, unit: "g" }],
      });
    expect(tempBarTpl.status).toBe(201);

    await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-23",
        mealCategory: "snack",
        items: [{ foodId: deletedFoodId, quantity: 50, unit: "g" }],
      });

    // Delete the food item from the catalog
    await Food.deleteOne({ _id: deletedFoodId });

    const reloadedTpl = await request(app)
      .get(`/api/nutrition/meal-templates/${tempBarTpl.body.data.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(reloadedTpl.status).toBe(200);
    expect(reloadedTpl.body.data.unavailableCount).toBe(1);
    expect(reloadedTpl.body.data.totals).toBeNull();
    expect(reloadedTpl.body.data.items[0].availability).toBe("unavailable_food");
    expect(reloadedTpl.body.data.items[0].preview).toBeNull();

    // Attempt to quick-log deleted food fails cleanly with 404 without writing 0-kcal logs
    const failLogDeleted = await request(app)
      .post("/api/nutrition/quick-log")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        date: "2026-12-25",
        items: [{ foodId: deletedFoodId, quantity: 50, unit: "g" }],
      });
    expect(failLogDeleted.status).toBe(404);

    // Recent meals returns deduplicated distinct meals with immutable logged totals and flags deleted food
    const recentRes = await request(app)
      .get("/api/nutrition/recent-meals?limit=10")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(recentRes.status).toBe(200);
    const recent = recentRes.body.data;
    expect(recent).toHaveLength(2);
    expect(recent[0].date).toBe("2026-12-25"); // Most recent duplicate kept
    expect(recent[0].loggedTotals.calories).toBe(586); // Original immutable snapshot
    expect(recent[1].items[0].availability).toBe("unavailable_food");
    expect(recent[1].loggedTotals.calories).toBe(200); // Original immutable logged calories preserved
  });
});
