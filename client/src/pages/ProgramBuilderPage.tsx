import { useState, useEffect, useId } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Copy, Save, Play, Info, ArrowLeft } from "lucide-react";
import toast from "react-hot-toast";
import { api, getErrorMessage } from "../services/api";
import { getLocalDateString } from "../utils/date";
import Loader from "../components/ui/Loader";

export default function ProgramBuilderPage() {
  const [workouts, setWorkouts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const nameId = useId();
  const goalId = useId();
  const startDateId = useId();
  const timezoneId = useId();

  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState(() => getLocalDateString());
  const [timezone, setTimezone] = useState(
    () => (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC") || "UTC"
  );
  const [weeks, setWeeks] = useState<{ days: { dayIndex: number; workoutId: string | null }[] }[]>([
    {
      days: Array.from({ length: 7 }).map((_, i) => ({ dayIndex: i, workoutId: null })),
    },
  ]);

  useEffect(() => {
    const fetchWorkouts = async () => {
      try {
        const response = await api.get("/api/workouts");
        setWorkouts(response.data?.data?.workouts || []);
      } catch (err: unknown) {
        setError(getErrorMessage(err));
      } finally {
        setLoading(false);
      }
    };
    fetchWorkouts();
  }, []);

  const addWeek = () => {
    if (weeks.length >= 52) return;
    setWeeks([...weeks, { days: Array.from({ length: 7 }).map((_, i) => ({ dayIndex: i, workoutId: null })) }]);
  };

  const removeWeek = (index: number) => {
    if (weeks.length <= 1) return;
    setWeeks(weeks.filter((_, i) => i !== index));
  };

  const duplicateWeek = (index: number) => {
    if (weeks.length >= 52) return;
    const weekToDuplicate = JSON.parse(JSON.stringify(weeks[index]));
    const newWeeks = [...weeks];
    newWeeks.splice(index + 1, 0, weekToDuplicate);
    setWeeks(newWeeks);
  };

  const updateDay = (weekIndex: number, dayIndex: number, workoutId: string | null) => {
    setWeeks((prev) =>
      prev.map((week, wIdx) =>
        wIdx === weekIndex
          ? {
              ...week,
              days: week.days.map((day, dIdx) =>
                dIdx === dayIndex ? { ...day, workoutId } : day
              ),
            }
          : week
      )
    );
  };

  const saveProgram = async (status: "draft" | "active") => {
    if (!name.trim()) {
      setError("Program name is required");
      return;
    }

    setSaving(true);
    setError("");

    try {
      const response = await api.post("/api/programs", {
        name: name.trim(),
        goal: goal.trim(),
        startDate,
        timezone: timezone.trim(),
        weeks,
      });

      const programId = response.data?.data?.program?.id || response.data?.data?.program?._id;
      if (!programId) {
        throw new Error("Server did not return a valid program ID.");
      }

      if (status === "active") {
        await api.patch(`/api/programs/${programId}`, { status: "active" });
      }

      await queryClient.invalidateQueries({ queryKey: ["programs"] });
      toast.success(status === "active" ? "Program created and activated!" : "Program saved as draft!");
      navigate("/programs");
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[calc(100vh-100px)] items-center justify-center">
        <Loader />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-10">
      <div className="flex items-center gap-4 pt-2">
        <button
          type="button"
          onClick={() => navigate("/programs")}
          aria-label="Back to programs"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] text-[#4B5563] shadow-sm transition hover:bg-[#F1F3F5] hover:text-[#111827]"
        >
          <ArrowLeft size={20} />
        </button>
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#111827]">Program Builder</h1>
          <p className="text-sm text-[#6B7280] mt-0.5">Structure a multi-week training schedule</p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700 flex items-center gap-2 text-sm font-medium" role="alert">
          <Info size={18} className="shrink-0 text-red-600" />
          <p>{error}</p>
        </div>
      )}

      <div className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-6 shadow-sm space-y-4">
        <div>
          <label htmlFor={nameId} className="block text-sm font-bold text-[#111827] mb-1.5">
            Program Name *
          </label>
          <input
            id={nameId}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 min-h-[44px]"
            placeholder="e.g. 12-Week Hypertrophy"
          />
        </div>

        <div>
          <label htmlFor={goalId} className="block text-sm font-bold text-[#111827] mb-1.5">
            Goal (Optional)
          </label>
          <input
            id={goalId}
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            className="w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[#111827] placeholder-[#9CA3AF] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 min-h-[44px]"
            placeholder="e.g. Build muscle mass and strength"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor={startDateId} className="block text-sm font-bold text-[#111827] mb-1.5">
              Start Date *
            </label>
            <input
              id={startDateId}
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[#111827] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 min-h-[44px]"
            />
          </div>
          <div>
            <label htmlFor={timezoneId} className="block text-sm font-bold text-[#111827] mb-1.5">
              Timezone *
            </label>
            <input
              id={timezoneId}
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[#111827] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 min-h-[44px]"
            />
          </div>
        </div>
      </div>

      <div className="space-y-6">
        {weeks.map((week, weekIndex) => (
          <div key={weekIndex} className="rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-sm overflow-hidden">
            <div className="flex items-center justify-between bg-[#F7F8FA] p-4 border-b border-[#E5E7EB]">
              <h2 className="text-lg font-bold text-[#111827]">Week {weekIndex + 1}</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => duplicateWeek(weekIndex)}
                  aria-label={`Duplicate week ${weekIndex + 1}`}
                  className="rounded-xl p-2 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#6B7280] hover:bg-[#E5E7EB] hover:text-[#111827] transition"
                  title="Duplicate Week"
                >
                  <Copy size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => removeWeek(weekIndex)}
                  disabled={weeks.length === 1}
                  aria-label={`Remove week ${weekIndex + 1}`}
                  className="rounded-xl p-2 min-h-[44px] min-w-[44px] flex items-center justify-center text-red-500 hover:bg-red-50 transition disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Remove Week"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3">
              {week.days.map((day, dayIndex) => {
                const selectId = `week-${weekIndex}-day-${dayIndex}`;
                return (
                  <div key={dayIndex} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                    <label htmlFor={selectId} className="sm:w-24 shrink-0 text-sm font-semibold text-[#4B5563]">
                      Day {dayIndex + 1}
                    </label>
                    <select
                      id={selectId}
                      value={day.workoutId || ""}
                      onChange={(e) => updateDay(weekIndex, dayIndex, e.target.value || null)}
                      className="flex-1 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2.5 text-sm font-medium text-[#111827] focus:border-cyan-500 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-cyan-500 min-h-[44px]"
                    >
                      <option value="">Rest Day</option>
                      {workouts.map((w) => {
                        const workoutId = w.id || w._id;
                        return (
                          <option key={workoutId} value={workoutId}>
                            {w.name}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {weeks.length < 52 && (
        <button
          type="button"
          onClick={addWeek}
          className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#D1D5DB] bg-[#FFFFFF] p-4 font-semibold text-[#4B5563] transition hover:border-cyan-500 hover:text-cyan-700 min-h-[48px]"
        >
          <Plus size={20} />
          Add Week
        </button>
      )}

      <div className="flex flex-col sm:flex-row items-center gap-4 pt-6 border-t border-[#E5E7EB]">
        <button
          type="button"
          onClick={() => saveProgram("draft")}
          disabled={saving}
          className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-6 py-3 font-semibold text-[#111827] transition hover:bg-[#F1F3F5] disabled:opacity-50 min-h-[44px]"
        >
          <Save size={18} />
          Save as Draft
        </button>
        <button
          type="button"
          onClick={() => saveProgram("active")}
          disabled={saving}
          className="flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-cyan-600 px-8 py-3 font-semibold text-white shadow-sm transition hover:bg-cyan-700 disabled:opacity-50 min-h-[44px]"
        >
          <Play size={18} className="fill-current" />
          Activate Program
        </button>
      </div>
    </div>
  );
}
