import React, { useState, useRef, useCallback, useEffect } from "react";
import {
  Upload,
  Camera,
  X,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  Image as ImageIcon,
} from "lucide-react";
import {
  uploadImage,
  deleteImage,
  compressAndStripClientImage,
  type UploadedImage,
} from "../../services/upload.service";
import { getErrorMessage } from "../../services/api";

export interface ImageUploadProps {
  /** Called when the image is successfully uploaded to the storage gateway */
  onUploadComplete?: (result: UploadedImage) => void;
  /** Called when a valid local file is selected/ready (e.g. if autoUpload is false or for preview) */
  onFileSelected?: (file: File) => void;
  /** Called when an upload or validation error occurs */
  onError?: (error: Error) => void;
  /** Called when the user removes the active image */
  onRemove?: () => void;
  /** Cloudinary target folder under the user namespace (e.g. "progress", "meals", "coach") */
  folder?: string;
  /** Access delivery type: "authenticated" (signed URLs, private) or "upload" (public) */
  accessType?: "authenticated" | "upload";
  /** Maximum file size in megabytes (default: 10MB) */
  maxSizeMB?: number;
  /** Permitted MIME types (default: JPEG, PNG, WebP) */
  acceptedTypes?: string[];
  /** Whether to automatically start upload upon file selection (default: true) */
  autoUpload?: boolean;
  /** Whether removing an uploaded asset triggers remote deletion on Cloudinary (default: true) */
  autoDeleteOnRemove?: boolean;
  /** Enable native mobile camera capture attribute (e.g. "environment" for back camera) */
  capture?: boolean | "user" | "environment";
  /** Whether the upload zone is disabled */
  disabled?: boolean;
  /** Custom wrapper CSS class */
  className?: string;
  /** Optional heading label */
  label?: string;
  /** Optional helper text */
  helperText?: string;
  /** Initial or existing image preview URL (e.g. from existing progress photo) */
  value?: string | null;
}

const DEFAULT_ACCEPTED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const ImageUpload: React.FC<ImageUploadProps> = ({
  onUploadComplete,
  onFileSelected,
  onError,
  onRemove,
  folder = "general",
  accessType,
  maxSizeMB = 10,
  acceptedTypes = DEFAULT_ACCEPTED_TYPES,
  autoUpload = true,
  autoDeleteOnRemove = true,
  capture = "environment",
  disabled = false,
  className = "",
  label,
  helperText,
  value = null,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(value);
  const [prevValue, setPrevValue] = useState<string | null>(value);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedPublicId, setUploadedPublicId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const dropZoneRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Adjust preview state during render when external `value` prop changes
  if (!Object.is(prevValue, value)) {
    setPrevValue(value);
    setPreviewUrl(value);
  }

  // Clean up object URLs and abort in-flight uploads on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const validateFile = useCallback(
    (file: File): string | null => {
      if (!acceptedTypes.includes(file.type.toLowerCase())) {
        return "Invalid file format. Please upload a JPEG, PNG, or WebP image.";
      }
      const maxSizeBytes = maxSizeMB * 1024 * 1024;
      if (file.size > maxSizeBytes) {
        return `File size exceeds ${maxSizeMB}MB limit. Please choose a smaller image.`;
      }
      return null;
    },
    [acceptedTypes, maxSizeMB]
  );

  const performUpload = useCallback(
    async (file: File) => {
      // Abort any prior in-flight request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsUploading(true);
      setUploadProgress(0);
      setErrorMessage(null);
      setUploadSuccess(false);

      try {
        // Strip EXIF and downscale on client canvas if needed
        const preparedBlob = await compressAndStripClientImage(file);

        const result = await uploadImage(preparedBlob, {
          folder,
          accessType,
          signal: controller.signal,
          onProgress: (percent) => setUploadProgress(percent),
        });

        setUploadedPublicId(result.publicId);
        setUploadSuccess(true);
        setUploadProgress(100);
        if (onUploadComplete) {
          onUploadComplete(result);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) {
          return;
        }
        const errorMsg = getErrorMessage(err);
        setErrorMessage(errorMsg);
        if (onError) {
          onError(err instanceof Error ? err : new Error(errorMsg));
        }
      } finally {
        setIsUploading(false);
      }
    },
    [folder, accessType, onUploadComplete, onError]
  );

  const handleFileProcess = useCallback(
    (file: File) => {
      setErrorMessage(null);
      setUploadSuccess(false);

      const validationError = validateFile(file);
      if (validationError) {
        setErrorMessage(validationError);
        if (onError) {
          onError(new Error(validationError));
        }
        return;
      }

      // Revoke prior blob preview if any
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }

      const localBlobUrl = URL.createObjectURL(file);
      setPreviewUrl(localBlobUrl);
      setSelectedFile(file);

      if (onFileSelected) {
        onFileSelected(file);
      }

      if (autoUpload) {
        void performUpload(file);
      }
    },
    [validateFile, previewUrl, onFileSelected, autoUpload, performUpload, onError]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
    // Reset input so same file can be re-selected if deleted
    e.target.value = "";
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading && !isDeleting) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (disabled || isUploading || isDeleting) return;

    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
  };

  const handleClear = useCallback(async () => {
    if (isDeleting) return;

    // If currently uploading, cancel in-flight network request
    if (isUploading) {
      abortControllerRef.current?.abort();
      setIsUploading(false);
      setUploadProgress(0);
    }

    // Remote asset lifecycle: if asset was uploaded during this session, delete it from Cloudinary
    if (uploadedPublicId && autoDeleteOnRemove) {
      setIsDeleting(true);
      setErrorMessage(null);
      try {
        await deleteImage(uploadedPublicId);
      } catch (err: unknown) {
        const errorMsg = getErrorMessage(err);
        setErrorMessage(`Failed to remove image from server: ${errorMsg}`);
        setIsDeleting(false);
        // Do not silently proceed with UI removal if remote deletion failed
        return;
      }
      setIsDeleting(false);
    }

    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }

    setPreviewUrl(null);
    setSelectedFile(null);
    setUploadedPublicId(null);
    setErrorMessage(null);
    setUploadSuccess(false);
    setUploadProgress(0);

    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";

    if (onRemove) {
      onRemove();
    }
  }, [previewUrl, onRemove, uploadedPublicId, autoDeleteOnRemove, isDeleting, isUploading]);

  const handleRetry = () => {
    if (selectedFile) {
      void performUpload(selectedFile);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || isUploading || isDeleting) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInputRef.current?.click();
    } else if (e.key === "Escape" && previewUrl) {
      e.preventDefault();
      void handleClear();
    }
  };

  const acceptString = acceptedTypes.join(",");
  const captureValue =
    capture === true
      ? "environment"
      : typeof capture === "string"
      ? capture
      : undefined;

  return (
    <div className={`w-full ${className}`}>
      {label && (
        <label className="mb-1.5 block text-sm font-semibold text-[#111827]">
          {label}
        </label>
      )}

      {/* Hidden inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept={acceptString}
        className="hidden"
        onChange={handleInputChange}
        disabled={disabled || isUploading || isDeleting}
        data-testid="file-input"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept={acceptString}
        capture={captureValue}
        className="hidden"
        onChange={handleInputChange}
        disabled={disabled || isUploading || isDeleting}
        data-testid="camera-input"
      />

      {/* Active Preview State */}
      {previewUrl ? (
        <div className="relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-3 shadow-xs">
          <div className="relative aspect-video max-h-72 w-full overflow-hidden rounded-lg bg-gray-50 flex items-center justify-center">
            <img
              src={previewUrl}
              alt="Uploaded preview"
              className="max-h-72 w-full object-contain"
            />

            {/* Upload Overlay */}
            {isUploading && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 p-4 text-white backdrop-blur-xs"
                aria-live="polite"
                aria-busy="true"
              >
                <div className="mb-3 h-8 w-8 animate-spin rounded-full border-3 border-cyan-400 border-t-transparent" />
                <p className="text-sm font-medium">
                  Uploading image... {uploadProgress}%
                </p>
                <div className="mt-2 h-2 w-48 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-cyan-400 transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                    role="progressbar"
                    aria-valuenow={uploadProgress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  />
                </div>
              </div>
            )}

            {/* Deleting Overlay */}
            {isDeleting && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 p-4 text-white backdrop-blur-xs"
                aria-live="polite"
                aria-busy="true"
              >
                <div className="mb-2 h-7 w-7 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <p className="text-xs font-semibold">Removing from server...</p>
              </div>
            )}

            {/* Upload Success Badge */}
            {uploadSuccess && !isUploading && !isDeleting && (
              <div className="absolute top-2 left-2 flex items-center gap-1.5 rounded-full bg-emerald-600/90 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-xs">
                <CheckCircle2 size={14} />
                <span>Uploaded</span>
              </div>
            )}

            {/* Remove / Clear Button (Min 44x44px touch target) */}
            {!isUploading && (
              <button
                type="button"
                onClick={() => void handleClear()}
                disabled={disabled || isDeleting}
                className="absolute top-2 right-2 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80 focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:opacity-50"
                aria-label="Remove image"
                data-testid="remove-image-button"
              >
                {isDeleting ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  <X size={20} />
                )}
              </button>
            )}
          </div>

          {/* Selected File Details Footer */}
          {selectedFile && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280] min-w-0">
              <span className="min-w-0 break-all font-medium text-[#111827]">
                {selectedFile.name}
              </span>
              <span className="shrink-0">{(selectedFile.size / (1024 * 1024)).toFixed(2)} MB</span>
            </div>
          )}
        </div>
      ) : (
        /* Empty / Drop Zone State */
        <div
          ref={dropZoneRef}
          role="button"
          tabIndex={disabled ? -1 : 0}
          onKeyDown={handleKeyDown}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => {
            if (!disabled && !isUploading && !isDeleting) {
              fileInputRef.current?.click();
            }
          }}
          className={`group relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition cursor-pointer select-none ${
            isDragging
              ? "border-cyan-500 bg-cyan-50/50 ring-2 ring-cyan-400/30"
              : "border-[#E5E7EB] bg-[#FFFFFF] hover:border-cyan-400 hover:bg-gray-50/50"
          } ${disabled ? "opacity-50 cursor-not-allowed pointer-events-none" : ""}`}
          aria-label={label || "Upload image"}
          data-testid="drop-zone"
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-cyan-50 text-cyan-600 transition group-hover:scale-105">
            <Upload size={24} />
          </div>

          <p className="text-sm font-semibold text-[#111827]">
            Click to upload or drag & drop
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            JPEG, PNG, or WebP up to {maxSizeMB}MB
          </p>

          {/* Mobile Camera Option Button (Min 44x44px touch target) */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!disabled && !isUploading && !isDeleting) {
                  cameraInputRef.current?.click();
                }
              }}
              className="flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] shadow-2xs transition hover:bg-gray-50 hover:text-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-500"
              aria-label="Take photo with camera"
              data-testid="camera-button"
            >
              <Camera size={16} className="text-cyan-600" />
              <span>Take Photo</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!disabled && !isUploading && !isDeleting) {
                  fileInputRef.current?.click();
                }
              }}
              className="flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] shadow-2xs transition hover:bg-gray-50 hover:text-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-500"
              aria-label="Browse files from device"
              data-testid="browse-button"
            >
              <ImageIcon size={16} className="text-[#6B7280]" />
              <span>Browse Files</span>
            </button>
          </div>
        </div>
      )}

      {/* Error Message with Retry */}
      {errorMessage && (
        <div
          className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
          role="alert"
          data-testid="upload-error"
        >
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
          <div className="flex-1">
            <p className="font-semibold">{errorMessage}</p>
          </div>
          {selectedFile && !isUploading && !isDeleting && (
            <button
              type="button"
              onClick={handleRetry}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center font-bold text-red-800 underline hover:text-red-900 focus:outline-none"
              aria-label="Retry upload"
              data-testid="retry-upload-button"
            >
              <RefreshCw size={14} className="mr-1" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {helperText && !errorMessage && (
        <p className="mt-1.5 text-xs text-[#6B7280]">{helperText}</p>
      )}
    </div>
  );
};

export default ImageUpload;
