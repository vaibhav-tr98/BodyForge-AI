import { Suspense, lazy, type ReactNode } from "react";
import FullScreenLoader from "../components/ui/FullScreenLoader";

const DashboardPageLazy = lazy(() => import("../pages/DashboardPage"));
const OnboardingPageLazy = lazy(() => import("../pages/OnboardingPage"));
const ProfilePageLazy = lazy(() => import("../pages/ProfilePage"));
const NutritionPageLazy = lazy(() => import("../pages/NutritionPage"));
const ProgressPageLazy = lazy(() => import("../pages/ProgressPage"));
const ProgramsPageLazy = lazy(() => import("../pages/ProgramsPage"));
const ProgramBuilderPageLazy = lazy(() => import("../pages/ProgramBuilderPage"));
const ProgramAnalyticsPageLazy = lazy(() => import("../pages/ProgramAnalyticsPage"));
const WorkoutListPageLazy = lazy(() => import("../pages/workouts/WorkoutListPage"));
const WorkoutCreatePageLazy = lazy(() => import("../pages/workouts/WorkoutCreatePage"));
const WorkoutDetailPageLazy = lazy(() => import("../pages/workouts/WorkoutDetailPage"));
const WorkoutEditPageLazy = lazy(() => import("../pages/workouts/WorkoutEditPage"));
const WorkoutSessionPageLazy = lazy(() => import("../pages/workouts/WorkoutSessionPage"));
const WorkoutHistoryPageLazy = lazy(() => import("../pages/workouts/WorkoutHistoryPage"));
const WorkoutSessionDetailPageLazy = lazy(() => import("../pages/workouts/WorkoutSessionDetailPage"));
const ActivitiesPageLazy = lazy(() => import("../pages/ActivitiesPage"));
const AICoachPageLazy = lazy(() => import("../pages/AICoachPage"));

export function LazyRouteBoundary({
  children,
  variant = "inline",
}: {
  children: ReactNode;
  variant?: "fullscreen" | "inline";
}) {
  return (
    <Suspense fallback={<FullScreenLoader variant={variant} />}>
      {children}
    </Suspense>
  );
}

export function DashboardRoute() {
  return <LazyRouteBoundary><DashboardPageLazy /></LazyRouteBoundary>;
}
export function AICoachRoute() {
  return <LazyRouteBoundary><AICoachPageLazy /></LazyRouteBoundary>;
}
export function OnboardingRoute() {
  return <LazyRouteBoundary><OnboardingPageLazy /></LazyRouteBoundary>;
}
export function ProfileRoute() {
  return <LazyRouteBoundary><ProfilePageLazy /></LazyRouteBoundary>;
}
export function NutritionRoute() {
  return <LazyRouteBoundary><NutritionPageLazy /></LazyRouteBoundary>;
}
export function ProgressRoute() {
  return <LazyRouteBoundary><ProgressPageLazy /></LazyRouteBoundary>;
}
export function ProgramsRoute() {
  return <LazyRouteBoundary><ProgramsPageLazy /></LazyRouteBoundary>;
}
export function ProgramBuilderRoute() {
  return <LazyRouteBoundary><ProgramBuilderPageLazy /></LazyRouteBoundary>;
}
export function ProgramAnalyticsRoute() {
  return <LazyRouteBoundary><ProgramAnalyticsPageLazy /></LazyRouteBoundary>;
}
export function WorkoutListRoute() {
  return <LazyRouteBoundary><WorkoutListPageLazy /></LazyRouteBoundary>;
}
export function WorkoutCreateRoute() {
  return <LazyRouteBoundary><WorkoutCreatePageLazy /></LazyRouteBoundary>;
}
export function WorkoutDetailRoute() {
  return <LazyRouteBoundary><WorkoutDetailPageLazy /></LazyRouteBoundary>;
}
export function WorkoutEditRoute() {
  return <LazyRouteBoundary><WorkoutEditPageLazy /></LazyRouteBoundary>;
}
export function WorkoutSessionRoute() {
  return <LazyRouteBoundary variant="fullscreen"><WorkoutSessionPageLazy /></LazyRouteBoundary>;
}
export function WorkoutHistoryRoute() {
  return <LazyRouteBoundary><WorkoutHistoryPageLazy /></LazyRouteBoundary>;
}
export function WorkoutSessionDetailRoute() {
  return <LazyRouteBoundary><WorkoutSessionDetailPageLazy /></LazyRouteBoundary>;
}
export function ActivitiesRoute() {
  return <LazyRouteBoundary><ActivitiesPageLazy /></LazyRouteBoundary>;
}
