import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import LoginPage from "../../pages/LoginPage";
import RegisterPage from "../../pages/RegisterPage";
import NotFoundPage from "../../pages/NotFoundPage";
import ExerciseProgressChart from "../../components/common/ExerciseProgressChart";
import type { ExerciseProgress } from "../../types";

jest.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    login: jest.fn(),
    register: jest.fn(),
    user: null,
    isAuthenticated: false,
    isLoading: false,
    logout: jest.fn(),
    refreshUser: jest.fn(),
  }),
}));

jest.mock("../../services/api", () => ({
  api: { defaults: { baseURL: "http://localhost:5000" } },
  getErrorMessage: jest.fn(() => "Error"),
}));

describe("Frontend Accessibility, Contrast & Chart Defensive Rendering", () => {
  it("renders LoginPage heading with readable dark ink on light AuthLayout card", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );
    expect(html).toContain("Welcome Back");
    expect(html).toContain("text-[#111827]");
    expect(html).not.toContain('h1 class="mb-2 text-3xl font-bold text-white"');
  });

  it("renders RegisterPage heading with readable dark ink on light AuthLayout card", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>
    );
    expect(html).toContain("Create Account");
    expect(html).toContain("text-[#111827]");
    expect(html).not.toContain('h1 class="mb-2 text-3xl font-bold text-white"');
  });

  it("renders NotFoundPage with accessible 404 recovery link", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>
    );
    expect(html).toContain("Page Not Found");
    expect(html).toContain('href="/dashboard"');
  });

  it("renders ExerciseProgressChart safely when sessions are empty or contain non-finite weights", () => {
    const invalidProgress: ExerciseProgress = {
      exerciseName: "Bench Press",
      sessions: [
        { date: "2026-12-01", weight: Number.NaN, reps: 5, totalReps: 15, volume: 0 },
      ],
    };
    const html = renderToStaticMarkup(
      <ExerciseProgressChart progress={invalidProgress} />
    );
    expect(html).toContain("No valid session progression data available.");
  });
});
