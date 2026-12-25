import { useEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, Link } from "react-router-dom";
import {
  ChevronRight,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  User,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  APP_NAV_DESTINATIONS,
  PRIMARY_NAV_DESTINATIONS,
  SECONDARY_NAV_DESTINATIONS,
  isImmersiveWorkoutSessionRoute,
  isMoreNavActive,
  resolveActiveNavId,
} from "../../config/navigation";
import { useVisualViewportKeyboard } from "../../hooks/useVisualViewportKeyboard";
import { useBackOverlay } from "../../hooks/useBackOverlay";
import FullScreenLoader from "../ui/FullScreenLoader";
import SyncIndicator from "../ui/SyncIndicator";

/**
 * Route guard and adaptive multi-device application shell:
 * - Mobile (<640px): Top bar + 5-item bottom bar (with accessible "More" sheet)
 * - Tablet (640px-1023px): Space-efficient collapsible left navigation rail
 * - Desktop (>=1024px): Persistent left sidebar + max-width bounded content area
 */
export default function ProtectedLayout() {
  const { isAuthenticated, isLoading, user, logout } = useAuth();
  const location = useLocation();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [prevPathname, setPrevPathname] = useState(location.pathname);
  const [isTabletRailExpanded, setIsTabletRailExpanded] = useState(false);
  const closeMoreButtonRef = useRef<HTMLButtonElement | null>(null);
  const { isKeyboardOpen } = useVisualViewportKeyboard(isAuthenticated);

  useBackOverlay(isMoreOpen, () => setIsMoreOpen(false), { id: "mobile-more-sheet" });

  if (prevPathname !== location.pathname) {
    setPrevPathname(location.pathname);
    if (isMoreOpen) {
      setIsMoreOpen(false);
    }
  }

  const isWorkoutSession = isImmersiveWorkoutSessionRoute(location.pathname);
  const isAICoach =
    location.pathname === "/coach" ||
    location.pathname.startsWith("/coach/") ||
    location.pathname === "/ai-coach" ||
    location.pathname.startsWith("/ai-coach/");
  const activeNavId = resolveActiveNavId(location.pathname);
  const moreRouteActive = isMoreNavActive(location.pathname);

  useEffect(() => {
    if (!isMoreOpen || typeof window === "undefined") return;
    closeMoreButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMoreOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMoreOpen]);

  if (isLoading) {
    return <FullScreenLoader />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (isWorkoutSession) {
    return (
      <div className="min-h-dvh-safe bg-[#F7F8FA] text-[#111827] flex flex-col">
        <main className="flex-1 min-w-0 w-full">
          <Outlet />
        </main>
      </div>
    );
  }

  const mainPaddingBottomClass = isKeyboardOpen
    ? "pb-4"
    : isAICoach
    ? "pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:pb-5"
    : "pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:pb-8";

  const mainPaddingTopAndSides = isAICoach
    ? "px-3 py-3 sm:px-5 sm:py-5 lg:px-8 lg:py-6"
    : "px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8";

  return (
    <div className="min-h-dvh-safe bg-[#F7F8FA] text-[#111827] flex flex-col sm:flex-row">
      {/* TABLET NAVIGATION RAIL (640px - 1023px) */}
      <aside
        aria-label="Tablet navigation"
        className={`hidden sm:flex lg:hidden shrink-0 flex-col border-r border-[#E5E7EB] bg-[#FFFFFF] sticky top-0 h-dvh transition-[width] duration-200 ${
          isTabletRailExpanded ? "w-56" : "w-20"
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-[#E5E7EB] pt-[calc(env(safe-area-inset-top,0px)+0.75rem)]">
          {isTabletRailExpanded ? (
            <Link
              to="/dashboard"
              className="text-base font-extrabold tracking-tight text-cyan-700 break-words min-w-0 leading-tight pl-1"
            >
              BodyForge AI
            </Link>
          ) : (
            <Link
              to="/dashboard"
              aria-label="BodyForge AI Home"
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-600 text-xs font-extrabold text-white"
            >
              BF
            </Link>
          )}
          <button
            type="button"
            onClick={() => setIsTabletRailExpanded((prev) => !prev)}
            aria-label={isTabletRailExpanded ? "Collapse navigation rail" : "Expand navigation rail"}
            aria-expanded={isTabletRailExpanded}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#4B5563] hover:bg-[#F1F3F5] hover:text-[#111827] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600"
          >
            {isTabletRailExpanded ? (
              <PanelLeftClose className="h-5 w-5" />
            ) : (
              <PanelLeftOpen className="h-5 w-5" />
            )}
          </button>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 overflow-y-auto px-2 py-3 space-y-1 no-scrollbar"
        >
          {APP_NAV_DESTINATIONS.map((item) => {
            const Icon = item.icon;
            const active = activeNavId === item.id;
            return (
              <Link
                key={item.id}
                to={item.path}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={`min-h-[48px] flex rounded-xl transition ${
                  isTabletRailExpanded
                    ? "flex-row items-center gap-3 px-3 py-2.5 text-sm font-semibold"
                    : "flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold leading-tight text-center"
                } ${
                  active
                    ? "bg-cyan-50 text-cyan-700 border border-cyan-100"
                    : "text-[#4B5563] hover:bg-[#F1F3F5] hover:text-[#111827] border border-transparent"
                }`}
              >
                <Icon
                  className={`h-5 w-5 shrink-0 ${active ? "text-cyan-700" : ""}`}
                  strokeWidth={active ? 2.4 : 2}
                  aria-hidden="true"
                />
                <span className={isTabletRailExpanded ? "truncate" : "truncate max-w-full"}>
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[#E5E7EB] p-2 space-y-1 pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]">
          {isTabletRailExpanded && (
            <div className="px-2 py-1">
              <SyncIndicator />
            </div>
          )}
          <button
            type="button"
            onClick={logout}
            aria-label="Log out"
            className={`w-full min-h-[44px] flex rounded-xl text-[#4B5563] hover:bg-red-50 hover:text-red-600 transition ${
              isTabletRailExpanded
                ? "flex-row items-center gap-3 px-3 py-2 text-sm font-semibold"
                : "flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-semibold"
            }`}
          >
            <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      {/* DESKTOP PERSISTENT SIDEBAR (>=1024px) */}
      <aside
        aria-label="Desktop navigation"
        className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-[#E5E7EB] bg-[#FFFFFF] sticky top-0 h-dvh"
      >
        <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-[#E5E7EB]">
          <Link
            to="/dashboard"
            className="text-xl font-extrabold tracking-tight text-cyan-700 truncate"
          >
            BodyForge AI
          </Link>
          <SyncIndicator />
        </div>

        <nav
          aria-label="Sidebar navigation"
          className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
        >
          <div>
            <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Core
            </p>
            <div className="space-y-1">
              {PRIMARY_NAV_DESTINATIONS.map((item) => {
                const Icon = item.icon;
                const active = activeNavId === item.id;
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    aria-current={active ? "page" : undefined}
                    className={`min-h-[44px] flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                      active
                        ? "bg-cyan-50 text-cyan-700 border border-cyan-100"
                        : "text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827] border border-transparent"
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${active ? "text-cyan-700" : "text-[#6B7280]"}`}
                      strokeWidth={active ? 2.4 : 2}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words leading-snug">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Track &amp; Manage
            </p>
            <div className="space-y-1">
              {SECONDARY_NAV_DESTINATIONS.map((item) => {
                const Icon = item.icon;
                const active = activeNavId === item.id;
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    aria-current={active ? "page" : undefined}
                    className={`min-h-[44px] flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                      active
                        ? "bg-cyan-50 text-cyan-700 border border-cyan-100"
                        : "text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827] border border-transparent"
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${active ? "text-cyan-700" : "text-[#6B7280]"}`}
                      strokeWidth={active ? 2.4 : 2}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words leading-snug">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </nav>

        <div className="border-t border-[#E5E7EB] p-3 space-y-2 bg-[#F9FAFB]">
          {user && (
            <Link
              to="/profile"
              className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-[#FFFFFF] border border-transparent hover:border-[#E5E7EB] transition min-w-0"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cyan-600 text-sm font-bold text-white">
                {user.name?.charAt(0).toUpperCase() || <User size={16} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#111827] break-words leading-snug">
                  {user.name || "Member"}
                </p>
                {user.email && (
                  <p className="text-xs text-[#6B7280] break-all leading-snug">{user.email}</p>
                )}
              </div>
            </Link>
          )}
          <button
            type="button"
            onClick={logout}
            className="w-full min-h-[44px] flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-[#4B5563] hover:bg-red-50 hover:text-red-600 transition"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      {/* RIGHT CONTENT SHELL */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* MOBILE TOP BAR (<640px) */}
        <header className="sm:hidden sticky top-0 z-30 border-b border-[#E5E7EB] bg-[#FFFFFF]/95 backdrop-blur-md pt-[env(safe-area-inset-top,0px)] shadow-xs">
          <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-1.5">
            <Link
              to="/dashboard"
              className="text-lg font-extrabold tracking-tight text-cyan-700 min-w-0 break-words leading-tight"
            >
              BodyForge AI
            </Link>

            <div className="flex items-center gap-2 shrink-0">
              <SyncIndicator />
              <Link
                to="/profile"
                aria-label="Profile"
                aria-current={activeNavId === "profile" ? "page" : undefined}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border text-sm font-bold transition ${
                  activeNavId === "profile"
                    ? "border-cyan-200 bg-cyan-50 text-cyan-700"
                    : "border-[#E5E7EB] bg-[#F7F8FA] text-[#374151] hover:bg-[#F1F3F5]"
                }`}
              >
                <User className="h-5 w-5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </header>

        {/* MAIN PAGE VIEWPORT */}
        <main
          className={`bf-page-container flex-1 ${mainPaddingTopAndSides} ${mainPaddingBottomClass}`}
        >
          <Outlet />
        </main>
      </div>

      {/* MOBILE BOTTOM NAVIGATION BAR (<640px, 5 items max, hidden when virtual keyboard is open) */}
      {!isKeyboardOpen && (
        <nav
          aria-label="Mobile bottom navigation"
          className="sm:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[#E5E7EB] bg-[#FFFFFF]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-4px_12px_rgba(17,24,39,0.06)]"
        >
          <div className="grid grid-cols-5 items-stretch">
            {PRIMARY_NAV_DESTINATIONS.map((item) => {
              const Icon = item.icon;
              const active = activeNavId === item.id && !isMoreOpen;
              return (
                <Link
                  key={item.id}
                  to={item.path}
                  aria-current={activeNavId === item.id ? "page" : undefined}
                  onClick={() => setIsMoreOpen(false)}
                  className={`min-h-[52px] min-w-0 flex flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[11px] font-semibold transition ${
                    active
                      ? "text-cyan-700"
                      : "text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 shrink-0 ${active ? "text-cyan-700" : ""}`}
                    strokeWidth={active ? 2.5 : 2}
                    aria-hidden="true"
                  />
                  <span className="max-w-full min-w-0 text-center leading-tight [overflow-wrap:anywhere]">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setIsMoreOpen((prev) => !prev)}
              aria-expanded={isMoreOpen}
              aria-haspopup="dialog"
              aria-label={moreRouteActive ? "More navigation (active section)" : "More navigation"}
              data-more-active={moreRouteActive ? "true" : "false"}
              className={`min-h-[52px] min-w-0 flex flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-[11px] font-semibold transition relative ${
                moreRouteActive || isMoreOpen
                  ? "text-cyan-700"
                  : "text-[#4B5563] hover:text-[#111827]"
              }`}
            >
              <span className="relative flex items-center justify-center">
                <MoreHorizontal
                  className="h-5 w-5 shrink-0"
                  strokeWidth={moreRouteActive || isMoreOpen ? 2.5 : 2}
                  aria-hidden="true"
                />
                {moreRouteActive && (
                  <span
                    className="absolute -top-0.5 -right-1.5 h-2 w-2 rounded-full bg-cyan-600"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span className="max-w-full min-w-0 text-center leading-tight [overflow-wrap:anywhere]">More</span>
            </button>
          </div>
        </nav>
      )}

      {/* MOBILE "MORE" DRAWER / SHEET */}
      {isMoreOpen && (
        <div
          className="sm:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="more-nav-heading"
          onClick={() => setIsMoreOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl border-t border-[#E5E7EB] bg-[#FFFFFF] shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
              <div className="min-w-0">
                <h2
                  id="more-nav-heading"
                  className="text-base font-bold text-[#111827]"
                >
                  More in BodyForge
                </h2>
                {user?.name && (
                  <p className="text-xs text-[#6B7280] break-words leading-snug">
                    Signed in as {user.name}
                  </p>
                )}
              </div>
              <button
                ref={closeMoreButtonRef}
                type="button"
                onClick={() => setIsMoreOpen(false)}
                aria-label="Close more menu"
                className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-xl text-[#4B5563] hover:bg-[#F1F3F5] hover:text-[#111827] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1.5">
              {SECONDARY_NAV_DESTINATIONS.map((item) => {
                const Icon = item.icon;
                const active = activeNavId === item.id;
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setIsMoreOpen(false)}
                    className={`min-h-[52px] flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition ${
                      active
                        ? "border-cyan-200 bg-cyan-50 text-cyan-800"
                        : "border-[#E5E7EB] bg-[#FFFFFF] text-[#111827] hover:bg-[#F7F8FA]"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          active
                            ? "bg-cyan-600 text-white"
                            : "bg-[#F1F3F5] text-[#4B5563]"
                        }`}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold break-words leading-snug">{item.label}</p>
                        <p className="text-xs text-[#6B7280] break-words leading-snug">
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      className={`h-4 w-4 shrink-0 ${
                        active ? "text-cyan-700" : "text-[#9CA3AF]"
                      }`}
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}

              <div className="pt-2 border-t border-[#E5E7EB] mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreOpen(false);
                    logout();
                  }}
                  className="w-full min-h-[48px] flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50/70 px-4 py-3 text-sm font-bold text-red-700 hover:bg-red-100 transition"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="break-words text-left">Log out</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
