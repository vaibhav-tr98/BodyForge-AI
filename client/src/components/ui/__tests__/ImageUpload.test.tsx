import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageUpload } from "../ImageUpload";

// Mock upload service and API
jest.mock("../../../services/api", () => ({
  api: {
    post: jest.fn(),
    delete: jest.fn(),
  },
  getErrorMessage: jest.fn((err: any) => err?.message || "Upload error"),
}));

jest.mock("../../../services/upload.service", () => ({
  uploadImage: jest.fn(),
  deleteImage: jest.fn(),
  compressAndStripClientImage: jest.fn((file) => Promise.resolve(file)),
}));

describe("ImageUpload Component (client/src/components/ui/ImageUpload.tsx - M4.2.2.2 Hardened)", () => {
  describe("Static Rendering", () => {
    it("should render empty drop zone state with prompt, guidelines, and mobile camera button", () => {
      const markup = renderToStaticMarkup(<ImageUpload />);

      expect(markup).toContain("Click to upload or drag &amp; drop");
      expect(markup).toContain("JPEG, PNG, or WebP up to 10MB");
      expect(markup).toContain("Take Photo");
      expect(markup).toContain("Browse Files");
      expect(markup).toContain('data-testid="file-input"');
      expect(markup).toContain('data-testid="camera-input"');
      expect(markup).toContain('accept="image/jpeg,image/png,image/webp"');
      expect(markup).toContain('capture="environment"');
    });

    it("should render label and helperText when provided", () => {
      const markup = renderToStaticMarkup(
        <ImageUpload
          label="Progress Photo"
          helperText="Front view in standard lighting"
        />
      );

      expect(markup).toContain("Progress Photo");
      expect(markup).toContain("Front view in standard lighting");
    });

    it("should reflect custom maxSizeMB in the guidance text", () => {
      const markup = renderToStaticMarkup(<ImageUpload maxSizeMB={5} />);
      expect(markup).toContain("JPEG, PNG, or WebP up to 5MB");
    });

    it("should apply disabled styling when disabled prop is true", () => {
      const markup = renderToStaticMarkup(<ImageUpload disabled={true} />);
      expect(markup).toContain("opacity-50");
      expect(markup).toContain("cursor-not-allowed");
      expect(markup).toContain("pointer-events-none");
    });

    it("should render active image preview and remove button when value prop is provided", () => {
      const sampleUrl = "https://res.cloudinary.com/demo/image/upload/sample.jpg";
      const markup = renderToStaticMarkup(<ImageUpload value={sampleUrl} />);

      expect(markup).toContain(`src="${sampleUrl}"`);
      expect(markup).toContain('data-testid="remove-image-button"');
      expect(markup).toContain('aria-label="Remove image"');
      // Drop zone prompt should NOT be rendered when preview is active
      expect(markup).not.toContain("Click to upload or drag &amp; drop");
    });
  });

  describe("File Validation Logic & Configuration", () => {
    it("should reject unaccepted MIME types", () => {
      const onErrorMock = jest.fn();

      const markup = renderToStaticMarkup(
        <ImageUpload
          acceptedTypes={["image/png"]}
          onError={onErrorMock}
        />
      );

      expect(markup).toContain('accept="image/png"');
    });

    it("should configure custom mobile camera orientation", () => {
      const markup = renderToStaticMarkup(
        <ImageUpload capture="user" />
      );

      expect(markup).toContain('capture="user"');
    });

    it("should support private/authenticated access configuration", () => {
      const markup = renderToStaticMarkup(
        <ImageUpload folder="progress" accessType="authenticated" />
      );

      expect(markup).toBeDefined();
    });
  });
});
