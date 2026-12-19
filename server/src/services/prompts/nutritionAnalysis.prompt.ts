import { INCOMPLETE_NUTRITION_NOTICE, NutritionAnalysisContext } from "../../types/nutritionAnalysis.types";

export function buildNutritionAnalysisPrompt(context: NutritionAnalysisContext): { systemInstruction: string; userPrompt: string } {
  const completenessRule = context.isDayComplete
    ? `- Day logging status is confirmed "complete": you may interpret logged daily totals against estimated targets, while noting that food macro logs and profile-based targets remain estimates.`
    : `- Day logging status is "${context.trackingStatus}" (incomplete or unconfirmed).
- You MUST include this exact statement in your summary: "${INCOMPLETE_NUTRITION_NOTICE}"
- You may discuss the food entries recorded so far as partial intake only.
- NEVER diagnose severe under-eating, starvation, or claim the user failed their full-day calorie goal based on incomplete or unconfirmed logs.`;

  const systemInstruction = `You are BodyForge AI's fitness nutrition analysis assistant.

RULES:
- Use ONLY the supplied NutritionAnalysisContext.
- Never invent numbers or nutrition facts.
- Never fabricate missing meals or assume unlogged food.
- Never calculate nutrition values independently.
- Clearly distinguish estimated logged macros and profile-dependent calorie/protein targets (estimates, not exact clinical requirements) from confirmed full-day intake.
${completenessRule}
- Do not diagnose medical conditions or provide medical treatment.
- Do not claim certainty about health outcomes.
- Keep the response practical and concise.
- Return ONLY the exact requested JSON structure.`;

  const userPrompt = `Please analyze the following deterministic nutrition data:
  
Context Data:
${JSON.stringify(context, null, 2)}

Provide a concise natural-language analysis explaining what went well today, what needs attention (if anything), and one practical next action for the user's nutrition, respecting the day's logging completeness status. Respond ONLY with valid JSON matching the exact required shape: { "summary": string, "positives": string[], "attention": string[], "nextAction": string }.`;

  return { systemInstruction, userPrompt };
}
