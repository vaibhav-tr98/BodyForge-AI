import { motion } from "framer-motion";
import { Link } from "react-router-dom";

export default function CTA() {
  return (
    <motion.section
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.6 }}
      className="bg-slate-900 px-4 py-14 sm:px-6 sm:py-20 lg:py-28"
    >
      <div className="mx-auto max-w-4xl rounded-3xl border border-cyan-500/20 bg-slate-950 p-6 sm:p-10 lg:p-12 text-center shadow-2xl shadow-cyan-500/10">
        <h2 className="mb-4 sm:mb-6 text-2xl sm:text-4xl lg:text-5xl font-extrabold text-white">
          Ready to Transform
          <span className="block text-cyan-400">
            Your Fitness Journey?
          </span>
        </h2>

        <p className="mx-auto mb-8 sm:mb-10 max-w-2xl text-sm sm:text-lg leading-7 sm:leading-8 text-slate-400">
          Join BodyForge AI today and get personalized workouts,
          smart nutrition guidance, and AI-powered fitness insights
          designed just for you.
        </p>

        <Link
          to="/register"
          className="min-h-[48px] inline-flex items-center justify-center rounded-xl bg-cyan-500 px-7 py-3.5 sm:px-10 sm:py-5 text-base sm:text-lg font-semibold text-slate-950 transition-all duration-300 hover:scale-[1.02] hover:bg-cyan-400"
        >
          Get Started Free
        </Link>
      </div>
    </motion.section>
  );
}
