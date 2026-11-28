import { z } from "zod";

/**
 * Reusable schema validator for bounded, finite numbers.
 * Explicitly rejects NaN, Infinity, and out-of-range model hallucinated values.
 */
export const boundedNumber = (min?: number, max?: number) => {
  let schema = z.number().refine((val) => Number.isFinite(val), {
    message: "Value must be a finite number (cannot be NaN or Infinity)",
  });
  if (min !== undefined) {
    schema = schema.min(min, { message: `Value must be at least ${min}` });
  }
  if (max !== undefined) {
    schema = schema.max(max, { message: `Value must be at most ${max}` });
  }
  return schema;
};

/**
 * Normalized 0.0 - 1.0 confidence score.
 */
export const confidenceScoreSchema = boundedNumber(0, 1);

/**
 * Standard classification for model confidence and certainty.
 * Prevents models from fabricating answers when certainty is low.
 */
export const ConfidenceLevelEnum = z.enum([
  "high",
  "medium",
  "low",
  "uncertain",
  "unavailable",
]);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelEnum>;

/**
 * Strips code fences (e.g. ```json ... ```) and extracts raw JSON.
 */
export function cleanJsonString(raw: string): string {
  if (!raw || typeof raw !== "string") {
    return "";
  }
  let cleaned = raw.trim();
  if (cleaned.startsWith("```")) {
    const lines = cleaned.split("\n");
    if (lines[0].startsWith("```")) {
      lines.shift();
    }
    if (lines.length > 0 && lines[lines.length - 1].trim().startsWith("```")) {
      lines.pop();
    }
    cleaned = lines.join("\n").trim();
  }
  return cleaned;
}

/**
 * Diagnostic vision output schema used for internal sanity checks,
 * multimodal capability verification, and integration tests.
 */
export const DiagnosticVisionOutputSchema = z.object({
  imageSummary: z.string().min(1, "imageSummary cannot be empty"),
  detectedSubjects: z.array(z.string().min(1)),
  aspectRatio: z.string().optional(),
  confidence: z.enum(["high", "medium", "low", "uncertain"]),
  qualityAssessment: z.object({
    isClear: z.boolean(),
    lighting: z.enum(["good", "fair", "poor", "unknown"]),
  }),
});

export type DiagnosticVisionOutput = z.infer<typeof DiagnosticVisionOutputSchema>;
