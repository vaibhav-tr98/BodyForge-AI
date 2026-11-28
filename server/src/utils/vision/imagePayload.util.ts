import { createHash } from "crypto";
import {
  ALLOWED_VISION_MIME_TYPES,
  SanitizedImageInput,
  SupportedVisionMimeType,
} from "../../services/vision/vision.types";
import { VisionInputError } from "../../services/vision/vision.errors";

export const MAX_VISION_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB matching M4.2.2.2 Multer limit
export const MAX_VISION_DIMENSION = 1920; // 1920px matching M4.2.2.2 Sharp limit
export const MIN_IMAGE_SIGNATURE_BYTES = 12;

export type SupportedImageFormat = "jpeg" | "png" | "webp";

const FORMAT_TO_MIME: Record<SupportedImageFormat, SupportedVisionMimeType> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/**
 * Validates actual binary magic bytes rather than trusting file extensions or MIME headers.
 */
export function detectImageSignature(buffer: Buffer): SupportedImageFormat | null {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < MIN_IMAGE_SIGNATURE_BYTES) {
    return null;
  }

  // JPEG: FF D8 FF followed by a non-zero marker byte
  if (
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff &&
    buffer[3] !== 0x00
  ) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: RIFF (bytes 0-3: 0x52 0x49 0x46 0x46) + WEBP (bytes 8-11: 0x57 0x45 0x42 0x50)
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "webp";
  }

  return null;
}

/**
 * Validates that an image has undergone server-side sanitization and adheres to
 * strict dimension, byte size, binary magic-byte signature, MIME/signature
 * consistency, and buffer presence requirements.
 * Accepts either SanitizedImageInput or ProcessedImage.
 */
export function validateSanitizedImage(input: unknown): SanitizedImageInput {
  if (!input || typeof input !== "object") {
    throw new VisionInputError(
      "Image input must be a valid object containing image properties.",
      400,
      "INVALID_IMAGE_INPUT"
    );
  }

  const candidate = input as Record<string, unknown>;

  // 1. Buffer validation
  if (!candidate.buffer || !Buffer.isBuffer(candidate.buffer)) {
    throw new VisionInputError(
      "Image buffer is missing or not a valid Buffer instance.",
      400,
      "INVALID_IMAGE_INPUT"
    );
  }

  const buffer = candidate.buffer;
  if (buffer.length === 0) {
    throw new VisionInputError(
      "Image buffer is empty (0 bytes).",
      400,
      "INVALID_IMAGE_INPUT"
    );
  }

  if (buffer.length > MAX_VISION_FILE_SIZE_BYTES) {
    throw new VisionInputError(
      `Image size (${Math.round(buffer.length / (1024 * 1024))}MB) exceeds the maximum limit of 10MB.`,
      413,
      "IMAGE_TOO_LARGE"
    );
  }

  // 2. MIME type validation against strict allowlist
  const rawMime = typeof candidate.mimeType === "string" ? candidate.mimeType.trim().toLowerCase() : "";
  if (!ALLOWED_VISION_MIME_TYPES.includes(rawMime as SupportedVisionMimeType)) {
    throw new VisionInputError(
      `Unsupported MIME type: '${rawMime || "unknown"}'. Allowed formats are JPEG, PNG, and WebP.`,
      400,
      "UNSUPPORTED_IMAGE_FORMAT"
    );
  }
  const mimeType = rawMime as SupportedVisionMimeType;

  // 3. Defense-in-depth binary signature & MIME/signature consistency validation
  if (buffer.length < MIN_IMAGE_SIGNATURE_BYTES) {
    throw new VisionInputError(
      "Image buffer is malformed or truncated (insufficient bytes for image signature).",
      400,
      "INVALID_IMAGE_INPUT"
    );
  }

  const detectedFormat = detectImageSignature(buffer);
  if (!detectedFormat) {
    throw new VisionInputError(
      "Image buffer failed binary signature verification. Only valid JPEG, PNG, and WebP images are allowed.",
      400,
      "UNSUPPORTED_IMAGE_FORMAT"
    );
  }

  const expectedMimeType = FORMAT_TO_MIME[detectedFormat];
  if (expectedMimeType !== mimeType) {
    throw new VisionInputError(
      `Image MIME type ('${mimeType}') does not match detected binary signature ('${expectedMimeType}').`,
      400,
      "UNSUPPORTED_IMAGE_FORMAT"
    );
  }

  if (candidate.format !== undefined) {
    const declaredFormat =
      typeof candidate.format === "string" ? candidate.format.trim().toLowerCase() : "";
    if (declaredFormat !== detectedFormat) {
      throw new VisionInputError(
        `Image format ('${declaredFormat || "invalid"}') does not match detected binary signature ('${detectedFormat}').`,
        400,
        "UNSUPPORTED_IMAGE_FORMAT"
      );
    }
  }

  // 4. Dimension validation (bounded, finite, positive)
  const width = typeof candidate.width === "number" ? candidate.width : NaN;
  const height = typeof candidate.height === "number" ? candidate.height : NaN;

  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new VisionInputError(
      "Image width and height must be positive, non-zero finite numbers.",
      400,
      "INVALID_IMAGE_DIMENSIONS"
    );
  }

  const roundedWidth = Math.round(width);
  const roundedHeight = Math.round(height);
  if (
    roundedWidth < 1 ||
    roundedHeight < 1 ||
    width > MAX_VISION_DIMENSION ||
    height > MAX_VISION_DIMENSION
  ) {
    throw new VisionInputError(
      `Image dimensions (${width}x${height}) exceed maximum allowed dimensions of ${MAX_VISION_DIMENSION}x${MAX_VISION_DIMENSION}.`,
      400,
      "INVALID_IMAGE_DIMENSIONS"
    );
  }

  // 5. Size metadata validation (accepts either sizeBytes or size; returns authoritative buffer length)
  const rawSize = candidate.sizeBytes ?? candidate.size;
  if (rawSize !== undefined) {
    if (
      typeof rawSize !== "number" ||
      !Number.isFinite(rawSize) ||
      rawSize <= 0 ||
      rawSize > MAX_VISION_FILE_SIZE_BYTES
    ) {
      throw new VisionInputError(
        "Image size metadata must be a positive finite byte count within the 10MB limit.",
        400,
        "INVALID_IMAGE_INPUT"
      );
    }
  }

  return {
    buffer,
    mimeType,
    width: roundedWidth,
    height: roundedHeight,
    sizeBytes: buffer.length,
  };
}

/**
 * Computes a deterministic SHA-256 hash of the sanitized image buffer.
 * Used for cache keys, duplicate detection, and audit trails without persisting raw bytes.
 */
export function hashImageBuffer(buffer: Buffer): string {
  if (!buffer || !Buffer.isBuffer(buffer)) {
    throw new VisionInputError("Cannot hash invalid buffer", 400, "INVALID_IMAGE_INPUT");
  }
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Converts a sanitized image buffer into the inline data payload expected by the Gemini API.
 * Never logs or prints the base64 string.
 */
export function bufferToInlineData(image: SanitizedImageInput): {
  mimeType: string;
  data: string;
} {
  return {
    mimeType: image.mimeType,
    data: image.buffer.toString("base64"),
  };
}
