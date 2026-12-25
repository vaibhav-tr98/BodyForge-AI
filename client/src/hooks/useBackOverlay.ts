import { useEffect, useRef } from "react";
import { backButtonCoordinator } from "../services/nativeApp.service";

let overlayIdCounter = 0;

export interface UseBackOverlayOptions {
  id?: string;
  canDismiss?: () => boolean;
}

/**
 * Registers an open modal, dialog, drawer, or sheet with the centralized
 * Android hardware back-button coordinator using LIFO precedence.
 */
export function useBackOverlay(
  isOpen: boolean,
  onDismiss: () => void,
  options?: UseBackOverlayOptions
): void {
  const idRef = useRef<string | null>(null);
  const onDismissRef = useRef(onDismiss);
  const canDismissRef = useRef(options?.canDismiss);
  const explicitId = options?.id;

  useEffect(() => {
    onDismissRef.current = onDismiss;
    canDismissRef.current = options?.canDismiss;
  });

  useEffect(() => {
    if (!isOpen) return;
    if (idRef.current === null) {
      idRef.current = explicitId ?? `overlay-${++overlayIdCounter}`;
    } else if (explicitId) {
      idRef.current = explicitId;
    }

    const overlayId = idRef.current;
    const unregister = backButtonCoordinator.registerOverlay({
      id: overlayId,
      onDismiss: () => onDismissRef.current(),
      canDismiss: () => (canDismissRef.current ? canDismissRef.current() : true),
    });
    return unregister;
  }, [isOpen, explicitId]);
}
