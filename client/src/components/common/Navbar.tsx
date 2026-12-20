import { Link } from "react-router-dom";

export default function Navbar() {
  return (
    <nav className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/90 backdrop-blur pt-[env(safe-area-inset-top,0px)]">
      <div className="mx-auto flex min-h-16 sm:min-h-20 max-w-7xl flex-wrap items-center justify-between gap-2 sm:gap-3 px-4 py-2 sm:px-6">
        <Link
          to="/"
          className="text-lg sm:text-2xl font-bold text-cyan-400 min-w-0 break-words leading-tight"
        >
          BodyForge AI
        </Link>

        <div className="flex flex-wrap items-center gap-2 sm:gap-6 shrink-0 max-w-full">
          <Link
            to="/login"
            className="min-h-[44px] inline-flex items-center px-2.5 sm:px-3 text-sm sm:text-base font-medium text-slate-300 transition hover:text-cyan-400"
          >
            Login
          </Link>

          <Link
            to="/register"
            className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-cyan-500 px-3.5 py-2 sm:px-5 sm:py-2.5 text-sm sm:text-base font-semibold text-slate-950 transition hover:bg-cyan-400 text-center leading-tight"
          >
            Get Started
          </Link>
        </div>
      </div>
    </nav>
  );
}
