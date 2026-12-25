import { useEffect, useState } from "react";

const EDITABLE_NON_KEYBOARD_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isKeyboardEditableElement(el: Element | null): el is HTMLElement {
  if (!el) return false;
  const tagName = el.tagName.toUpperCase();
  if (tagName === "TEXTAREA") {
    return !(el as HTMLTextAreaElement).disabled && !(el as HTMLTextAreaElement).readOnly;
  }
  if (tagName === "INPUT") {
    const input = el as HTMLInputElement;
    return (
      !input.disabled &&
      !input.readOnly &&
      !EDITABLE_NON_KEYBOARD_INPUT_TYPES.has((input.type || "text").toLowerCase())
    );
  }
  return (el as HTMLElement).isContentEditable === true;
}

export interface VisualViewportKeyboardState {
  isKeyboardOpen: boolean;
  keyboardHeight: number;
}

let activeKeyboardOpenFlag = false;

export function isSoftKeyboardCurrentlyOpen(): boolean {
  return activeKeyboardOpenFlag && isKeyboardEditableElement(
    typeof document !== "undefined" ? document.activeElement : null
  );
}

/**
 * Dismisses the soft keyboard by blurring the focused editable element when
 * the visualViewport keyboard detector confirms the keyboard is open.
 * Returns true if a keyboard dismissal was triggered.
 */
export function dismissSoftKeyboardIfOpen(): boolean {
  if (typeof document === "undefined") return false;
  if (!isSoftKeyboardCurrentlyOpen()) return false;
  const el = document.activeElement;
  if (isKeyboardEditableElement(el)) {
    el.blur();
    activeKeyboardOpenFlag = false;
    return true;
  }
  return false;
}

/**
 * Detects soft-keyboard appearance cleanly using window.visualViewport + active
 * editable element tracking, and ensures focused inputs remain unobstructed by
 * fixed mobile bars without requiring extra native plugins.
 */
export function useVisualViewportKeyboard(
  enabled = true
): VisualViewportKeyboardState {
  const [state, setState] = useState<VisualViewportKeyboardState>({
    isKeyboardOpen: false,
    keyboardHeight: 0,
  });

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    let baselineWidth = window.innerWidth;
    let baselineHeight = Math.max(
      window.innerHeight,
      window.visualViewport?.height ?? window.innerHeight
    );
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const evaluateViewport = () => {
      const activeIsEditable = isKeyboardEditableElement(document.activeElement);
      const vv = window.visualViewport;
      const currentWidth = window.innerWidth;
      const currentHeight = vv ? vv.height : window.innerHeight;

      if (Math.abs(currentWidth - baselineWidth) > 20) {
        baselineWidth = currentWidth;
        baselineHeight = Math.max(window.innerHeight, currentHeight);
      } else if (!activeIsEditable && currentHeight > baselineHeight) {
        baselineHeight = currentHeight;
      }

      const rawDelta = Math.max(
        baselineHeight - currentHeight,
        vv ? window.innerHeight - vv.height - vv.offsetTop : 0
      );
      const keyboardDetected = activeIsEditable && rawDelta > 110;
      activeKeyboardOpenFlag = keyboardDetected;

      setState((prev) => {
        const nextHeight = keyboardDetected ? Math.round(rawDelta) : 0;
        if (
          prev.isKeyboardOpen === keyboardDetected &&
          prev.keyboardHeight === nextHeight
        ) {
          return prev;
        }
        return {
          isKeyboardOpen: keyboardDetected,
          keyboardHeight: nextHeight,
        };
      });
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      evaluateViewport();
      if (isKeyboardEditableElement(target)) {
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          evaluateViewport();
          if (typeof target.scrollIntoView === "function") {
            target.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
        }, 120);
      }
    };

    const handleFocusOut = () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        evaluateViewport();
      }, 60);
    };

    const vv = window.visualViewport;
    vv?.addEventListener("resize", evaluateViewport);
    vv?.addEventListener("scroll", evaluateViewport);
    window.addEventListener("resize", evaluateViewport);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);

    return () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      activeKeyboardOpenFlag = false;
      vv?.removeEventListener("resize", evaluateViewport);
      vv?.removeEventListener("scroll", evaluateViewport);
      window.removeEventListener("resize", evaluateViewport);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
    };
  }, [enabled]);

  return state;
}
