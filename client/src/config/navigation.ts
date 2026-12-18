import {
  Home,
  Dumbbell,
  Activity,
  Sparkles,
  History,
  Utensils,
  LineChart,
  Calendar,
  User,
  type LucideIcon,
} from "lucide-react";

export type NavGroup = "primary" | "secondary";

export interface AppNavDestination {
  id:
    | "home"
    | "workouts"
    | "activities"
    | "coach"
    | "history"
    | "programs"
    | "nutrition"
    | "progress"
    | "profile";
  label: string;
  shortLabel?: string;
  path: string;
  group: NavGroup;
  icon: LucideIcon;
  description: string;
}

/**
 * Single source of truth for BodyForge AI authenticated navigation across
 * Mobile bottom bar (<640px), Tablet navigation rail (640px-1023px), and
 * Desktop persistent sidebar (>=1024px).
 */
export const APP_NAV_DESTINATIONS: readonly AppNavDestination[] = [
  {
    id: "home",
    label: "Home",
    path: "/dashboard",
    group: "primary",
    icon: Home,
    description: "Daily readiness, activity overview & quick stats",
  },
  {
    id: "workouts",
    label: "Workouts",
    path: "/workouts",
    group: "primary",
    icon: Dumbbell,
    description: "Routines, live workout logger & strength templates",
  },
  {
    id: "activities",
    label: "Activities",
    path: "/activities",
    group: "primary",
    icon: Activity,
    description: "Cardio, mobility & conditioning sessions",
  },
  {
    id: "coach",
    label: "Coach",
    path: "/coach",
    group: "primary",
    icon: Sparkles,
    description: "BodyForge AI training & recovery advisor",
  },
  {
    id: "history",
    label: "History",
    path: "/workouts/history",
    group: "secondary",
    icon: History,
    description: "Past workout sessions & volume breakdowns",
  },
  {
    id: "programs",
    label: "Programs",
    path: "/programs",
    group: "secondary",
    icon: Calendar,
    description: "Structured multi-week plans & adherence analytics",
  },
  {
    id: "nutrition",
    label: "Nutrition",
    path: "/nutrition",
    group: "secondary",
    icon: Utensils,
    description: "Calories, macros, AI food scanner & logs",
  },
  {
    id: "progress",
    label: "Progress",
    path: "/progress",
    group: "secondary",
    icon: LineChart,
    description: "Body measurements, PRs & trend charts",
  },
  {
    id: "profile",
    label: "Profile",
    path: "/profile",
    group: "secondary",
    icon: User,
    description: "Fitness targets, body profile & account settings",
  },
] as const;

export const PRIMARY_NAV_DESTINATIONS = APP_NAV_DESTINATIONS.filter(
  (item) => item.group === "primary"
);

export const SECONDARY_NAV_DESTINATIONS = APP_NAV_DESTINATIONS.filter(
  (item) => item.group === "secondary"
);

function normalizePathname(pathname: string): string {
  if (!pathname) return "/";
  const stripped = pathname.split("?")[0]?.split("#")[0] || "/";
  if (stripped.length > 1 && stripped.endsWith("/")) {
    return stripped.slice(0, -1);
  }
  return stripped;
}

/**
 * Resolves the canonical destination ID for a given route pathname,
 * supporting nested feature routes such as /workouts/new, /workouts/:id/edit,
 * /workouts/session/:id/detail, /programs/builder, /programs/:id/analytics, and /ai-coach.
 */
export function resolveActiveNavId(
  pathname: string
): AppNavDestination["id"] | null {
  const path = normalizePathname(pathname);

  if (path === "/dashboard") return "home";
  if (path === "/activities" || path.startsWith("/activities/")) return "activities";
  if (
    path === "/coach" ||
    path.startsWith("/coach/") ||
    path === "/ai-coach" ||
    path.startsWith("/ai-coach/")
  ) {
    return "coach";
  }
  if (
    path === "/workouts/history" ||
    path.startsWith("/workouts/history/") ||
    /^\/workouts\/session\/[^/]+\/detail(?:\/|$)/.test(path)
  ) {
    return "history";
  }
  if (path === "/workouts" || path.startsWith("/workouts/")) {
    return "workouts";
  }
  if (path === "/programs" || path.startsWith("/programs/")) {
    return "programs";
  }
  if (path === "/nutrition" || path.startsWith("/nutrition/")) {
    return "nutrition";
  }
  if (path === "/progress" || path.startsWith("/progress/")) {
    return "progress";
  }
  if (path === "/profile" || path.startsWith("/profile/")) {
    return "profile";
  }

  return null;
}

export function isMoreNavActive(pathname: string): boolean {
  const activeId = resolveActiveNavId(pathname);
  return SECONDARY_NAV_DESTINATIONS.some((item) => item.id === activeId);
}

/**
 * Active live workout logger route (/workouts/session/:id) uses an immersive
 * distraction-free chrome with its own sticky header and completion bar.
 */
export function isImmersiveWorkoutSessionRoute(pathname: string): boolean {
  const path = normalizePathname(pathname);
  return (
    path.startsWith("/workouts/session/") && !path.endsWith("/detail")
  );
}
