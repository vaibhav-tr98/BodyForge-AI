import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  type TooltipItem,
} from "chart.js";
import { Line } from "react-chartjs-2";
import type { ExerciseProgress } from "../../types";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend);

interface ExerciseProgressChartProps {
  progress: ExerciseProgress;
}

export default function ExerciseProgressChart({ progress }: ExerciseProgressChartProps) {
  const validSessions = (progress?.sessions || []).filter(
    (s) => s && typeof s.weight === "number" && Number.isFinite(s.weight)
  );

  if (validSessions.length === 0) {
    return (
      <div className="flex h-full w-full items-center justify-center text-sm text-[#6B7280]">
        No valid session progression data available.
      </div>
    );
  }

  // Use the last 10 sessions from the API (already ordered chronologically)
  const labels = validSessions.map((_, index) => `S${index + 1}`);

  const weights = validSessions.map((s) => s.weight);

  const data = {
    labels,
    datasets: [
      {
        label: "Weight Progression (kg)",
        data: weights,
        borderColor: "rgb(6, 182, 212)", // cyan-500
        backgroundColor: "rgba(6, 182, 212, 0.5)",
        tension: 0.3,
      },
    ],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: "top" as const,
        labels: {
          color: "#4B5563",
        },
      },
      title: {
        display: false,
      },
      tooltip: {
        backgroundColor: "#111827",
        titleColor: "#FFFFFF",
        bodyColor: "#F7F8FA",
        callbacks: {
          label: (context: TooltipItem<"line">) => {
            const index = context.dataIndex;
            const session = validSessions[index];
            if (!session) return [];
            return [
              `Weight: ${session.weight} kg`,
              `Total Reps: ${session.totalReps ?? 0}`,
              `Volume: ${session.volume ?? 0} kg`,
            ];
          },
        },
      },
    },
    scales: {
      y: {
        ticks: {
          color: "#6B7280",
        },
        grid: {
          color: "#E5E7EB",
        },
      },
      x: {
        ticks: {
          color: "#6B7280",
        },
        grid: {
          color: "#F1F3F5",
        },
      },
    },
  };

  return (
    <div className="h-full w-full min-w-0">
      <Line data={data} options={options} />
    </div>
  );
}
