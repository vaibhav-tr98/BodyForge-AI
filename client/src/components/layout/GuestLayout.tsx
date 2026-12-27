import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import FullScreenLoader from "../ui/FullScreenLoader";

/**
 * Route guard for guest-only pages (login, register).
 * Redirects already-authenticated users to /dashboard, except explicit re-authentication (/login?reauth=1).
 */
export default function GuestLayout() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const isReauthLogin =
    location.pathname === "/login" &&
    new URLSearchParams(location.search).get("reauth") === "1";

  if (isLoading) {
    return <FullScreenLoader />;
  }

  if (isAuthenticated && !isReauthLogin) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
