import { Outlet } from "react-router-dom";

interface AuthLayoutProps {
  title?: string;
  subtitle?: string;
}

export default function AuthLayout({
  title,
  subtitle,
}: AuthLayoutProps) {
  return (
    <div className="min-h-dvh-safe bg-[#F7F8FA] text-[#111827]">
      <div className="mx-auto flex min-h-dvh-safe max-w-7xl items-center justify-center px-4 py-8 sm:px-6">
        <div className="hidden w-1/2 lg:flex flex-col pr-16 min-w-0">
          <p className="mb-6 text-5xl font-extrabold text-[#111827]">
            BodyForge AI
          </p>

          <p className="text-xl text-[#6B7280]">
            Your Personal AI Fitness Coach
          </p>
        </div>

        <div className="w-full max-w-md min-w-0 rounded-2xl bg-[#FFFFFF] border border-[#E5E7EB] p-6 sm:p-8 shadow-sm sm:shadow-xl">
          <div className="mb-6 lg:hidden">
            <span className="text-sm font-bold uppercase tracking-wider text-cyan-700">
              BodyForge AI
            </span>
          </div>
          {title && (
            <>
              <h2 className="mb-2 text-2xl sm:text-3xl font-bold text-[#111827]">{title}</h2>
              <p className="mb-8 text-[#6B7280]">{subtitle}</p>
            </>
          )}

          <Outlet />
        </div>
      </div>
    </div>
  );
}
