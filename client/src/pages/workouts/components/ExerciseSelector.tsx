import React, { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Loader2, X, Filter, AlertCircle, RefreshCw, Plus } from "lucide-react";
import {
  buildExerciseQueryKey,
  getExercises,
} from "../../../services/exercise.service";
import type { Exercise } from "../../../services/exercise.service";
import {
  BODY_PART_LABELS,
  BODY_PART_OPTIONS,
  TARGET_MUSCLE_LABELS,
  filterCompatibleTargetMuscles,
  getTargetMuscleOptionsForBodyPart,
  toggleTargetMuscleSelection,
} from "../../../types/exerciseTaxonomy";
import type {
  BodyPartGroup,
  TargetMuscleGroup,
} from "../../../types/exerciseTaxonomy";

interface ExerciseSelectorProps {
  onSelect: (exercise: Exercise) => void;
  onCancel: () => void;
}

export function ExerciseSelector({ onSelect, onCancel }: ExerciseSelectorProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [bodyPart, setBodyPart] = useState<BodyPartGroup | "">("");
  const [targetMuscles, setTargetMuscles] = useState<TargetMuscleGroup[]>([]);
  const [equipment, setEquipment] = useState("");
  const [difficulty, setDifficulty] = useState<"beginner" | "intermediate" | "advanced" | "">("");
  const [page, setPage] = useState(1);
  const prevSearchRef = useRef(searchTerm);

  // Debounce search term
  useEffect(() => {
    if (prevSearchRef.current === searchTerm) {
      return;
    }
    const timer = setTimeout(() => {
      prevSearchRef.current = searchTerm;
      setDebouncedSearchTerm(searchTerm);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const queryParams = {
    q: debouncedSearchTerm,
    bodyPart,
    targetMuscles,
    equipment,
    difficulty,
    page,
    limit: 20,
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: buildExerciseQueryKey(queryParams),
    queryFn: () => getExercises(queryParams),
  });

  const targetMuscleOptions = getTargetMuscleOptionsForBodyPart(bodyPart);

  const handleBodyPartChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextBodyPart = e.target.value as BodyPartGroup | "";
    setBodyPart(nextBodyPart);
    setTargetMuscles((prev) => filterCompatibleTargetMuscles(nextBodyPart, prev));
    setPage(1);
  };

  const handleToggleTargetMuscle = (muscle: TargetMuscleGroup) => {
    setTargetMuscles((prev) => toggleTargetMuscleSelection(prev, muscle));
    setPage(1);
  };

  const handleClearTargetMuscles = () => {
    setTargetMuscles([]);
    setPage(1);
  };

  const handleEquipmentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setEquipment(e.target.value);
    setPage(1);
  };

  const handleDifficultyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setDifficulty(
      e.target.value as "beginner" | "intermediate" | "advanced" | ""
    );
    setPage(1);
  };

  return (
    <div className="bg-[#FFFFFF] rounded-2xl border border-[#E5E7EB] shadow-xl flex flex-col h-[86dvh] max-h-[86dvh] sm:h-[78dvh] sm:max-h-[700px] overflow-hidden text-[#111827] pb-[env(safe-area-inset-bottom,0px)]">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 sm:px-5 sm:py-4 border-b border-[#E5E7EB] bg-[#F9FAFB] shrink-0">
        <h3 className="text-base sm:text-lg font-bold text-[#111827]">Select Exercise</h3>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close exercise selector"
          className="rounded-xl p-2 min-h-[44px] min-w-[44px] flex items-center justify-center text-[#6B7280] hover:bg-[#E5E7EB]/60 hover:text-[#111827] transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Search & Filters */}
      <div className="p-4 sm:p-5 border-b border-[#E5E7EB] bg-[#FFFFFF] space-y-3.5 shrink-0">
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search className="h-5 w-5 text-[#6B7280]" />
          </div>
          <input
            type="text"
            className="block w-full min-h-[44px] pl-10 pr-4 py-2.5 border border-[#E5E7EB] rounded-xl bg-[#F7F8FA] text-base sm:text-sm text-[#111827] placeholder-[#9CA3AF] focus:outline-none focus:border-cyan-500 focus:bg-[#FFFFFF] focus:ring-1 focus:ring-cyan-500 transition-shadow"
            placeholder="Search exercises..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            autoFocus
          />
        </div>

        <div className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <div className="hidden sm:flex items-center space-x-1.5 text-sm text-[#6B7280] font-medium mr-1">
            <Filter className="w-4 h-4" />
            <span>Filters</span>
          </div>
          <select
            aria-label="Filter by body part"
            value={bodyPart}
            onChange={handleBodyPartChange}
            className="w-full sm:w-auto bg-[#F7F8FA] border border-[#E5E7EB] text-[#111827] text-sm rounded-xl focus:ring-cyan-500 focus:border-cyan-500 px-3 py-2 min-h-[44px] outline-none cursor-pointer hover:border-[#D1D5DB] transition-colors"
          >
            <option value="">Body Part: All</option>
            {BODY_PART_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by equipment"
            value={equipment}
            onChange={handleEquipmentChange}
            className="w-full sm:w-auto bg-[#F7F8FA] border border-[#E5E7EB] text-[#111827] text-sm rounded-xl focus:ring-cyan-500 focus:border-cyan-500 px-3 py-2 min-h-[44px] outline-none cursor-pointer hover:border-[#D1D5DB] transition-colors"
          >
            <option value="">Equipment: All</option>
            <option value="body only">Bodyweight</option>
            <option value="dumbbell">Dumbbell</option>
            <option value="barbell">Barbell</option>
            <option value="cable">Cable</option>
            <option value="machine">Machine</option>
            <option value="kettlebell">Kettlebell</option>
          </select>

          <select
            aria-label="Filter by difficulty"
            value={difficulty}
            onChange={handleDifficultyChange}
            className="w-full sm:w-auto bg-[#F7F8FA] border border-[#E5E7EB] text-[#111827] text-sm rounded-xl focus:ring-cyan-500 focus:border-cyan-500 px-3 py-2 min-h-[44px] outline-none cursor-pointer hover:border-[#D1D5DB] transition-colors"
          >
            <option value="">Difficulty: All</option>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
        </div>

        {bodyPart && targetMuscleOptions.length > 0 && (
          <div
            role="group"
            aria-label={`Target muscles for ${BODY_PART_LABELS[bodyPart]}`}
            className="flex flex-wrap items-center gap-2 pt-1 max-h-24 overflow-y-auto no-scrollbar"
          >
            <span className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] mr-1">
              Muscles:
            </span>
            <button
              type="button"
              aria-pressed={targetMuscles.length === 0}
              onClick={handleClearTargetMuscles}
              className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium border transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-500 ${
                targetMuscles.length === 0
                  ? "bg-cyan-50 border-cyan-500 text-cyan-700"
                  : "bg-[#F7F8FA] border-[#E5E7EB] text-[#4B5563] hover:border-[#D1D5DB]"
              }`}
            >
              All {BODY_PART_LABELS[bodyPart]}
            </button>
            {targetMuscleOptions.map((option) => {
              const isSelected = targetMuscles.includes(option.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  data-muscle={option.value}
                  aria-pressed={isSelected}
                  onClick={() => handleToggleTargetMuscle(option.value)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs sm:text-sm font-medium border transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-500 ${
                    isSelected
                      ? "bg-cyan-50 border-cyan-500 text-cyan-700"
                      : "bg-[#F7F8FA] border-[#E5E7EB] text-[#4B5563] hover:border-[#D1D5DB]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Results List */}
      <div className="flex-1 overflow-y-auto bg-[#F7F8FA] p-2 sm:p-3">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-full text-[#6B7280] space-y-4">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-600" />
            <p className="text-sm font-medium">Loading exercises...</p>
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center h-full text-[#4B5563] space-y-4 px-4 text-center">
            <AlertCircle className="w-10 h-10 text-red-500" />
            <div className="space-y-1">
              <p className="text-base sm:text-lg font-bold text-[#111827]">Failed to load exercises</p>
              <p className="text-sm text-[#6B7280]">We couldn't reach the server right now.</p>
            </div>
            <button
              type="button"
              onClick={() => refetch()}
              className="min-h-[44px] flex items-center gap-2 px-4 py-2 mt-2 bg-[#FFFFFF] hover:bg-[#F1F3F5] text-[#111827] font-semibold rounded-xl transition-colors border border-[#E5E7EB] shadow-xs"
            >
              <RefreshCw className="w-4 h-4" />
              Retry
            </button>
          </div>
        ) : data?.exercises.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-[#6B7280] space-y-2 p-4 text-center">
            <Search className="w-8 h-8 text-[#9CA3AF] mb-2" />
            <p className="text-base sm:text-lg font-bold text-[#111827]">No exercises found</p>
            <p className="text-sm">Try adjusting your filters or search term.</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {data?.exercises.map((exercise) => {
              const displayMuscles =
                exercise.primaryMuscles.length > 0
                  ? exercise.primaryMuscles
                  : (exercise.targetMuscles ?? []).map((m) => TARGET_MUSCLE_LABELS[m]);

              return (
                <li key={exercise.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(exercise)}
                    className="w-full min-h-[56px] text-left p-3.5 sm:p-4 bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl hover:border-cyan-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 transition-all group flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-[#111827] group-hover:text-cyan-700 transition-colors truncate">
                        {exercise.name}
                      </div>
                      <div className="text-xs sm:text-sm text-[#6B7280] flex items-center flex-wrap gap-x-2 gap-y-1 mt-1">
                        {displayMuscles.length > 0 && (
                          <span className="capitalize">{displayMuscles.join(", ")}</span>
                        )}
                        {displayMuscles.length > 0 && exercise.equipment && <span>·</span>}
                        {exercise.equipment && <span className="capitalize">{exercise.equipment}</span>}
                        {(exercise.equipment || displayMuscles.length > 0) && <span>·</span>}
                        <span className="capitalize">{exercise.difficulty}</span>
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-50 border border-cyan-100 text-cyan-700 font-semibold text-xs sm:text-sm">
                      <Plus className="w-4 h-4" />
                      <span className="hidden min-[380px]:inline">Select</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {data && data.totalPages > 1 && (
        <div className="px-4 py-3 border-t border-[#E5E7EB] bg-[#FFFFFF] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
            className="min-h-[44px] px-4 py-2 text-sm font-semibold border border-[#E5E7EB] bg-[#F7F8FA] rounded-xl disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#F1F3F5] transition-colors text-[#111827]"
          >
            Previous
          </button>
          <span className="text-xs sm:text-sm font-medium text-[#6B7280]">
            Page {page} of {data.totalPages}
          </span>
          <button
            type="button"
            disabled={page === data.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="min-h-[44px] px-4 py-2 text-sm font-semibold border border-[#E5E7EB] bg-[#F7F8FA] rounded-xl disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#F1F3F5] transition-colors text-[#111827]"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
