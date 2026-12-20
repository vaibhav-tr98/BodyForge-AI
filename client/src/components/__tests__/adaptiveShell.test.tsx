import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import FullScreenLoader from "../ui/FullScreenLoader";
import ProtectedLayout from "../layout/ProtectedLayout";

jest.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: {
      id: "user-1",
      name: "Alex Rivera",
      email: "alex@example.com",
    },
    logout: jest.fn(),
  }),
}));

jest.mock("../ui/SyncIndicator", () => ({
  __esModule: true,
  default: () => <span data-testid="sync-indicator" />,
}));

describe("Adaptive Navigation Shell & Light Loading States", () => {
  it("renders light-themed FullScreenLoader without dark slate-950 backdrop", () => {
    const fullscreenHtml = renderToStaticMarkup(<FullScreenLoader />);
    const inlineHtml = renderToStaticMarkup(<FullScreenLoader variant="inline" />);

    expect(fullscreenHtml).toContain("bg-[#F7F8FA]");
    expect(fullscreenHtml).toContain("min-h-dvh-safe");
    expect(fullscreenHtml).not.toContain("bg-slate-950");

    expect(inlineHtml).toContain("bg-[#F7F8FA]");
    expect(inlineHtml).not.toContain("bg-slate-950");
  });

  it("renders Mobile 5-item bottom bar, Tablet navigation rail, and Desktop sidebar from one route set", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route element={<ProtectedLayout />}>
            <Route path="/dashboard" element={<div>Dashboard Content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(html).toContain('aria-label="Mobile bottom navigation"');
    expect(html).toContain('aria-label="Tablet navigation"');
    expect(html).toContain('aria-label="Desktop navigation"');
    expect(html).toContain("bf-page-container");

    const mobileNavMatch = html.match(/<nav aria-label="Mobile bottom navigation"[^>]*>([\s\S]*?)<\/nav>/);
    expect(mobileNavMatch).not.toBeNull();
    const mobileNavHtml = mobileNavMatch![1];
    expect(mobileNavHtml).toContain("grid-cols-5");
    for (const label of ["Home", "Workouts", "Activities", "Coach", "More"]) {
      expect(mobileNavHtml).toContain(label);
    }
    for (const secondary of ["History", "Programs", "Nutrition", "Progress", "Profile"]) {
      expect(mobileNavHtml).not.toContain(secondary);
    }
    expect(html).toContain('data-more-active="false"');
  });

  it("highlights More indicator when viewing a secondary or nested secondary route", () => {
    for (const secondaryPath of ["/nutrition", "/programs/builder", "/workouts/history", "/workouts/session/abc/detail"]) {
      const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={[secondaryPath]}>
          <Routes>
            <Route element={<ProtectedLayout />}>
              <Route path="*" element={<div>Secondary Page</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      );

      expect(html).toContain('data-more-active="true"');
    }
  });

  it("keeps active live workout session distraction-free without shell navbars", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/workouts/session/live-123"]}>
        <Routes>
          <Route element={<ProtectedLayout />}>
            <Route path="/workouts/session/:id" element={<div>Live Session</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(html).toContain("Live Session");
    expect(html).not.toContain('aria-label="Mobile bottom navigation"');
    expect(html).not.toContain('aria-label="Desktop navigation"');
  });

  it("preserves text wrapping instead of ellipsis truncation on mobile header, nav labels, and More drawer", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/workouts"]}>
        <Routes>
          <Route element={<ProtectedLayout />}>
            <Route path="/workouts" element={<div>Workouts Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    const headerMatch = html.match(/<header[^>]*>([\s\S]*?)<\/header>/);
    expect(headerMatch).not.toBeNull();
    expect(headerMatch![1]).toContain("break-words");
    expect(headerMatch![1]).not.toContain("truncate");

    const mobileNavMatch = html.match(/<nav aria-label="Mobile bottom navigation"[^>]*>([\s\S]*?)<\/nav>/);
    expect(mobileNavMatch).not.toBeNull();
    expect(mobileNavMatch![1]).toContain("[overflow-wrap:anywhere]");
    expect(mobileNavMatch![1]).not.toContain("truncate");
  });
});
