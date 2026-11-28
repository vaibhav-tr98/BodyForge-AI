import { VisionTask } from "./vision.types";
import {
  DiagnosticVisionOutput,
  DiagnosticVisionOutputSchema,
} from "./vision.schemas";

/**
 * Standard system instructions for BodyForge AI multimodal vision models.
 * Enforces strict JSON adherence, prohibits speculative hallucinations,
 * and mandates explicit uncertainty representation.
 */
export const VISION_SYSTEM_INSTRUCTION_BASE = `You are BodyForge AI's computer vision analysis engine.
Analyze the provided image with high precision and return your findings ONLY as a strict JSON object.

Mandatory formatting and behavioral rules:
1. Output MUST be valid, parseable JSON conforming strictly to the requested schema.
2. Do NOT wrap output in markdown code fences or preface with introductory text.
3. Do NOT hallucinate or invent attributes not clearly visible in the image.
4. If an attribute cannot be determined with certainty, set confidence to "uncertain" or "unavailable".
5. Provide objective, factual observations relevant to personal fitness, posture, nutrition, or physical progress.`;

/**
 * Internal diagnostic vision task for multimodal integration testing and health verification.
 */
export const DIAGNOSTIC_VISION_TASK: VisionTask<DiagnosticVisionOutput> = {
  id: "diagnostic-vision-test",
  version: "1.0.0",
  cacheScope: "global",
  systemInstruction: `${VISION_SYSTEM_INSTRUCTION_BASE}
Your task is to analyze the general composition, subject matter, and visual clarity of the uploaded fitness/wellness image.`,
  userPrompt:
    "Evaluate this image and provide: imageSummary, detectedSubjects list, confidence level ('high', 'medium', 'low', 'uncertain'), and qualityAssessment (isClear boolean, lighting condition 'good'|'fair'|'poor'|'unknown'). Return strict JSON.",
  schema: DiagnosticVisionOutputSchema,
  options: {
    maxOutputTokens: 1024,
    temperature: 0.1,
    timeoutMs: 30000,
    enableCache: true,
    cacheTtlSeconds: 86400,
  },
};
