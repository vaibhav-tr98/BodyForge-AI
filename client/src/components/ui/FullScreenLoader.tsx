interface FullScreenLoaderProps {
  variant?: "fullscreen" | "inline";
  label?: string;
}

export default function FullScreenLoader({
  variant = "fullscreen",
  label = "Loading BodyForge...",
}: FullScreenLoaderProps) {
  const heightClass =
    variant === "inline"
      ? "min-h-[45vh] min-h-[45dvh] py-12"
      : "min-h-dvh-safe";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`flex ${heightClass} w-full flex-col items-center justify-center gap-3 bg-[#F7F8FA] text-[#4B5563]`}
    >
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#E5E7EB] border-t-cyan-600" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
