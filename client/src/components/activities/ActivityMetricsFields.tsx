import React from "react";
import { Info, Plus, Trash2 } from "lucide-react";
import {
  type ActivityDefinition,
  type ActivityMeasurementsFormState,
  MAX_ACTIVITY_INTERVALS,
  MAX_ACTIVITY_NOTES_LENGTH,
  MAX_ACTIVITY_ROUNDS,
  requiresIntervalDetails,
  requiresRoundDetails,
  supportsMetric,
} from "../../types/activity";

interface ActivityMetricsFieldsProps {
  activity: Pick<
    ActivityDefinition,
    "name" | "slug" | "trackingProfile" | "supportedMetrics"
  >;
  mode: "live_complete" | "manual_log";
  form: ActivityMeasurementsFormState;
  errors: Record<string, string>;
  onChange: React.Dispatch<React.SetStateAction<ActivityMeasurementsFormState>>;
  disabled?: boolean;
}

const INPUT_CLASS =
  "w-full min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3 py-2 text-base sm:text-sm text-[#111827] placeholder-[#6B7280] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500 disabled:bg-[#F3F4F6] disabled:text-[#6B7280]";

export function ActivityMetricsFields({
  activity,
  mode,
  form,
  errors,
  onChange,
  disabled = false,
}: ActivityMetricsFieldsProps) {
  const supported = activity.supportedMetrics;
  const showIntervals = supportsMetric(supported, "intervals");
  const showRounds = supportsMetric(supported, "rounds");
  const intervalsRequired = requiresIntervalDetails(
    activity.trackingProfile,
    supported
  );
  const roundsRequired = requiresRoundDetails(
    activity.trackingProfile,
    supported
  );
  const hasServerDerivedPaceOrSpeed =
    supportsMetric(supported, "pace") || supportsMetric(supported, "speed");

  const updateField = <K extends keyof ActivityMeasurementsFormState>(
    field: K,
    value: ActivityMeasurementsFormState[K]
  ) => {
    onChange((prev) => ({ ...prev, [field]: value }));
  };

  const addIntervalRow = () => {
    onChange((prev) => {
      if (prev.intervals.length >= MAX_ACTIVITY_INTERVALS) return prev;
      return {
        ...prev,
        intervals: [
          ...prev.intervals,
          {
            workDurationSeconds: "30",
            restDurationSeconds: "60",
            distanceMeters: "",
            perceivedExertion: "",
          },
        ],
      };
    });
  };

  const removeIntervalRow = (index: number) => {
    onChange((prev) => ({
      ...prev,
      intervals: prev.intervals.filter((_, i) => i !== index),
    }));
  };

  const updateIntervalRow = (
    index: number,
    key: "workDurationSeconds" | "restDurationSeconds" | "distanceMeters" | "perceivedExertion",
    value: string
  ) => {
    onChange((prev) => ({
      ...prev,
      intervals: prev.intervals.map((row, i) =>
        i === index ? { ...row, [key]: value } : row
      ),
    }));
  };

  const addRoundRow = () => {
    onChange((prev) => {
      if (prev.rounds.length >= MAX_ACTIVITY_ROUNDS) return prev;
      return {
        ...prev,
        rounds: [
          ...prev.rounds,
          {
            durationSeconds: "180",
            restDurationSeconds: supportsMetric(supported, "rest_duration")
              ? "60"
              : "",
            perceivedExertion: "",
          },
        ],
      };
    });
  };

  const removeRoundRow = (index: number) => {
    onChange((prev) => ({
      ...prev,
      rounds: prev.rounds.filter((_, i) => i !== index),
    }));
  };

  const updateRoundRow = (
    index: number,
    key: "durationSeconds" | "restDurationSeconds" | "perceivedExertion",
    value: string
  ) => {
    onChange((prev) => ({
      ...prev,
      rounds: prev.rounds.map((row, i) =>
        i === index ? { ...row, [key]: value } : row
      ),
    }));
  };

  return (
    <div className="space-y-5">
      {mode === "live_complete" ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-cyan-100 bg-cyan-50/70 p-3 text-xs text-cyan-900">
          <Info size={16} className="mt-0.5 shrink-0 text-cyan-600" />
          <p>
            Elapsed duration is recorded automatically using the server clock
            for live sessions. Enter any supported manual measurements below.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="manual-started-at"
              className="mb-1.5 block text-xs font-semibold text-[#374151]"
            >
              Start Date & Time *
            </label>
            <input
              id="manual-started-at"
              type="datetime-local"
              value={form.startedAtLocal}
              disabled={disabled}
              onChange={(e) => updateField("startedAtLocal", e.target.value)}
              className={INPUT_CLASS}
            />
            {errors.startedAtLocal && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.startedAtLocal}
              </p>
            )}
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-[#374151]">
              Duration *
            </span>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label
                  htmlFor="manual-duration-minutes"
                  className="mb-1 block text-[11px] text-[#6B7280]"
                >
                  Minutes
                </label>
                <input
                  id="manual-duration-minutes"
                  type="number"
                  min={0}
                  max={1440}
                  step={1}
                  placeholder="30"
                  disabled={disabled}
                  value={form.durationMinutes}
                  onChange={(e) =>
                    updateField("durationMinutes", e.target.value)
                  }
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label
                  htmlFor="manual-duration-seconds"
                  className="mb-1 block text-[11px] text-[#6B7280]"
                >
                  Seconds
                </label>
                <input
                  id="manual-duration-seconds"
                  type="number"
                  min={0}
                  max={59}
                  step={1}
                  placeholder="0"
                  disabled={disabled}
                  value={form.durationSecondsPart}
                  onChange={(e) =>
                    updateField("durationSecondsPart", e.target.value)
                  }
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            {errors.duration && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.duration}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Numeric Measurements gated strictly by ActivityDefinition.supportedMetrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {supportsMetric(supported, "distance") && (
          <div>
            <label
              htmlFor="metric-distance"
              className="mb-1.5 block text-xs font-semibold text-[#374151]"
            >
              Distance (meters)
            </label>
            <input
              id="metric-distance"
              type="number"
              min={0}
              max={500000}
              step="any"
              placeholder="e.g. 5200"
              disabled={disabled}
              value={form.distanceMeters}
              onChange={(e) => updateField("distanceMeters", e.target.value)}
              className={INPUT_CLASS}
            />
            {errors.distanceMeters && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.distanceMeters}
              </p>
            )}
          </div>
        )}

        {supportsMetric(supported, "steps") && (
          <div>
            <label
              htmlFor="metric-steps"
              className="mb-1.5 block text-xs font-semibold text-[#374151]"
            >
              Steps
            </label>
            <input
              id="metric-steps"
              type="number"
              min={0}
              max={500000}
              step={1}
              placeholder="e.g. 7100"
              disabled={disabled}
              value={form.steps}
              onChange={(e) => updateField("steps", e.target.value)}
              className={INPUT_CLASS}
            />
            {errors.steps && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.steps}
              </p>
            )}
          </div>
        )}

        {supportsMetric(supported, "elevation") && (
          <div>
            <label
              htmlFor="metric-elevation"
              className="mb-1.5 block text-xs font-semibold text-[#374151]"
            >
              Elevation Gain (meters)
            </label>
            <input
              id="metric-elevation"
              type="number"
              min={0}
              max={30000}
              step="any"
              placeholder="e.g. 120"
              disabled={disabled}
              value={form.elevationGainMeters}
              onChange={(e) =>
                updateField("elevationGainMeters", e.target.value)
              }
              className={INPUT_CLASS}
            />
            {errors.elevationGainMeters && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.elevationGainMeters}
              </p>
            )}
          </div>
        )}

        {supportsMetric(supported, "cadence") && (
          <div>
            <label
              htmlFor="metric-cadence"
              className="mb-1.5 block text-xs font-semibold text-[#374151]"
            >
              Average Cadence (per min)
            </label>
            <input
              id="metric-cadence"
              type="number"
              min={1}
              max={300}
              step={1}
              placeholder="e.g. 170"
              disabled={disabled}
              value={form.averageCadencePerMinute}
              onChange={(e) =>
                updateField("averageCadencePerMinute", e.target.value)
              }
              className={INPUT_CLASS}
            />
            {errors.averageCadencePerMinute && (
              <p className="mt-1 text-xs text-red-600" role="alert">
                {errors.averageCadencePerMinute}
              </p>
            )}
          </div>
        )}

        {supportsMetric(supported, "heart_rate") && (
          <>
            <div>
              <label
                htmlFor="metric-avg-hr"
                className="mb-1.5 block text-xs font-semibold text-[#374151]"
              >
                Average Heart Rate (bpm)
              </label>
              <input
                id="metric-avg-hr"
                type="number"
                min={30}
                max={250}
                step={1}
                placeholder="e.g. 142"
                disabled={disabled}
                value={form.averageHeartRateBpm}
                onChange={(e) =>
                  updateField("averageHeartRateBpm", e.target.value)
                }
                className={INPUT_CLASS}
              />
              {errors.averageHeartRateBpm && (
                <p className="mt-1 text-xs text-red-600" role="alert">
                  {errors.averageHeartRateBpm}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="metric-max-hr"
                className="mb-1.5 block text-xs font-semibold text-[#374151]"
              >
                Max Heart Rate (bpm)
              </label>
              <input
                id="metric-max-hr"
                type="number"
                min={30}
                max={250}
                step={1}
                placeholder="e.g. 176"
                disabled={disabled}
                value={form.maximumHeartRateBpm}
                onChange={(e) =>
                  updateField("maximumHeartRateBpm", e.target.value)
                }
                className={INPUT_CLASS}
              />
              {errors.maximumHeartRateBpm && (
                <p className="mt-1 text-xs text-red-600" role="alert">
                  {errors.maximumHeartRateBpm}
                </p>
              )}
            </div>
          </>
        )}
      </div>

      {hasServerDerivedPaceOrSpeed && (
        <p className="text-xs text-[#6B7280]">
          Average pace and speed are automatically derived by the server whenever
          duration and distance are recorded.
        </p>
      )}

      {supportsMetric(supported, "perceived_exertion") && (
        <div>
          <label
            htmlFor="metric-rpe"
            className="mb-1.5 block text-xs font-semibold text-[#374151]"
          >
            Perceived Exertion (RPE 1–10)
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Perceived exertion scale 1 to 10">
            {Array.from({ length: 10 }, (_, idx) => {
              const level = String(idx + 1);
              const selected = form.perceivedExertion === level;
              return (
                <button
                  key={level}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() =>
                    updateField("perceivedExertion", selected ? "" : level)
                  }
                  className={`h-9 w-9 rounded-lg border text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
                    selected
                      ? "border-cyan-600 bg-cyan-600 text-white"
                      : "border-[#E5E7EB] bg-[#FFFFFF] text-[#374151] hover:bg-[#F3F4F6]"
                  }`}
                >
                  {level}
                </button>
              );
            })}
          </div>
          {errors.perceivedExertion && (
            <p className="mt-1 text-xs text-red-600" role="alert">
              {errors.perceivedExertion}
            </p>
          )}
        </div>
      )}

      {/* Structured Intervals Editor */}
      {showIntervals && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#111827]">
                Intervals {intervalsRequired ? "*" : "(Optional)"}
              </h4>
              <p className="text-xs text-[#6B7280]">
                Ordered interval records numbered 1 through {Math.max(1, form.intervals.length)}.
              </p>
            </div>
            <button
              type="button"
              disabled={disabled || form.intervals.length >= MAX_ACTIVITY_INTERVALS}
              onClick={addIntervalRow}
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-800 hover:bg-cyan-100 disabled:opacity-50"
            >
              <Plus size={14} /> Add Interval
            </button>
          </div>

          {errors.intervals && (
            <p className="text-xs text-red-600" role="alert">
              {errors.intervals}
            </p>
          )}

          {form.intervals.length === 0 ? (
            <p className="text-xs text-[#6B7280]">
              No intervals added yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {form.intervals.map((row, idx) => (
                <div
                  key={idx}
                  data-testid={`interval-row-${idx + 1}`}
                  className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#111827]">
                      Interval #{idx + 1}
                    </span>
                    <button
                      type="button"
                      disabled={disabled || (intervalsRequired && form.intervals.length <= 1)}
                      onClick={() => removeIntervalRow(idx)}
                      aria-label={`Remove interval ${idx + 1}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-40"
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div>
                      <label
                        htmlFor={`interval-${idx}-work`}
                        className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                      >
                        Work (s) *
                      </label>
                      <input
                        id={`interval-${idx}-work`}
                        type="number"
                        min={1}
                        max={86400}
                        step={1}
                        disabled={disabled}
                        value={row.workDurationSeconds}
                        onChange={(e) =>
                          updateIntervalRow(idx, "workDurationSeconds", e.target.value)
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`interval-${idx}-rest`}
                        className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                      >
                        Rest (s) *
                      </label>
                      <input
                        id={`interval-${idx}-rest`}
                        type="number"
                        min={0}
                        max={86400}
                        step={1}
                        disabled={disabled}
                        value={row.restDurationSeconds}
                        onChange={(e) =>
                          updateIntervalRow(idx, "restDurationSeconds", e.target.value)
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    {supportsMetric(supported, "distance") && (
                      <div>
                        <label
                          htmlFor={`interval-${idx}-distance`}
                          className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                        >
                          Distance (m)
                        </label>
                        <input
                          id={`interval-${idx}-distance`}
                          type="number"
                          min={0}
                          max={500000}
                          step="any"
                          disabled={disabled}
                          value={row.distanceMeters}
                          onChange={(e) =>
                            updateIntervalRow(idx, "distanceMeters", e.target.value)
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                    )}
                    {supportsMetric(supported, "perceived_exertion") && (
                      <div>
                        <label
                          htmlFor={`interval-${idx}-rpe`}
                          className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                        >
                          RPE (1–10)
                        </label>
                        <input
                          id={`interval-${idx}-rpe`}
                          type="number"
                          min={1}
                          max={10}
                          step={1}
                          disabled={disabled}
                          value={row.perceivedExertion}
                          onChange={(e) =>
                            updateIntervalRow(idx, "perceivedExertion", e.target.value)
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                    )}
                  </div>

                  {(errors[`intervals.${idx}.workDurationSeconds`] ||
                    errors[`intervals.${idx}.restDurationSeconds`] ||
                    errors[`intervals.${idx}.distanceMeters`] ||
                    errors[`intervals.${idx}.perceivedExertion`]) && (
                    <p className="text-xs text-red-600" role="alert">
                      {errors[`intervals.${idx}.workDurationSeconds`] ||
                        errors[`intervals.${idx}.restDurationSeconds`] ||
                        errors[`intervals.${idx}.distanceMeters`] ||
                        errors[`intervals.${idx}.perceivedExertion`]}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Structured Rounds Editor */}
      {showRounds && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-[#111827]">
                Rounds {roundsRequired ? "*" : "(Optional)"}
              </h4>
              <p className="text-xs text-[#6B7280]">
                Ordered round records numbered 1 through {Math.max(1, form.rounds.length)}.
              </p>
            </div>
            <button
              type="button"
              disabled={disabled || form.rounds.length >= MAX_ACTIVITY_ROUNDS}
              onClick={addRoundRow}
              className="inline-flex items-center gap-1 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-800 hover:bg-cyan-100 disabled:opacity-50"
            >
              <Plus size={14} /> Add Round
            </button>
          </div>

          {errors.rounds && (
            <p className="text-xs text-red-600" role="alert">
              {errors.rounds}
            </p>
          )}

          {form.rounds.length === 0 ? (
            <p className="text-xs text-[#6B7280]">
              No rounds added yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {form.rounds.map((row, idx) => (
                <div
                  key={idx}
                  data-testid={`round-row-${idx + 1}`}
                  className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#111827]">
                      Round #{idx + 1}
                    </span>
                    <button
                      type="button"
                      disabled={disabled || (roundsRequired && form.rounds.length <= 1)}
                      onClick={() => removeRoundRow(idx)}
                      aria-label={`Remove round ${idx + 1}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-40"
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor={`round-${idx}-duration`}
                        className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                      >
                        Work Duration (s) *
                      </label>
                      <input
                        id={`round-${idx}-duration`}
                        type="number"
                        min={1}
                        max={86400}
                        step={1}
                        disabled={disabled}
                        value={row.durationSeconds}
                        onChange={(e) =>
                          updateRoundRow(idx, "durationSeconds", e.target.value)
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    {supportsMetric(supported, "rest_duration") && (
                      <div>
                        <label
                          htmlFor={`round-${idx}-rest`}
                          className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                        >
                          Rest (s)
                        </label>
                        <input
                          id={`round-${idx}-rest`}
                          type="number"
                          min={0}
                          max={86400}
                          step={1}
                          disabled={disabled}
                          value={row.restDurationSeconds}
                          onChange={(e) =>
                            updateRoundRow(idx, "restDurationSeconds", e.target.value)
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                    )}
                    {supportsMetric(supported, "perceived_exertion") && (
                      <div>
                        <label
                          htmlFor={`round-${idx}-rpe`}
                          className="mb-1 block text-[11px] font-medium text-[#4B5563]"
                        >
                          RPE (1–10)
                        </label>
                        <input
                          id={`round-${idx}-rpe`}
                          type="number"
                          min={1}
                          max={10}
                          step={1}
                          disabled={disabled}
                          value={row.perceivedExertion}
                          onChange={(e) =>
                            updateRoundRow(idx, "perceivedExertion", e.target.value)
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                    )}
                  </div>

                  {(errors[`rounds.${idx}.durationSeconds`] ||
                    errors[`rounds.${idx}.restDurationSeconds`] ||
                    errors[`rounds.${idx}.perceivedExertion`]) && (
                    <p className="text-xs text-red-600" role="alert">
                      {errors[`rounds.${idx}.durationSeconds`] ||
                        errors[`rounds.${idx}.restDurationSeconds`] ||
                        errors[`rounds.${idx}.perceivedExertion`]}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Notes */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor="activity-notes"
            className="text-xs font-semibold text-[#374151]"
          >
            Session Notes (Optional)
          </label>
          <span className="text-[11px] text-[#6B7280]">
            {form.notes.length}/{MAX_ACTIVITY_NOTES_LENGTH}
          </span>
        </div>
        <textarea
          id="activity-notes"
          rows={3}
          maxLength={MAX_ACTIVITY_NOTES_LENGTH}
          disabled={disabled}
          placeholder="How did the session feel?"
          value={form.notes}
          onChange={(e) => updateField("notes", e.target.value)}
          className={INPUT_CLASS}
        />
        {errors.notes && (
          <p className="mt-1 text-xs text-red-600" role="alert">
            {errors.notes}
          </p>
        )}
      </div>
    </div>
  );
}
