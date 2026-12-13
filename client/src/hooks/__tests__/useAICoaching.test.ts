import { useAICoaching } from "../useAICoaching";
import { api } from "../../services/api";

jest.mock("../../services/api", () => ({
  api: {
    get: jest.fn(),
  },
}));

interface MockQueryOptions {
  queryKey: unknown[];
  queryFn: () => Promise<unknown>;
}

let capturedQueryOpts: MockQueryOptions | null = null;

jest.mock("@tanstack/react-query", () => ({
  useQuery: (opts: MockQueryOptions) => {
    capturedQueryOpts = opts;
    return { data: undefined, isLoading: false, isError: false };
  },
}));

describe("useAICoaching — Centralized Authenticated API Client Regression", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedQueryOpts = null;
  });

  it("requests /api/analytics/coaching through the configured api client with 45s timeout", async () => {
    const mockCoaching = {
      summary: "Consistent week of pushing.",
      primaryAction: "Hit protein target today.",
      trainingGuidance: { status: "ready", recommendation: "Push session" },
      nutritionGuidance: { status: "on_track", recommendation: "Maintain intake" },
      progressInsight: { observation: "Weight trending steady" },
    };

    (api.get as jest.Mock).mockResolvedValueOnce({
      data: { success: true, data: mockCoaching },
    });

    useAICoaching("2026-12-13");

    expect(capturedQueryOpts?.queryKey).toEqual(["ai-coaching", "2026-12-13"]);
    const result = await capturedQueryOpts!.queryFn();

    expect(api.get).toHaveBeenCalledWith("/api/analytics/coaching?date=2026-12-13", {
      timeout: 45000,
    });
    expect(result).toEqual(mockCoaching);
  });

  it("throws when backend returns success=false or empty data", async () => {
    (api.get as jest.Mock).mockResolvedValueOnce({
      data: { success: false, message: "AI service busy" },
    });

    useAICoaching("2026-12-13");
    await expect(capturedQueryOpts!.queryFn()).rejects.toThrow("AI service busy");
  });
});
