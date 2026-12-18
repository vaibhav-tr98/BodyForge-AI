import { motion } from "framer-motion";
import { Link } from "react-router-dom";

export default function Hero() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
      className="flex min-h-[calc(100dvh-4rem)] sm:min-h-[calc(100dvh-5rem)] items-center justify-center bg-slate-950 px-4 py-12 sm:px-6 sm:py-16 text-white"
    >
      <div className="mx-auto w-full max-w-5xl text-center">
        <h1 className="mb-5 sm:mb-8 text-3xl min-[400px]:text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-extrabold leading-tight tracking-tight">
          Your Personal
          <span className="text-cyan-400 block sm:inline"> AI Fitness Coach</span>
        </h1>

        <p className="mx-auto mb-8 sm:mb-12 max-w-3xl text-base sm:text-xl leading-7 sm:leading-9 text-slate-400">
          Personalized workouts, AI-powered nutrition plans,
          progress tracking, and intelligent fitness insights —
          all in one powerful platform.
        </p>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-center gap-3.5 sm:gap-6">
          <Link
            to="/register"
            className="min-h-[48px] inline-flex items-center justify-center rounded-xl bg-cyan-500 px-7 py-3.5 sm:px-10 sm:py-5 font-semibold text-slate-950 transition-all duration-300 hover:scale-[1.02] hover:bg-cyan-400"
          >
            Start Free
          </Link>

          <button
            type="button"
            onClick={() =>
              document
                .getElementById("features")
                ?.scrollIntoView({ behavior: "smooth" })
            }
            className="min-h-[48px] inline-flex items-center justify-center rounded-xl border border-slate-700 px-7 py-3.5 sm:px-10 sm:py-5 font-semibold transition-all duration-300 hover:scale-[1.02] hover:border-cyan-400 hover:bg-slate-900"
          >
            Learn More
          </button>
        </div>
      </div>
    </motion.section>
  );
}
