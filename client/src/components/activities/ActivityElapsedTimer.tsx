import { useEffect, useState } from "react";
import {
  computeElapsedSecondsFromStart,
  formatDurationClock,
} from "../../types/activity";

interface ActivityElapsedTimerProps {
  startedAt: string;
  className?: string;
}

/**
 * Displays live elapsed session duration strictly derived from server `startedAt`.
 * Ticking updates wall-clock `nowMs` rather than incrementing a counter so
 * browser sleep or tab throttling never causes timer drift.
 */
export function ActivityElapsedTimer({
  startedAt,
  className = "",
}: ActivityElapsedTimerProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const syncNow = () => {
      setNowMs(Date.now());
    };

    const intervalId = setInterval(syncNow, 1000);

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        syncNow();
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      clearInterval(intervalId);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [startedAt]);

  const elapsedSeconds = computeElapsedSecondsFromStart(startedAt, nowMs);

  return (
    <span
      data-testid="activity-elapsed-timer"
      className={`font-mono tabular-nums ${className}`}
    >
      {formatDurationClock(elapsedSeconds)}
    </span>
  );
}
