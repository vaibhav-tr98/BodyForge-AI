import type { LucideIcon } from "lucide-react";

interface FeatureCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
}

export default function FeatureCard({
  icon: Icon,
  title,
  description,
}: FeatureCardProps) {
  return (
    <div
      className="
        group
        rounded-2xl
        border
        border-slate-800
        bg-slate-900
        p-6
        sm:p-8
        lg:p-10
        transition-all
        duration-300
        hover:-translate-y-1
        hover:border-cyan-400
        hover:bg-slate-800
        hover:shadow-xl
        hover:shadow-cyan-500/10
      "
    >
      <Icon className="mb-4 sm:mb-6 h-10 w-10 sm:h-12 sm:w-12 text-cyan-400 transition-transform duration-300 group-hover:scale-110" />

      <h3 className="mb-2 sm:mb-4 text-xl sm:text-2xl font-bold text-white">
        {title}
      </h3>

      <p className="text-sm sm:text-base lg:text-lg leading-7 text-slate-400">
        {description}
      </p>
    </div>
  );
}
