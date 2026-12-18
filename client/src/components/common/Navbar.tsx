import { Link } from "react-router-dom";

export default function Navbar() {
  return (
    <nav className="sticky top-0 z-50 border-b border-slate-800 bg-slate-950/90 backdrop-blur pt-[env(safe-area-inset-top,0px)]">
      <div className="mx-auto flex h-16 sm:h-20 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          to="/"
          className="text-lg sm:text-2xl font-bold text-cyan-400 truncate min-w-0"
        >
          BodyForge AI
        </Link>

        <div className="flex items-center gap-2 sm:gap-6 shrink-0">
          <Link
            to="/login"
            className="min-h-[44px] inline-flex items-center px-2.5 sm:px-3 text-sm sm:text-base font-medium text-slate-300 transition hover:text-cyan-400"
          >
            Login
          </Link>

          <Link
            to="/register"
            className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-cyan-500 px-3.5 py-2 sm:px-5 sm:py-2.5 text-sm sm:text-base font-semibold text-slate-950 transition hover:bg-cyan-400 whitespace-nowrap"
          >
            Get Started
          </Link>
        </div>
      </div>
    </nav>
  );
}
