import { Link } from "react-router-dom";

import LoginForm from "../features/auth/components/LoginForm";

export default function LoginPage() {
  return (
    <>
      <h1 className="mb-2 text-3xl font-bold text-[#111827]">
        Welcome Back
      </h1>

      <p className="mb-8 text-[#4B5563]">
        Sign in to continue your fitness journey.
      </p>

      <LoginForm />

      <p className="mt-6 text-center text-sm text-[#4B5563]">
        Don't have an account?{" "}
        <Link
          to="/register"
          className="font-semibold text-cyan-700 hover:text-cyan-800 underline-offset-2 hover:underline"
        >
          Create Account
        </Link>
      </p>
    </>
  );
}
