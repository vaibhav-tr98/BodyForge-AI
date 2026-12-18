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
  maxSizeBytes?: number;
}

const ALLOWED_IMAGE_EXT_REGEX = /\.(jpe?g|png|webp)$/i;

function resolveUploadFilename(file: File | Blob): string {
  if (file instanceof File && ALLOWED_IMAGE_EXT_REGEX.test(file.name)) {
    return file.name;
  }
  const mime = (file.type || "").toLowerCase();
  if (mime === "image/png") return "upload.png";
  if (mime === "image/webp") return "upload.webp";
  return "upload.jpg";
}

function encodeCanvasBounded(
  img: HTMLImageElement,
  startWidth: number,
  startHeight: number,
  format: "image/jpeg" | "image/webp" | "image/png",
  startQuality: number,
  maxSizeBytes: number | undefined,
  fallbackFile: File
): Promise<Blob> {
  const renderPass = (w: number, h: number, q: number): Promise<Blob | null> =>
    new Promise((res) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        res(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => res(blob),
        format,
        format === "image/png" ? undefined : q
      );
    });

  return (async () => {
    let latestBlob = await renderPass(startWidth, startHeight, startQuality);
    if (!latestBlob) return fallbackFile;

    if (maxSizeBytes && latestBlob.size > maxSizeBytes) {
      const stepConfigs = [
        { scale: 0.85, q: 0.72, nextFormat: format === "image/png" ? ("image/jpeg" as const) : format },
        { scale: 0.7, q: 0.6, nextFormat: format === "image/png" ? ("image/jpeg" as const) : format },
      ];
      for (const step of stepConfigs) {
        const nextW = Math.max(320, Math.round(startWidth * step.scale));
        const nextH = Math.max(320, Math.round(startHeight * step.scale));
        const candidate = await new Promise<Blob | null>((res) => {
          const canvas = document.createElement("canvas");
          canvas.width = nextW;
          canvas.height = nextH;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            res(null);
            return;
          }
          ctx.drawImage(img, 0, 0, nextW, nextH);
          canvas.toBlob((blob) => res(blob), step.nextFormat, step.q);
        });
        if (candidate && candidate.size < latestBlob.size) {
          latestBlob = candidate;
          if (latestBlob.size <= maxSizeBytes) break;
        }
      }
    }

    return latestBlob;
  })();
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
    maxSizeBytes,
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

      void encodeCanvasBounded(
        img,
        width,
        height,
        outputFormat,
        quality,
        maxSizeBytes,
        file
      ).then(resolve, () => resolve(file));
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
  formData.append("image", file, resolveUploadFilename(file));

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
      signal,
      timeout: 45000,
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
