import { useState, useRef, useEffect } from "react";
import { useSyncStatus, retryFailedMutations } from "../../lib/syncQueue";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import { CloudOff, RefreshCw, AlertTriangle, CloudRain } from "lucide-react";

export default function SyncIndicator() {
  const status = useSyncStatus();
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useBackOverlay(isOpen, () => setIsOpen(false), { id: "sync-indicator-dialog" });

  // Close popover when clicking outside or pressing Escape
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const hasConflict = status.conflictCount > 0;
  const hasFailed = status.failedCount > 0;
  const hasPending = status.pendingCount > 0;
  const isSyncing = status.isSyncing;
  const isOffline = !status.isOnline;

  const isIdleOnline = !hasConflict && !hasFailed && !isSyncing && !isOffline && !hasPending;

  if (isIdleOnline) {
    return null;
  }

  let Icon = RefreshCw;
  let iconClass = "text-[#4B5563]";
  let label = "Sync Status";

  if (hasConflict || hasFailed) {
    Icon = AlertTriangle;
    iconClass = "text-red-600";
    label = hasConflict ? "Sync conflict" : "Sync failed";
  } else if (isSyncing) {
    Icon = RefreshCw;
    iconClass = "text-cyan-600 animate-spin";
    label = "Syncing";
  } else if (isOffline) {
    Icon = CloudOff;
    iconClass = "text-amber-600";
    label = "Offline";
  } else if (hasPending) {
    Icon = CloudRain;
    iconClass = "text-[#4B5563]";
    label = "Pending sync";
  }

  return (
    <div className="relative flex items-center" ref={popoverRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`flex h-11 w-11 items-center justify-center rounded-lg transition hover:bg-[#F1F3F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
          isOpen ? "bg-[#F1F3F5]" : ""
        }`}
        aria-label={label}
        aria-expanded={isOpen}
      >
        <Icon size={20} className={iconClass} />
        <span className="sr-only" aria-live="polite">
          {label}
        </span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Sync status details"
          className="absolute right-0 top-full mt-2 w-[min(16rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-xl z-50"
        >
          <h3 className="mb-2 text-sm font-semibold text-[#111827]">Sync Status</h3>

          <div className="flex flex-col gap-2 text-sm text-[#4B5563]">
            {isOffline && (
              <p className="flex items-center gap-2">
                <CloudOff size={16} className="text-amber-600 shrink-0" />
                Offline. Changes are being saved locally.
              </p>
            )}

            {isSyncing && (
              <p className="flex items-center gap-2">
                <RefreshCw size={16} className="animate-spin text-cyan-600 shrink-0" />
                Synchronizing offline workout changes.
              </p>
            )}

            {!isSyncing && hasPending && (
              <p>
                {status.pendingCount} workout change(s) waiting to sync.
              </p>
            )}

            {hasFailed && (
              <div className="mt-1 rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                <p className="mb-2 font-medium flex items-center gap-2">
                  <AlertTriangle size={16} className="text-red-600 shrink-0" />
                  {status.failedCount} workout(s) failed to sync.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    retryFailedMutations();
                    setIsOpen(false);
                  }}
                  className="w-full min-h-[38px] rounded bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition"
                >
                  Retry Sync
                </button>
              </div>
            )}

            {hasConflict && (
              <div className="mt-1 rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">
                <p className="font-medium flex items-center gap-2 mb-1">
                  <AlertTriangle size={16} className="text-red-600 shrink-0" />
                  {status.conflictCount} workout(s) have conflicts.
                </p>
                <p className="text-xs text-red-700">
                  Please review this workout session to resolve the conflict.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
