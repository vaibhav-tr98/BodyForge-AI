import { useState } from "react";
import { AlertTriangle, Bell, BellOff, Clock, Pause, Play, RotateCcw, X } from "lucide-react";
import type { UseRestTimerResult } from "../../hooks/useRestTimer";
import {
  REST_TIMER_MAX_SECONDS,
  REST_TIMER_MIN_SECONDS,
  REST_TIMER_PRESETS,
} from "../../services/restTimer.service";

interface RestTimerCardProps {
  timer: UseRestTimerResult;
}

export default function RestTimerCard({ timer }: RestTimerCardProps) {
  const {
    timeLeft,
    status,
    isActive,
    defaultSeconds,
    capability,
    notificationMode,
    toggle,
    reset,
    dismiss,
    selectDuration,
    enableNotifications,
    openExactAlarmSettings,
  } = timer;
  const [showCustom, setShowCustom] = useState(false);
  const [customInput, setCustomInput] = useState(String(defaultSeconds));
  const [customError, setCustomError] = useState<string | null>(null);

  const isPresetSelected = REST_TIMER_PRESETS.some((p) => p === defaultSeconds);

  const handleApplyCustom = () => {
    const trimmed = customInput.trim();
    if (!/^\d+$/.test(trimmed)) {
      setCustomError(`Enter ${REST_TIMER_MIN_SECONDS}–${REST_TIMER_MAX_SECONDS} seconds.`);
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (
      !Number.isSafeInteger(parsed) ||
      parsed < REST_TIMER_MIN_SECONDS ||
      parsed > REST_TIMER_MAX_SECONDS
    ) {
      setCustomError(`Enter ${REST_TIMER_MIN_SECONDS}–${REST_TIMER_MAX_SECONDS} seconds.`);
      return;
    }
    setCustomError(null);
    selectDuration(parsed);
    setShowCustom(false);
  };

  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;

  const showPromptEnable =
    capability.supported &&
    (capability.permission === "prompt" ||
      capability.permission === "prompt-with-rationale");
  const showDeniedNotice =
    capability.supported && capability.permission === "denied";
  const showInexactNotice =
    capability.supported &&
    capability.permission === "granted" &&
    capability.exactAlarm !== "granted" &&
    capability.exactAlarm !== "unsupported";
  const showExactReadyBadge =
    capability.supported &&
    isActive &&
    notificationMode === "exact";

  return (
    <div
      data-testid="rest-timer"
      data-timer-status={status}
      className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-2.5 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center justify-center h-[44px] w-[44px] shrink-0 rounded-full bg-cyan-50 text-cyan-600">
            <Clock size={20} />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold text-[#6B7280] uppercase tracking-wider break-words">
                Rest Timer
              </span>
              {status === "completed" && (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Done
                </span>
              )}
              {status === "paused" && (
                <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  Paused
                </span>
              )}
              {showExactReadyBadge && (
                <span
                  data-testid="rest-timer-alert-set"
                  className="inline-flex items-center gap-1 rounded-full bg-cyan-50 border border-cyan-200 px-2 py-0.5 text-[10px] font-bold text-cyan-800"
                >
                  <Bell size={10} aria-hidden="true" />
                  Alert set
                </span>
              )}
            </div>
            <span
              data-testid="rest-timer-display"
              className={`text-xl sm:text-2xl font-bold tabular-nums leading-none mt-1 ${
                timeLeft === 0 ? "text-emerald-500" : "text-[#111827]"
              }`}
            >
              {mins.toString().padStart(2, "0")}:{secs.toString().padStart(2, "0")}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 min-w-0 max-w-full">
          <button
            type="button"
            onClick={toggle}
            aria-label={isActive ? "Pause timer" : "Play timer"}
            className="flex h-[44px] w-[44px] min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] text-[#111827] hover:bg-[#F1F3F5] transition shadow-sm"
          >
            {isActive ? (
              <Pause size={20} className="fill-current" />
            ) : (
              <Play size={20} className="fill-current ml-1" />
            )}
          </button>
          <button
            type="button"
            onClick={reset}
            aria-label="Reset timer"
            className="flex h-[44px] w-[44px] min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] text-[#6B7280] hover:bg-[#F1F3F5] transition shadow-sm"
          >
            <RotateCcw size={18} />
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss timer"
            className="flex h-[44px] w-[44px] min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-red-50 border border-red-100 text-red-500 hover:bg-red-100 transition shadow-sm"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Rest duration presets & custom duration */}
      <div className="space-y-2 pt-1 border-t border-[#F1F3F5]">
        <div
          role="group"
          aria-label="Rest timer presets"
          className="flex flex-wrap items-center gap-1.5 min-w-0"
        >
          {REST_TIMER_PRESETS.map((preset) => {
            const active = defaultSeconds === preset;
            return (
              <button
                key={preset}
                type="button"
                data-testid={`rest-preset-${preset}`}
                aria-pressed={active}
                onClick={() => {
                  setCustomError(null);
                  setShowCustom(false);
                  selectDuration(preset);
                }}
                className={`min-h-[44px] min-w-[56px] rounded-xl border px-3 py-1.5 text-xs font-bold tabular-nums transition ${
                  active
                    ? "bg-cyan-600 border-cyan-600 text-white shadow-sm"
                    : "bg-[#F7F8FA] border-[#E5E7EB] text-[#374151] hover:bg-[#F1F3F5]"
                }`}
              >
                {preset}s
              </button>
            );
          })}
          <button
            type="button"
            data-testid="rest-preset-custom-toggle"
            aria-expanded={showCustom}
            onClick={() => {
              setCustomInput(String(defaultSeconds));
              setCustomError(null);
              setShowCustom((prev) => !prev);
            }}
            className={`min-h-[44px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
              !isPresetSelected || showCustom
                ? "bg-cyan-50 border-cyan-300 text-cyan-900"
                : "bg-[#F7F8FA] border-[#E5E7EB] text-[#374151] hover:bg-[#F1F3F5]"
            }`}
          >
            {!isPresetSelected ? `Custom (${defaultSeconds}s)` : "Custom"}
          </button>
        </div>

        {showCustom && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="rest-custom-seconds" className="sr-only">
                Custom rest seconds ({REST_TIMER_MIN_SECONDS} to {REST_TIMER_MAX_SECONDS})
              </label>
              <input
                id="rest-custom-seconds"
                data-testid="rest-custom-seconds-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder={`${REST_TIMER_MIN_SECONDS}–${REST_TIMER_MAX_SECONDS}s`}
                value={customInput}
                aria-invalid={customError ? true : undefined}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "" || /^\d+$/.test(val)) {
                    setCustomInput(val);
                    setCustomError(null);
                  }
                }}
                className="w-28 min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 text-center text-sm font-bold text-[#111827] outline-none focus:bg-white focus:ring-2 focus:ring-cyan-500"
              />
              <span className="text-xs font-medium text-[#6B7280]">sec</span>
              <button
                type="button"
                data-testid="rest-custom-seconds-apply"
                onClick={handleApplyCustom}
                className="min-h-[44px] rounded-xl bg-cyan-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-cyan-700 transition"
              >
                Set
              </button>
            </div>
            {customError && (
              <p
                data-testid="rest-custom-seconds-error"
                className="text-[11px] font-semibold text-red-600 break-words"
              >
                {customError}
              </p>
            )}
          </div>
        )}
      </div>

      {showPromptEnable && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-100 bg-cyan-50/60 px-3 py-2 text-xs text-cyan-900">
          <span className="min-w-0 flex-1 break-words leading-snug">
            Enable rest alerts to be notified when your timer finishes in the background.
          </span>
          <button
            type="button"
            data-testid="enable-rest-alerts"
            onClick={() => {
              void enableNotifications();
            }}
            className="min-h-[44px] shrink-0 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-700 transition"
          >
            Enable alerts
          </button>
        </div>
      )}

      {showDeniedNotice && (
        <div
          data-testid="rest-timer-permission-denied"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <BellOff size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <p className="min-w-0 break-words leading-snug">
            Rest notifications are turned off in Android settings. The timer still counts accurately in-app.
          </p>
        </div>
      )}

      {showInexactNotice && (
        <div
          data-testid="rest-timer-inexact-notice"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
            <p className="min-w-0 break-words leading-snug">
              Exact alarm access is off, so background rest alerts may be delayed by Android power saving.
            </p>
          </div>
          <button
            type="button"
            data-testid="open-exact-alarm-settings"
            onClick={() => {
              void openExactAlarmSettings();
            }}
            className="min-h-[44px] shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
          >
            Allow exact timing
          </button>
        </div>
      )}
    </div>
  );
}
