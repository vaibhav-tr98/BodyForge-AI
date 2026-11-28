import { api } from "./api";
import type { ApiResponse } from "../types";

export interface UploadedImage {
  url: string;
  secureUrl: string;
  publicId: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
  accessType?: "authenticated" | "upload";
}

export interface UploadImageOptions {
  folder?: string;
  accessType?: "authenticated" | "upload";
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

export interface ClientCompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  outputFormat?: "image/jpeg" | "image/webp" | "image/png";
}

/**
 * Strips EXIF/GPS metadata and bounds dimensions using client-side HTML Canvas
 * before uploading. This provides immediate client-side bandwidth reduction and
 * privacy preservation in addition to the backend Sharp sanitization pipeline.
 */
export async function compressAndStripClientImage(
  file: File,
  options: ClientCompressOptions = {}
): Promise<Blob> {
  const {
    maxWidth = 1920,
    maxHeight = 1920,
    quality = 0.85,
    outputFormat = file.type === "image/png" ? "image/png" : "image/jpeg",
  } = options;

  // In non-browser / test environments without Canvas, fallback to original file
  if (typeof window === "undefined" || typeof document === "undefined" || !window.HTMLCanvasElement) {
    return file;
  }

  return new Promise<Blob>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let { width, height } = img;

      if (width > maxWidth || height > maxHeight) {
        if (width / height > maxWidth / maxHeight) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            resolve(file);
          }
        },
        outputFormat,
        outputFormat === "image/png" ? undefined : quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

/**
 * Upload an image file or blob to the BodyForge upload gateway.
 * Supports AbortSignal for client-side cancellation.
 */
export async function uploadImage(
  file: File | Blob,
  options: UploadImageOptions = {}
): Promise<UploadedImage> {
  const { folder, accessType, onProgress, signal } = options;

  const formData = new FormData();
  const filename = file instanceof File ? file.name : "upload.jpg";
  formData.append("image", file, filename);

  if (folder) {
    formData.append("folder", folder);
  }
  if (accessType) {
    formData.append("accessType", accessType);
  }

  const response = await api.post<ApiResponse<UploadedImage>>(
    "/api/upload/image",
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      signal,
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round(
            (progressEvent.loaded * 100) / progressEvent.total
          );
          onProgress(percent);
        }
      },
    }
  );

  if (!response.data.success || !response.data.data) {
    throw new Error(response.data.message || "Image upload failed");
  }

  return response.data.data;
}

/**
 * Delete an image by its Cloudinary public ID.
 * Uses standardized contract: DELETE /api/upload/image?publicId={encodedPublicId}
 * Strict tenant isolation is enforced on the backend.
 */
export async function deleteImage(publicId: string): Promise<void> {
  const encodedId = encodeURIComponent(publicId);
  const response = await api.delete<ApiResponse<{ deleted: boolean }>>(
    `/api/upload/image?publicId=${encodedId}`
  );

  if (!response.data.success) {
    throw new Error(response.data.message || "Failed to delete image");
  }
}
