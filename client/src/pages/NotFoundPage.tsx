import { Link } from "react-router-dom";

function NotFoundPage() {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-sm font-bold uppercase tracking-widest text-cyan-600 mb-2">404</p>
      <h1 className="text-3xl font-extrabold text-[#111827] mb-3">Page Not Found</h1>
      <p className="text-sm text-[#6B7280] max-w-md mb-6">
        The page you are looking for does not exist or may have moved.
      </p>
      <Link
        to="/dashboard"
        className="inline-flex items-center justify-center rounded-xl bg-cyan-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-cyan-700 min-h-[44px]"
      >
        Back to BodyForge
      </Link>
    </div>
  );
}

export default NotFoundPage;
