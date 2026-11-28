import {
  SanitizedImageInput,
  VisionProviderInstructions,
  VisionProviderResult,
} from "./vision.types";

/**
 * Provider-independent interface for multimodal AI vision execution.
 * Allows BodyForge AI to remain decoupled from underlying model vendors.
 */
export interface IVisionProvider {
  /** Identifier of the vision provider (e.g. "gemini") */
  readonly name: string;

  /** Default model identifier used when no specific model is configured */
  readonly defaultModel: string;

  /** Optional server-controlled allowlist of approved model identifiers */
  readonly allowedModels?: readonly string[];

  /**
   * Dispatches a sanitized image buffer and instructions to the multimodal model.
   *
   * @param image Server-sanitized image buffer and dimensions
   * @param instructions System prompt, user instructions, and model parameters
   * @returns Raw provider result and metadata
   */
  analyzeImage(
    image: SanitizedImageInput,
    instructions: VisionProviderInstructions
  ): Promise<VisionProviderResult>;
}
