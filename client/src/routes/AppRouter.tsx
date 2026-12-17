import { createBrowserRouter } from "react-router-dom";

import MainLayout from "../components/layout/MainLayout";
import AuthLayout from "../components/layout/AuthLayout";
import GuestLayout from "../components/layout/GuestLayout";
import ProtectedLayout from "../components/layout/ProtectedLayout";

import HomePage from "../pages/HomePage";
import LoginPage from "../pages/LoginPage";
import RegisterPage from "../pages/RegisterPage";
import NotFoundPage from "../pages/NotFoundPage";

import {
  DashboardRoute,
  AICoachRoute,
  OnboardingRoute,
  ProfileRoute,
  NutritionRoute,
  ProgressRoute,
  ProgramsRoute,
  ProgramBuilderRoute,
  ProgramAnalyticsRoute,
  WorkoutListRoute,
  WorkoutCreateRoute,
  WorkoutDetailRoute,
  WorkoutEditRoute,
  WorkoutSessionRoute,
  WorkoutHistoryRoute,
  WorkoutSessionDetailRoute,
  ActivitiesRoute,
} from "./lazyRoutes";

export const router = createBrowserRouter([
  // ── Public website ──────────────────────────────────────────────────────────
  {
    path: "/",
    element: <MainLayout />,
    errorElement: <NotFoundPage />,
    children: [
      {
        index: true,
        element: <HomePage />,
      },
      {
        path: "*",
        element: <NotFoundPage />,
      },
    ],
  },

  // ── Guest-only auth pages ───────────────────────────────────────────────────
  {
    element: <GuestLayout />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          {
            path: "/login",
            element: <LoginPage />,
          },
          {
            path: "/register",
            element: <RegisterPage />,
          },
        ],
      },
    ],
  },

  // ── Authenticated app ───────────────────────────────────────────────────────
  {
    element: <ProtectedLayout />,
    children: [
      {
        path: "/dashboard",
        element: <DashboardRoute />,
      },
      {
        path: "/coach",
        element: <AICoachRoute />,
      },
      {
        path: "/ai-coach",
        element: <AICoachRoute />,
      },
      {
        path: "/onboarding",
        element: <OnboardingRoute />,
      },
      {
        path: "/profile",
        element: <ProfileRoute />,
      },
      {
        path: "/nutrition",
        element: <NutritionRoute />,
      },
      {
        path: "/progress",
        element: <ProgressRoute />,
      },
      {
        path: "/programs",
        element: <ProgramsRoute />,
      },
      {
        path: "/programs/builder",
        element: <ProgramBuilderRoute />,
      },
      {
        path: "/programs/:id/analytics",
        element: <ProgramAnalyticsRoute />,
      },
      {
        path: "/workouts",
        element: <WorkoutListRoute />,
      },
      {
        path: "/workouts/new",
        element: <WorkoutCreateRoute />,
      },
      {
        path: "/workouts/:id",
        element: <WorkoutDetailRoute />,
      },
      {
        path: "/workouts/:id/edit",
        element: <WorkoutEditRoute />,
      },
      {
        path: "/workouts/session/:id",
        element: <WorkoutSessionRoute />,
      },
      {
        path: "/workouts/history",
        element: <WorkoutHistoryRoute />,
      },
      {
        path: "/workouts/session/:id/detail",
        element: <WorkoutSessionDetailRoute />,
      },
      {
        path: "/activities",
        element: <ActivitiesRoute />,
      },
    ],
  },
]);
