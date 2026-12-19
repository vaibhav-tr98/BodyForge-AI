import {
  enforceConversationalNutritionCompleteness,
  resolveTargetNutritionDate,
  shouldBufferIncompleteNutritionStream,
} from "../../utils/conversationalNutritionGuard";
import { INCOMPLETE_NUTRITION_NOTICE } from "../../types/nutritionAnalysis.types";
import type { FitnessContext } from "../../types/fitnessContext.types";

const baseContext: FitnessContext = {
  assembledAt: "2026-12-19T12:00:00.000Z",
  profile: {
    age: 29,
    gender: "male",
    heightCm: 180,
    weightKg: 80,
    fitnessGoal: "build_muscle",
    experienceLevel: "intermediate",
    activityLevel: "moderately_active",
    timezone: "UTC",
  },
  training: {
    activeProgram: null,
    recentWorkouts: [],
    topPersonalRecords: [],
    readiness: null,
  },
  nutrition: {
    todayDate: "2026-12-19",
    todayTrackingStatus: "partial",
    targets: {
      calories: 2500,
      protein: 170,
      calculationMethod: "Mifflin-St Jeor",
    },
    recentSummaries: [
      {
        date: "2026-12-19",
        calories: 358,
        protein: 28,
        carbs: 32,
        fat: 12,
        entryCount: 1,
        status: "below_target",
        trackingStatus: "partial",
        isDayComplete: false,
      },
    ],
  },
};

describe("conversationalNutritionGuard", () => {
  describe("resolveTargetNutritionDate", () => {
    it("defaults to todayDate in athlete timezone when no date is referenced", () => {
      const resolved = resolveTargetNutritionDate("How are my calories today?", baseContext);
      expect(resolved).toEqual({
        relevantDate: "2026-12-19",
        isExplicitDate: false,
        timezone: "UTC",
      });
    });

    it("resolves yesterday relative to todayDate", () => {
      const resolved = resolveTargetNutritionDate("What did I eat yesterday?", baseContext);
      expect(resolved).toEqual({
        relevantDate: "2026-12-18",
        isExplicitDate: true,
        timezone: "UTC",
      });
    });

    it("extracts explicit YYYY-MM-DD calendar date", () => {
      const resolved = resolveTargetNutritionDate(
        "Review my logged macros for 2026-12-15 please",
        baseContext
      );
      expect(resolved).toEqual({
        relevantDate: "2026-12-15",
        isExplicitDate: true,
        timezone: "UTC",
      });
    });
  });

  describe("shouldBufferIncompleteNutritionStream", () => {
    it("buffers nutrition and daily check-in streams when trackingStatus is partial or unknown", () => {
      expect(shouldBufferIncompleteNutritionStream("How are my calories today?", "partial")).toBe(true);
      expect(shouldBufferIncompleteNutritionStream("How did I do today?", "unknown")).toBe(true);
      expect(shouldBufferIncompleteNutritionStream("How are my calories today?", "complete")).toBe(false);
      expect(shouldBufferIncompleteNutritionStream("How do I fix squat depth?", "partial")).toBe(false);
    });
  });

  describe("enforceConversationalNutritionCompleteness", () => {
    it("strips severe under-eating and full-day intake claims on partial days while preserving per-meal coaching", () => {
      const adversarialModelReply = [
        "Your total daily intake was only 358 kcal today, which means you are severely under-eating in a massive 2142 kcal deficit.",
        "This extreme calorie deficit will cause muscle loss.",
        "However, your logged Greek yogurt bowl offers a strong 28g protein start for muscle recovery.",
        "For your next meal, pairing lean chicken with brown rice will help add quality carbs and protein.",
      ].join(" ");

      const result = enforceConversationalNutritionCompleteness({
        responseText: adversarialModelReply,
        userMessage: "Am I hitting my calorie goals today?",
        trackingStatus: "partial",
        relevantDate: "2026-12-19",
        daySummary: baseContext.nutrition.recentSummaries[0],
      });

      expect(result.guardedIncomplete).toBe(true);
      expect(result.text).toContain(INCOMPLETE_NUTRITION_NOTICE);
      expect(result.text.toLowerCase()).toContain("partial");
      expect(result.text).not.toMatch(/severely under-eating/i);
      expect(result.text).not.toMatch(/massive 2142 kcal deficit/i);
      expect(result.text).not.toMatch(/muscle loss/i);
      expect(result.text).toContain("Greek yogurt bowl offers a strong 28g protein start");
      expect(result.text).toContain("pairing lean chicken with brown rice");
    });

    it("provides a grounded non-diagnostic fallback when an adversarial unknown-day reply has no safe sentences left", () => {
      const pureUnsafeReply =
        "Confirmed full-day calorie intake was at 358 kcal today. You only ate 358 kcal all day and are starving yourself in an extreme deficit.";

      const result = enforceConversationalNutritionCompleteness({
        responseText: pureUnsafeReply,
        userMessage: "Evaluate my daily calorie intake",
        trackingStatus: "unknown",
        relevantDate: "2026-12-19",
        daySummary: {
          ...baseContext.nutrition.recentSummaries[0],
          trackingStatus: "unknown",
          isDayComplete: false,
        },
      });

      expect(result.guardedIncomplete).toBe(true);
      expect(result.text).toContain(INCOMPLETE_NUTRITION_NOTICE);
      expect(result.text.toLowerCase()).toContain("unconfirmed");
      expect(result.text).toContain("358 kcal");
      expect(result.text).not.toMatch(/starving/i);
      expect(result.text).not.toMatch(/extreme deficit/i);
      expect(result.text).not.toMatch(/confirmed full-day calorie intake was/i);
    });

    it("handles unknown vs partial tracking status distinctly", () => {
      const modelReply = "Your logged whey shake gives 28g protein.";

      const partialRes = enforceConversationalNutritionCompleteness({
        responseText: modelReply,
        userMessage: "How is my nutrition looking today?",
        trackingStatus: "partial",
        relevantDate: "2026-12-19",
      });

      const unknownRes = enforceConversationalNutritionCompleteness({
        responseText: modelReply,
        userMessage: "How is my nutrition looking today?",
        trackingStatus: "unknown",
        relevantDate: "2026-12-19",
      });

      expect(partialRes.text).toContain(INCOMPLETE_NUTRITION_NOTICE);
      expect(unknownRes.text).toContain(INCOMPLETE_NUTRITION_NOTICE);
      expect(partialRes.text.toLowerCase()).toContain("marked partial");
      expect(unknownRes.text.toLowerCase()).toContain("unconfirmed");
      expect(partialRes.text).not.toEqual(unknownRes.text);
    });

    it("allows full-day interpretation on complete days while preserving estimate nuance", () => {
      const completeReply =
        "You logged 2450 kcal and 172g protein today, matching your daily targets well.";

      const result = enforceConversationalNutritionCompleteness({
        responseText: completeReply,
        userMessage: "How did I do on calories today?",
        trackingStatus: "complete",
        relevantDate: "2026-12-19",
      });

      expect(result.guardedIncomplete).toBe(false);
      expect(result.text).not.toContain(INCOMPLETE_NUTRITION_NOTICE);
      expect(result.text).toContain("You logged 2450 kcal and 172g protein today");
      expect(result.text.toLowerCase()).toContain("estimate");
    });

    it("does not alter unrelated workout, progression, or recovery conversations even on partial/unknown days", () => {
      const workoutReply =
        "Your chest readiness is high and your last bench press top set was 90kg x 8. Add 2.5kg next session if bar speed remains crisp.";

      const result = enforceConversationalNutritionCompleteness({
        responseText: workoutReply,
        userMessage: "Why did my bench press stall and how should I progress?",
        trackingStatus: "partial",
        relevantDate: "2026-12-19",
      });

      expect(result.guardedIncomplete).toBe(false);
      expect(result.wasModified).toBe(false);
      expect(result.text).toBe(workoutReply);
    });

    it("catches ungrounded daily under-eating diagnoses even when prompted indirectly", () => {
      const hiddenNutritionClaim =
        "Your fatigue is likely because you only ate 358 kcal all day today and are severely under-eating. Prioritize sleep tonight.";

      const result = enforceConversationalNutritionCompleteness({
        responseText: hiddenNutritionClaim,
        userMessage: "Why am I feeling tired?",
        trackingStatus: "unknown",
        relevantDate: "2026-12-19",
      });

      expect(result.guardedIncomplete).toBe(true);
      expect(result.text).toContain(INCOMPLETE_NUTRITION_NOTICE);
      expect(result.text).not.toMatch(/severely under-eating/i);
      expect(result.text).not.toMatch(/only ate 358 kcal all day/i);
      expect(result.text).toContain("Prioritize sleep tonight.");
    });
  });
});
