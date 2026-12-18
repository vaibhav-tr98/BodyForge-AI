export default function Loader() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="flex h-full w-full items-center justify-center p-4"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E5E7EB] border-t-cyan-600" />
    </div>
  );
}
