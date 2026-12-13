import { Link } from "react-router-dom";

import RegisterForm from "../features/auth/components/RegisterForm";

export default function RegisterPage() {
  return (
    <>
      <h1 className="mb-2 text-3xl font-bold text-[#111827]">
        Create Account
      </h1>

      <p className="mb-8 text-[#4B5563]">
        Start your fitness journey today.
      </p>

      <RegisterForm />

      <p className="mt-6 text-center text-sm text-[#4B5563]">
        Already have an account?{" "}
        <Link
          to="/login"
          className="font-semibold text-cyan-700 hover:text-cyan-800 underline-offset-2 hover:underline"
        >
          Sign In
        </Link>
      </p>
    </>
  );
}
