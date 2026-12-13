import React, { useId } from "react";
import { Eye, EyeOff } from "lucide-react";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, id, className = "", ...props }, ref) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const errorId = `${inputId}-error`;
    const [isRevealed, setIsRevealed] = React.useState(false);
    const isPasswordField = props.type === "password";
    const inputType = isPasswordField ? (isRevealed ? "text" : "password") : props.type;

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="mb-2 block text-sm font-medium text-[#111827]">
            {label}
          </label>
        )}

        <div className="relative">
          <input
            {...props}
            id={inputId}
            ref={ref}
            type={inputType}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : props["aria-describedby"]}
            className={`w-full rounded-lg border ${error ? "border-red-500" : "border-[#E5E7EB]"} bg-[#FFFFFF] px-4 py-3 text-[#111827] placeholder-[#6B7280] outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500 focus:bg-[#FFFFFF] ${isPasswordField ? "pr-12" : ""} ${className}`}
          />
          {isPasswordField && (
            <button
              type="button"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-lg text-[#4B5563] hover:text-cyan-700 hover:bg-[#F1F3F5] focus:outline-none focus:ring-2 focus:ring-cyan-500"
              onClick={() => setIsRevealed((prev) => !prev)}
              aria-pressed={isRevealed}
              aria-label={isRevealed ? "Hide password" : "Show password"}
            >
              {isRevealed ? <Eye size={20} /> : <EyeOff size={20} />}
            </button>
          )}
        </div>

        {error && (
          <p id={errorId} className="mt-1 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = "Input";

export default Input;
