import { v2 as cloudinary, UploadApiResponse } from "cloudinary";
import { Readable } from "stream";
import { env } from "../config/env";
import { AppError } from "../errors/AppError";
import logger from "../utils/logger";

export const ALLOWED_UPLOAD_FOLDERS = [
  "general",
  "progress",
  "meals",
  "food",
  "coach",
  "exercises",
] as const;

export type AllowedUploadFolder = typeof ALLOWED_UPLOAD_FOLDERS[number];

const PRIVATE_UPLOAD_FOLDERS = new Set<AllowedUploadFolder>([
  "progress",
  "general",
  "coach",
]);

export function resolveUploadAccessType(
  folder: AllowedUploadFolder,
  requestedInternalAccessType?: "authenticated" | "upload"
): "authenticated" | "upload" {
  if (PRIVATE_UPLOAD_FOLDERS.has(folder)) {
    return "authenticated";
  }
  return requestedInternalAccessType ?? "authenticated";
}

export interface CloudinaryUploadResult {
  url: string;
  secureUrl: string;
  publicId: string;
  format: string;
  width: number;
  height: number;
  bytes: number;
  accessType?: "authenticated" | "upload";
}

export interface CloudinaryUploadOptions {
  userId: string;
  folder?: string;
  tags?: string[];
  accessType?: "authenticated" | "upload";
}

/**
 * Validates that a Cloudinary publicId adheres strictly to the canonical tenant namespace:
 * `bodyforge/users/{authenticatedUserId}/{folder}/{assetId}`
 *
 * Enforces:
 * - Exactly 4 or 5 canonical segments (prefix 'bodyforge', 'users', userId, folder, assetId)
 * - Strict character allowlist per segment (`^[a-zA-Z0-9_-]+$`)
 * - Exact equality check on authenticatedUserId (no prefix/suffix confusion)
 * - Explicit rejection of traversal ('.', '..'), backslashes, percent-encoding ('%'), null bytes, and empty segments
 */
export function validateTenantPublicId(
  publicId: unknown,
  authenticatedUserId: string
): { isValid: boolean; normalizedId?: string; error?: string; statusCode?: number } {
  if (typeof publicId !== "string" || !publicId.trim()) {
    return {
      isValid: false,
      statusCode: 400,
      error: "Public ID is required and must be a non-empty string.",
    };
  }

  const raw = publicId.trim();

  // Reject null bytes, backslashes, control chars, encoded separators, or query chars
  if (/[\0\r\n\\%?#]/.test(raw)) {
    return {
      isValid: false,
      statusCode: 400,
      error: "Public ID contains invalid, backslash, or encoded characters.",
    };
  }

  // Reject consecutive slashes (e.g. "//")
  if (/\/{2,}/.test(raw)) {
    return {
      isValid: false,
      statusCode: 400,
      error: "Public ID cannot contain repeated path separators.",
    };
  }

  // Reject leading or trailing slashes
  if (raw.startsWith("/") || raw.endsWith("/")) {
    return {
      isValid: false,
      statusCode: 400,
      error: "Public ID cannot have leading or trailing path separators.",
    };
  }

  const segments = raw.split("/");

  // Check for traversal segments and empty segments in ANY position first
  for (const seg of segments) {
    if (seg === "." || seg === ".." || !seg) {
      return {
        isValid: false,
        statusCode: 400,
        error: "Path traversal segments ('.' or '..') are strictly prohibited.",
      };
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(seg)) {
      return {
        isValid: false,
        statusCode: 400,
        error: `Invalid characters in path segment: "${seg}".`,
      };
    }
  }

  // Canonical structure: bodyforge / users / :userId / :folder / :assetId...
  if (segments.length < 4 || segments.length > 5) {
    return {
      isValid: false,
      statusCode: 400,
      error: "Public ID does not conform to the canonical namespace structure.",
    };
  }

  // Prefix segments must be exactly 'bodyforge' and 'users'
  if (segments[0] !== "bodyforge" || segments[1] !== "users") {
    return {
      isValid: false,
      statusCode: 400,
      error: "Public ID must reside in the 'bodyforge/users' namespace.",
    };
  }

  // Segment 2 MUST EXACTLY equal the authenticated user ID
  if (segments[2] !== authenticatedUserId) {
    return {
      isValid: false,
      statusCode: 403,
      error: "Access denied: You do not have permission to delete or access this asset.",
    };
  }

  // Segment 3 is the folder
  const folder = segments[3];
  if (!ALLOWED_UPLOAD_FOLDERS.includes(folder as AllowedUploadFolder)) {
    return {
      isValid: false,
      statusCode: 400,
      error: `Folder "${folder}" is not an authorized storage folder.`,
    };
  }

  return { isValid: true, normalizedId: raw };
}

export class CloudinaryService {
  constructor() {
    this.configure();
  }

  private configure(): void {
    if (this.isConfigured()) {
      cloudinary.config({
        cloud_name: env.cloudinaryCloudName,
        api_key: env.cloudinaryApiKey,
        api_secret: env.cloudinaryApiSecret,
        secure: true,
      });
    } else if (this.hasPartialConfiguration() && env.nodeEnv !== "test") {
      logger.warn(
        "Cloudinary configuration is incomplete; image upload and deletion will return 503 until all required Cloudinary environment variables are set",
        {
          hasCloudName: Boolean(env.cloudinaryCloudName),
          hasApiKey: Boolean(env.cloudinaryApiKey),
          hasApiSecret: Boolean(env.cloudinaryApiSecret),
        }
      );
    }
  }

  public hasPartialConfiguration(): boolean {
    const flags = [
      Boolean(env.cloudinaryCloudName),
      Boolean(env.cloudinaryApiKey),
      Boolean(env.cloudinaryApiSecret),
    ];
    const configuredCount = flags.filter(Boolean).length;
    return configuredCount > 0 && configuredCount < flags.length;
  }

  public isConfigured(): boolean {
    return Boolean(
      env.cloudinaryCloudName &&
      env.cloudinaryApiKey &&
      env.cloudinaryApiSecret
    );
  }

  /**
   * Upload an in-memory image buffer to Cloudinary under a user-isolated namespace.
   * Path format: bodyforge/users/:userId/:folder
   * Enforces server-controlled access policy per folder ('authenticated' for private folders).
   */
  public async uploadImage(
    buffer: Buffer,
    options: CloudinaryUploadOptions
  ): Promise<CloudinaryUploadResult> {
    if (!this.isConfigured()) {
      logger.error("Attempted Cloudinary upload but Cloudinary is not configured in env");
      throw new AppError("Image storage service is not configured.", 503);
    }

    if (!options.userId || !options.userId.trim()) {
      throw new AppError("User context is required for image storage.", 400);
    }

    const requestedFolder = (options.folder || "general").toLowerCase().trim();
    if (!ALLOWED_UPLOAD_FOLDERS.includes(requestedFolder as AllowedUploadFolder)) {
      throw new AppError(`Invalid upload folder "${requestedFolder}".`, 400);
    }

    const targetFolder = `bodyforge/users/${options.userId}/${requestedFolder}`;
    const accessType = resolveUploadAccessType(
      requestedFolder as AllowedUploadFolder,
      options.accessType
    );

    return new Promise<CloudinaryUploadResult>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: targetFolder,
          resource_type: "image",
          type: accessType,
          tags: options.tags || ["bodyforge", requestedFolder],
        },
        (error: any, result?: UploadApiResponse) => {
          if (error || !result) {
            logger.error("Cloudinary upload stream failed", {
              error: error?.message || "Unknown Cloudinary error",
              userId: options.userId,
            });
            return reject(new AppError("Failed to store image in cloud repository.", 502));
          }

          // For authenticated assets, generate signed delivery URL
          const secureDeliveryUrl =
            accessType === "authenticated"
              ? cloudinary.url(result.public_id, {
                  type: "authenticated",
                  sign_url: true,
                  secure: true,
                  resource_type: "image",
                })
              : result.secure_url;

          resolve({
            url: secureDeliveryUrl,
            secureUrl: secureDeliveryUrl,
            publicId: result.public_id,
            format: result.format,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
            accessType,
          });
        }
      );

      const readable = new Readable();
      readable._read = () => {};
      readable.push(buffer);
      readable.push(null);
      readable.pipe(uploadStream);
    });
  }

  /**
   * Delete an image from Cloudinary with strict tenant-isolation enforcement.
   * Verifies that the publicId conforms to canonical namespace rules and matches
   * authenticatedUserId before executing Cloudinary destroy.
   */
  public async deleteImage(
    publicId: string,
    authenticatedUserId: string
  ): Promise<boolean> {
    if (!this.isConfigured()) {
      logger.error("Attempted Cloudinary delete but Cloudinary is not configured");
      throw new AppError("Image storage service is not configured.", 503);
    }

    const validation = validateTenantPublicId(publicId, authenticatedUserId);
    if (!validation.isValid || !validation.normalizedId) {
      logger.warn("Unauthorized or malformed Cloudinary deletion attempt", {
        publicId,
        authenticatedUserId,
        error: validation.error,
      });
      throw new AppError(
        validation.error || "Access denied: You do not have permission to delete this asset.",
        validation.statusCode || 403
      );
    }

    const targetPublicId = validation.normalizedId;

    try {
      // First try deleting as authenticated resource; fallback to standard upload if needed
      let result = await cloudinary.uploader.destroy(targetPublicId, {
        resource_type: "image",
        type: "authenticated",
        invalidate: true,
      });

      if (result.result !== "ok") {
        result = await cloudinary.uploader.destroy(targetPublicId, {
          resource_type: "image",
          type: "upload",
          invalidate: true,
        });
      }

      return result.result === "ok" || result.result === "not found";
    } catch (error: any) {
      logger.error("Cloudinary asset deletion failed", {
        publicId: targetPublicId,
        authenticatedUserId,
        error: error.message,
      });
      throw new AppError("Failed to delete image from cloud storage.", 502);
    }
  }

  /**
   * Generates a signed CDN delivery URL for an authenticated asset.
   * Validates that the requesting user owns the asset before signing the URL.
   */
  public generateDeliveryUrl(
    publicId: string,
    authenticatedUserId: string
  ): string {
    if (!this.isConfigured()) {
      logger.error("Attempted Cloudinary delivery URL generation without complete configuration");
      throw new AppError("Image storage service is not configured.", 503);
    }

    const validation = validateTenantPublicId(publicId, authenticatedUserId);
    if (!validation.isValid || !validation.normalizedId) {
      throw new AppError(
        validation.error || "Access denied: You do not have permission to view this asset.",
        validation.statusCode || 403
      );
    }

    return cloudinary.url(validation.normalizedId, {
      type: "authenticated",
      sign_url: true,
      secure: true,
      resource_type: "image",
    });
  }
}

export const cloudinaryService = new CloudinaryService();
