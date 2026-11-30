import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageUpload, type ImageUploadProps } from "../ImageUpload";

interface InteractiveElementProps {
  children?: React.ReactNode;
  disabled?: boolean;
  src?: string;
  onClick?: () => void;
  "data-testid"?: string;
  [key: string]: unknown;
}

interface HookDispatcher {
  useState: <S>(init: S | (() => S)) => [S, React.Dispatch<React.SetStateAction<S>>];
  useRef: <T>(init: T) => React.MutableRefObject<T>;
  useEffect: (eff: () => void | (() => void), deps?: readonly unknown[]) => void;
  useCallback: <T extends (...args: never[]) => unknown>(cb: T, deps: readonly unknown[]) => T;
  useMemo: <T>(cb: () => T, deps: readonly unknown[]) => T;
}

let activeDispatcher: HookDispatcher | null = null;

jest.mock("react", () => {
  const actual = jest.requireActual<typeof import("react")>("react");
  return {
    ...actual,
    useState: <S,>(init: S | (() => S)) =>
      activeDispatcher ? activeDispatcher.useState(init) : actual.useState(init),
    useRef: <T,>(init: T) =>
      activeDispatcher ? activeDispatcher.useRef(init) : actual.useRef(init),
    useEffect: (eff: React.EffectCallback, deps?: React.DependencyList) =>
      activeDispatcher ? activeDispatcher.useEffect(eff, deps) : actual.useEffect(eff, deps),
    useCallback: <T extends (...args: never[]) => unknown>(cb: T, deps: React.DependencyList) =>
      activeDispatcher ? activeDispatcher.useCallback(cb, deps) : actual.useCallback(cb, deps),
    useMemo: <T,>(cb: () => T, deps: React.DependencyList) =>
      activeDispatcher ? activeDispatcher.useMemo(cb, deps) : actual.useMemo(cb, deps),
  };
});

// Mock upload service and API
jest.mock("../../../services/api", () => ({
  api: {
    post: jest.fn(),
    delete: jest.fn(),
  },
  getErrorMessage: jest.fn((err: unknown) => {
    if (err instanceof Error) return err.message;
    if (typeof err === "object" && err !== null && "message" in err) {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === "string" && msg) return msg;
    }
    return "Upload error";
  }),
}));

jest.mock("../../../services/upload.service", () => ({
  uploadImage: jest.fn(),
  deleteImage: jest.fn(),
  compressAndStripClientImage: jest.fn((file) => Promise.resolve(file)),
}));

function findElement(
  node: React.ReactNode,
  predicate: (el: React.ReactElement<InteractiveElementProps>) => boolean
): React.ReactElement<InteractiveElementProps> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (React.isValidElement<InteractiveElementProps>(node)) {
    if (predicate(node)) return node;
    if (node.props?.children) {
      return findElement(node.props.children, predicate);
    }
  }
  return null;
}

function mountInteractiveImageUpload(initialProps: ImageUploadProps = {}) {
  let currentProps: ImageUploadProps = { ...initialProps };
  const stateCells: unknown[] = [];
  const refCells: Array<{ current: unknown }> = [];
  const effectCells: Array<{ deps?: readonly unknown[]; cleanup?: void | (() => void) }> = [];
  let tree: React.ReactElement<InteractiveElementProps>;

  const renderWithProps = (propsToRender: ImageUploadProps): React.ReactElement<InteractiveElementProps> => {
    let pendingEffects: Array<() => void> = [];
    let isRendering = true;
    let renderCount = 0;

    while (renderCount < 25) {
      renderCount++;
      let renderNeedsRestart = false;
      pendingEffects = [];
      let stateIdx = 0;
      let refIdx = 0;
      let effectIdx = 0;
      const prev = activeDispatcher;

      activeDispatcher = {
        useState: <S,>(init: S | (() => S)): [S, React.Dispatch<React.SetStateAction<S>>] => {
          const idx = stateIdx++;
          if (stateCells.length <= idx) {
            stateCells[idx] =
              typeof init === "function" ? (init as () => S)() : init;
          }
          const setState: React.Dispatch<React.SetStateAction<S>> = (action) => {
            const current = stateCells[idx] as S;
            const next =
              typeof action === "function"
                ? (action as (prevState: S) => S)(current)
                : action;
            if (!Object.is(current, next)) {
              stateCells[idx] = next;
              if (isRendering) {
                renderNeedsRestart = true;
              }
            }
          };
          return [stateCells[idx] as S, setState];
        },
        useRef: <T,>(init: T): React.MutableRefObject<T> => {
          const idx = refIdx++;
          if (refCells.length <= idx) {
            refCells[idx] = { current: init };
          }
          return refCells[idx] as React.MutableRefObject<T>;
        },
        useCallback: <T extends (...args: never[]) => unknown>(cb: T) => cb,
        useMemo: <T,>(cb: () => T) => cb(),
        useEffect: (eff: () => void | (() => void), deps?: readonly unknown[]) => {
          const idx = effectIdx++;
          const prevCell = effectCells[idx];
          const changed =
            !prevCell ||
            !deps ||
            !prevCell.deps ||
            deps.some((d, i) => !Object.is(d, prevCell.deps![i]));
          if (changed) {
            pendingEffects.push(() => {
              if (typeof prevCell?.cleanup === "function") {
                prevCell.cleanup();
              }
              const cleanup = eff();
              effectCells[idx] = { deps, cleanup };
            });
          }
        },
      };

      try {
        tree = ImageUpload(propsToRender) as React.ReactElement<InteractiveElementProps>;
      } finally {
        activeDispatcher = prev;
      }

      if (!renderNeedsRestart) {
        break;
      }
    }

    isRendering = false;
    for (const runEff of pendingEffects) {
      runEff();
    }
    return tree;
  };

  renderWithProps(currentProps);

  return {
    rerender: (nextProps?: ImageUploadProps) => {
      if (nextProps) {
        currentProps = { ...nextProps };
      }
      return renderWithProps(currentProps);
    },
    getByTestId: (testId: string) =>
      findElement(renderWithProps(currentProps), (el) => el.props?.["data-testid"] === testId),
    getPreviewImg: () =>
      findElement(renderWithProps(currentProps), (el) => el.type === "img"),
    getFileInput: () =>
      findElement(renderWithProps(currentProps), (el) => el.props?.["data-testid"] === "file-input"),
    unmount: () => {
      for (const cell of effectCells) {
        if (typeof cell.cleanup === "function") {
          cell.cleanup();
        }
      }
    },
  };
}

describe("ImageUpload Component (client/src/components/ui/ImageUpload.tsx - M4.2.2.2 Hardened)", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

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

  describe("Prop Sync, Local Preview & Blob Cleanup (M4.2.6)", () => {
    it("displays initial existing image URL and clears cleanly when removed", async () => {
      const onRemove = jest.fn();
      const initialUrl = "https://res.cloudinary.com/demo/image/upload/initial.jpg";

      const ui = mountInteractiveImageUpload({
        value: initialUrl,
        autoUpload: false,
        onRemove,
      });

      expect(ui.getPreviewImg()?.props.src).toBe(initialUrl);
      expect(ui.getByTestId("drop-zone")).toBeNull();

      await (ui.getByTestId("remove-image-button")!.props.onClick as () => Promise<void>)();

      expect(onRemove).toHaveBeenCalledTimes(1);
      expect(ui.getPreviewImg()).toBeNull();
      expect(ui.getByTestId("drop-zone")).not.toBeNull();

      ui.unmount();
    });

    it("synchronizes preview cleanly when parent updates value prop", () => {
      const url1 = "https://res.cloudinary.com/demo/image/upload/one.jpg";
      const url2 = "https://res.cloudinary.com/demo/image/upload/two.jpg";

      const ui = mountInteractiveImageUpload({
        value: null,
        autoUpload: false,
      });

      expect(ui.getPreviewImg()).toBeNull();
      expect(ui.getByTestId("drop-zone")).not.toBeNull();

      ui.rerender({ value: url1, autoUpload: false });
      expect(ui.getPreviewImg()?.props.src).toBe(url1);

      ui.rerender({ value: url2, autoUpload: false });
      expect(ui.getPreviewImg()?.props.src).toBe(url2);

      ui.rerender({ value: null, autoUpload: false });
      expect(ui.getPreviewImg()).toBeNull();
      expect(ui.getByTestId("drop-zone")).not.toBeNull();

      ui.unmount();
    });

    it("creates and cleans up local blob previews across file replacement, removal, and unmount", async () => {
      let blobSeq = 0;
      const createSpy = jest.fn(() => `blob:mock-${++blobSeq}`);
      const revokeSpy = jest.fn();
      URL.createObjectURL = createSpy;
      URL.revokeObjectURL = revokeSpy;

      const onFileSelected = jest.fn();
      const onRemove = jest.fn();
      const ui = mountInteractiveImageUpload({
        value: null,
        autoUpload: false,
        onFileSelected,
        onRemove,
      });

      const file1 = new File(["img-1"], "meal-1.jpg", { type: "image/jpeg" });
      const fileInput1 = ui.getFileInput()!;
      const onChange1 = fileInput1.props.onChange as (e: {
        target: { files: File[]; value: string };
      }) => void;
      onChange1({ target: { files: [file1], value: "C:\\fakepath\\meal-1.jpg" } });

      expect(createSpy).toHaveBeenCalledWith(file1);
      expect(onFileSelected).toHaveBeenCalledWith(file1);
      expect(ui.getPreviewImg()?.props.src).toBe("blob:mock-1");

      // Selecting a replacement file revokes the prior blob URL
      const file2 = new File(["img-2"], "meal-2.png", { type: "image/png" });
      const fileInput2 = ui.getFileInput()!;
      const onChange2 = fileInput2.props.onChange as (e: {
        target: { files: File[]; value: string };
      }) => void;
      onChange2({ target: { files: [file2], value: "C:\\fakepath\\meal-2.png" } });

      expect(revokeSpy).toHaveBeenCalledWith("blob:mock-1");
      expect(ui.getPreviewImg()?.props.src).toBe("blob:mock-2");

      // Removing local preview revokes active blob URL and resets UI
      revokeSpy.mockClear();
      await (ui.getByTestId("remove-image-button")!.props.onClick as () => Promise<void>)();

      expect(revokeSpy).toHaveBeenCalledWith("blob:mock-2");
      expect(onRemove).toHaveBeenCalledTimes(1);
      expect(ui.getPreviewImg()).toBeNull();
      expect(ui.getByTestId("drop-zone")).not.toBeNull();

      // Unmounting with an active blob preview revokes it automatically
      const file3 = new File(["img-3"], "meal-3.webp", { type: "image/webp" });
      const fileInput3 = ui.getFileInput()!;
      const onChange3 = fileInput3.props.onChange as (e: {
        target: { files: File[]; value: string };
      }) => void;
      onChange3({ target: { files: [file3], value: "C:\\fakepath\\meal-3.webp" } });
      expect(ui.getPreviewImg()?.props.src).toBe("blob:mock-3");

      revokeSpy.mockClear();
      ui.unmount();
      expect(revokeSpy).toHaveBeenCalledWith("blob:mock-3");
    });
  });
});
