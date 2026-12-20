import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, TrendingDown, TrendingUp, Minus, Calendar, Edit2, Trash2 } from "lucide-react";
import toast from "react-hot-toast";

import { getProgressHistory, getProgressSummary, createProgressEntry, deleteProgressEntry, updateProgressEntry } from "../services/progress.service";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import { getErrorMessage } from "../services/api";
import { getLocalDateString, formatShortDateLabel, formatFriendlyDateLabel } from "../utils/date";
import type { ProgressEntry, CreateProgressEntryRequest, UpdateProgressEntryRequest } from "../types";
import PersonalRecordsSection from "../components/common/PersonalRecordsSection";
import { ProgressAnalysisSection } from "../components/dashboard/ProgressAnalysisSection";
import { Trophy, Sparkles, Scale } from "lucide-react";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const formatDate = (dateStr: string, format: "short" | "long" = "long") => {
  if (!dateStr) return "-";
  if (format === "short") {
    return formatShortDateLabel(dateStr);
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return formatFriendlyDateLabel(dateStr);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

export default function ProgressPage() {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => getLocalDateString());
  const [weight, setWeight] = useState("");
  const [bodyFat, setBodyFat] = useState("");
  const [waist, setWaist] = useState("");
  const [chest, setChest] = useState("");
  const [arm, setArm] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"metrics" | "prs" | "ai">("metrics");
  const weightInputRef = useRef<HTMLInputElement>(null);
  const formContainerRef = useRef<HTMLDivElement>(null);

  const handleStartFirstMeasurement = () => {
    if (activeTab !== "metrics") {
      setActiveTab("metrics");
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    formContainerRef.current?.scrollIntoView?.({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "start",
    });
    weightInputRef.current?.focus?.();
  };

  const { data: summary, isLoading: isLoadingSummary, isError: isErrorSummary, error: summaryError, refetch: refetchSummary } = useQuery({
    queryKey: ["progress", "summary"],
    queryFn: getProgressSummary,
  });

  const { data: history, isLoading: isLoadingHistory, isError: isErrorHistory, error: historyError, refetch: refetchHistory } = useQuery({
    queryKey: ["progress", "history"],
    queryFn: getProgressHistory,
  });

  const createMutation = useMutation({
    mutationFn: createProgressEntry,
    onSuccess: () => {
      toast.success("Progress entry added");
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      resetForm();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateProgressEntryRequest }) => updateProgressEntry(id, data),
    onSuccess: () => {
      toast.success("Progress entry updated");
      queryClient.invalidateQueries({ queryKey: ["progress"] });
      resetForm();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteProgressEntry,
    onSuccess: () => {
      toast.success("Progress entry deleted");
      queryClient.invalidateQueries({ queryKey: ["progress"] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const resetForm = () => {
    setDate(getLocalDateString());
    setWeight("");
    setBodyFat("");
    setWaist("");
    setChest("");
    setArm("");
    setEditingId(null);
  };

  const handleEdit = (entry: ProgressEntry) => {
    setEditingId(entry._id);
    setDate(entry.date);
    setWeight(entry.weight.toString());
    setBodyFat(entry.bodyFatPercentage?.toString() || "");
    setWaist(entry.waist?.toString() || "");
    setChest(entry.chest?.toString() || "");
    setArm(entry.arm?.toString() || "");
    // scroll to top
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDelete = (id: string) => {
    if (window.confirm("Are you sure you want to delete this entry?")) {
      deleteMutation.mutate(id);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const parsedWeight = Number(weight);
    if (!Number.isFinite(parsedWeight) || parsedWeight < 20 || parsedWeight > 500) {
      toast.error("Weight must be between 20 and 500 kg");
      return;
    }

    const data: CreateProgressEntryRequest = {
      date,
      weight: parsedWeight,
    };

    if (bodyFat) {
      const val = Number(bodyFat);
      if (!Number.isFinite(val)) {
        toast.error("Please enter a valid body fat percentage");
        return;
      }
      data.bodyFatPercentage = val;
    }
    if (waist) {
      const val = Number(waist);
      if (!Number.isFinite(val)) {
        toast.error("Please enter a valid waist measurement");
        return;
      }
      data.waist = val;
    }
    if (chest) {
      const val = Number(chest);
      if (!Number.isFinite(val)) {
        toast.error("Please enter a valid chest measurement");
        return;
      }
      data.chest = val;
    }
    if (arm) {
      const val = Number(arm);
      if (!Number.isFinite(val)) {
        toast.error("Please enter a valid arm measurement");
        return;
      }
      data.arm = val;
    }

    if (editingId) {
      updateMutation.mutate({ id: editingId, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const validChartEntries = (history || [])
    .filter((e): e is ProgressEntry => Boolean(e && typeof e.weight === "number" && Number.isFinite(e.weight) && Boolean(e.date)))
    .slice()
    .reverse();

  // Chart Data preparation (ascending order for the chart)
  const chartData = {
    labels: validChartEntries.map(e => formatDate(e.date, "short")),
    datasets: [
      {
        label: 'Weight (kg)',
        data: validChartEntries.map(e => e.weight),
        borderColor: '#0891b2',
        backgroundColor: 'rgba(8, 145, 178, 0.1)',
        borderWidth: 2,
        fill: true,
        tension: 0.4,
        pointRadius: 4,
        pointBackgroundColor: '#FFFFFF',
        pointBorderColor: '#0891b2',
        pointBorderWidth: 2,
      }
    ]
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        backgroundColor: '#111827',
        titleColor: '#FFFFFF',
        bodyColor: '#F7F8FA',
        padding: 10,
        cornerRadius: 8,
        displayColors: false,
      },
    },
    scales: {
      y: {
        grid: {
          color: '#E5E7EB',
          borderDash: [4, 4],
        },
        ticks: {
          color: '#6B7280',
          font: { family: 'inherit' },
        },
        border: { display: false }
      },
      x: {
        grid: {
          display: false,
        },
        ticks: {
          color: '#6B7280',
          font: { family: 'inherit' },
        }
      }
    },
    interaction: {
      intersect: false,
      mode: 'index' as const,
    },
  };

  if (isLoadingSummary || isLoadingHistory) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-t-2 border-cyan-600"></div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 sm:space-y-8 pb-12">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#111827]">Progress Tracking</h1>
        <p className="mt-1 text-sm sm:text-base font-medium text-[#6B7280]">
          Track your weight, body measurements, and visualize your progress over time.
        </p>
      </div>

      {(isErrorSummary || isErrorHistory) && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert">
          <p className="text-sm font-semibold text-red-700">
            {getErrorMessage(summaryError || historyError)}
          </p>
          <button
            type="button"
            onClick={() => {
              void refetchSummary();
              void refetchHistory();
            }}
            className="rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-100 transition min-h-[40px] w-fit"
          >
            Try Again
          </button>
        </div>
      )}

      {/* SUMMARY STATS OR EMPTY STATE */}
      {!isLoadingHistory && !isErrorHistory && (!history || history.length === 0) ? (
        <div
          data-testid="progress-empty-onboarding"
          className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-6 sm:p-8 shadow-sm text-center space-y-3"
        >
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-cyan-50 text-cyan-600">
            <Scale size={24} aria-hidden="true" />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-[#111827]">
            Start tracking your progress
          </h2>
          <p className="text-sm text-[#6B7280] max-w-md mx-auto">
            Record your first body weight or measurement to start seeing trends over time.
          </p>
          <div className="pt-1">
            <Button
              type="button"
              onClick={handleStartFirstMeasurement}
              className="bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-bold min-h-[44px] px-5 shadow-sm"
            >
              + Add First Measurement
            </Button>
          </div>
        </div>
      ) : (
        <div className="@container">
          <div className="grid gap-4 grid-cols-1 @[22rem]:grid-cols-2 lg:grid-cols-4">
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0">
              <div className="flex items-center gap-3 text-[#6B7280]">
                <Activity className="h-5 w-5 text-cyan-600 shrink-0" />
                <h3 className="text-xs font-bold uppercase tracking-wider break-words">Current Weight</h3>
              </div>
              <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#111827] break-words">
                {summary?.currentWeight ? `${summary.currentWeight} kg` : "-"}
              </p>
            </div>

            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0">
              <div className="flex items-center gap-3 text-[#6B7280]">
                <Calendar className="h-5 w-5 text-indigo-500 shrink-0" />
                <h3 className="text-xs font-bold uppercase tracking-wider break-words">Starting Weight</h3>
              </div>
              <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#111827] break-words">
                {summary?.startingWeight ? `${summary.startingWeight} kg` : "-"}
              </p>
            </div>

            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0">
              <div className="flex items-center gap-3 text-[#6B7280]">
                <TrendingUp className="h-5 w-5 text-emerald-500 shrink-0" />
                <h3 className="text-xs font-bold uppercase tracking-wider break-words">Total Change</h3>
              </div>
              <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#111827] break-words">
                {summary?.weightChange != null ? `${summary.weightChange > 0 ? '+' : ''}${summary.weightChange} kg` : "-"}
              </p>
              {summary?.weightChangePercentage != null && (
                <p className="mt-1 text-xs font-medium text-[#6B7280]">{summary.weightChangePercentage > 0 ? '+' : ''}{summary.weightChangePercentage}%</p>
              )}
            </div>

            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0">
              <div className="flex items-center gap-3 text-[#6B7280]">
                {summary?.trend === "losing" ? (
                  <TrendingDown className="h-5 w-5 text-emerald-500 shrink-0" />
                ) : summary?.trend === "gaining" ? (
                  <TrendingUp className="h-5 w-5 text-rose-500 shrink-0" />
                ) : (
                  <Minus className="h-5 w-5 text-[#6B7280] shrink-0" />
                )}
                <h3 className="text-xs font-bold uppercase tracking-wider break-words">Trend</h3>
              </div>
              <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#111827] capitalize break-words">
                {summary?.trend === "no_history" ? "No History" : summary?.trend}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Progress sections"
        className="flex flex-wrap gap-1.5 border-b border-[#E5E7EB] sm:gap-2 min-w-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "metrics"}
          onClick={() => setActiveTab("metrics")}
          className={`flex-1 min-w-[min(10rem,100%)] sm:flex-initial sm:min-w-0 flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 pb-2.5 pt-2 px-2.5 sm:px-3 min-h-[44px] text-xs sm:text-sm font-bold border-b-2 transition whitespace-normal text-center sm:text-left leading-snug rounded-t-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
            activeTab === "metrics"
              ? "border-cyan-600 text-cyan-600 bg-cyan-50/40 sm:bg-transparent"
              : "border-transparent text-[#6B7280] hover:text-[#111827]"
          }`}
        >
          <Scale size={16} className="shrink-0" aria-hidden="true" />
          <span>Body Metrics &amp; Measurements</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "prs"}
          onClick={() => setActiveTab("prs")}
          className={`flex-1 min-w-[min(10rem,100%)] sm:flex-initial sm:min-w-0 flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 pb-2.5 pt-2 px-2.5 sm:px-3 min-h-[44px] text-xs sm:text-sm font-bold border-b-2 transition whitespace-normal text-center sm:text-left leading-snug rounded-t-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
            activeTab === "prs"
              ? "border-cyan-600 text-cyan-600 bg-cyan-50/40 sm:bg-transparent"
              : "border-transparent text-[#6B7280] hover:text-[#111827]"
          }`}
        >
          <Trophy size={16} className="shrink-0" aria-hidden="true" />
          <span>Personal Records (PRs)</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "ai"}
          onClick={() => setActiveTab("ai")}
          className={`w-full sm:w-auto sm:flex-initial flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 pb-2.5 pt-2 px-2.5 sm:px-3 min-h-[44px] text-xs sm:text-sm font-bold border-b-2 transition whitespace-normal text-center sm:text-left leading-snug rounded-t-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 ${
            activeTab === "ai"
              ? "border-cyan-600 text-cyan-600 bg-cyan-50/40 sm:bg-transparent"
              : "border-transparent text-[#6B7280] hover:text-[#111827]"
          }`}
        >
          <Sparkles size={16} className="shrink-0" aria-hidden="true" />
          <span>AI Progress Analysis</span>
        </button>
      </div>

      {activeTab === "prs" && <PersonalRecordsSection />}

      {activeTab === "ai" && <ProgressAnalysisSection />}

      {activeTab === "metrics" && (

      <div className="grid gap-8 lg:grid-cols-3 items-start">
        {/* ADD ENTRY FORM */}
        <div
          ref={formContainerRef}
          className="@container bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0"
        >
          <h2 className="mb-6 text-xl font-bold text-[#111827]">
            {editingId ? "Edit Entry" : "Record Progress"}
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              type="date"
              label="Date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <Input
              ref={weightInputRef}
              id="progress-weight-input"
              type="number"
              step="0.1"
              label="Weight (kg)"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              required
              min={20}
              max={500}
            />
            <Input
              type="number"
              step="0.1"
              label="Body Fat % (Optional)"
              value={bodyFat}
              onChange={(e) => setBodyFat(e.target.value)}
              min={1}
              max={70}
            />
            <div className="grid grid-cols-1 @[19rem]:grid-cols-2 gap-4">
              <Input
                type="number"
                step="0.1"
                label="Waist (cm)"
                value={waist}
                onChange={(e) => setWaist(e.target.value)}
                min={10}
                max={300}
              />
              <Input
                type="number"
                step="0.1"
                label="Chest (cm)"
                value={chest}
                onChange={(e) => setChest(e.target.value)}
                min={10}
                max={300}
              />
            </div>
            <Input
              type="number"
              step="0.1"
              label="Arms (cm)"
              value={arm}
              onChange={(e) => setArm(e.target.value)}
              min={5}
              max={100}
            />
            <div className="pt-2">
              <Button 
                type="submit" 
                className="w-full bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-bold min-h-[44px] transition shadow-sm"
                loading={createMutation.isPending || updateMutation.isPending}
              >
                {editingId ? "Update Entry" : "Add Entry"}
              </Button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="mt-3 w-full text-sm font-semibold text-[#6B7280] hover:text-[#111827] hover:bg-[#F1F3F5] rounded-xl p-2 min-h-[44px] transition"
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </div>

        {/* CHART & HISTORY */}
        <div className="space-y-8 lg:col-span-2 min-w-0">
          {/* CHART */}
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0">
            <h2 className="mb-6 text-xl font-bold text-[#111827]">Weight Trend</h2>
            <div className="h-56 sm:h-64 w-full min-w-0">
              {validChartEntries.length > 0 ? (
                <Line data={chartData} options={chartOptions} />
              ) : (
                <div className="flex h-full items-center justify-center text-[#6B7280] font-medium text-sm">
                  No progress history to display
                </div>
              )}
            </div>
          </div>

          {/* HISTORY LIST (Mobile cards + Tablet/Desktop table) */}
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 shadow-sm min-w-0">
            <h2 className="mb-6 text-xl font-bold text-[#111827]">History</h2>
            {history && history.length > 0 ? (
              <>
                <div className="space-y-3 sm:hidden">
                  {history.map((entry) => (
                    <div
                      key={entry._id}
                      className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 flex flex-wrap items-center justify-between gap-3 min-w-0"
                    >
                      <div className="min-w-0 flex-1 basis-[9rem]">
                        <p className="text-xs font-medium text-[#6B7280] break-words">
                          {formatDate(entry.date, "long")}
                        </p>
                        <p className="text-base font-bold text-[#111827] mt-0.5 break-words">
                          {entry.weight} kg
                          {entry.bodyFatPercentage ? (
                            <span className="ml-2 text-xs font-medium text-[#6B7280]">
                              · {entry.bodyFatPercentage}% BF
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEdit(entry)}
                          className="rounded-lg border border-[#E5E7EB] bg-white p-2 text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#111827] transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                          aria-label="Edit entry"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(entry._id)}
                          className="rounded-lg border border-[#E5E7EB] bg-white p-2 text-[#6B7280] hover:bg-red-50 hover:text-red-500 transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                          aria-label="Delete entry"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#E5E7EB] text-[#6B7280]">
                      <tr>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider">Date</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider">Weight</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider">Body Fat</th>
                        <th className="pb-3 text-xs font-bold uppercase tracking-wider text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB] text-[#111827]">
                      {history.map((entry) => (
                        <tr key={entry._id} className="group">
                          <td className="py-4 font-medium">{formatDate(entry.date, "long")}</td>
                          <td className="py-4 font-bold text-[#111827]">{entry.weight} kg</td>
                          <td className="py-4 font-medium text-[#6B7280]">{entry.bodyFatPercentage ? `${entry.bodyFatPercentage}%` : "-"}</td>
                          <td className="py-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleEdit(entry)}
                                className="rounded-lg p-2 text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#111827] transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                                aria-label="Edit entry"
                              >
                                <Edit2 size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(entry._id)}
                                className="rounded-lg p-2 text-[#6B7280] hover:bg-red-50 hover:text-red-500 transition min-h-[44px] min-w-[44px] flex items-center justify-center"
                                aria-label="Delete entry"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="py-8 text-center text-[#6B7280] font-medium text-sm">
                No entries found. Start tracking today!
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
