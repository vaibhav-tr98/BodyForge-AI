import { renderToStaticMarkup } from "react-dom/server";
import SavedMealTemplatesSection from "../SavedMealTemplatesSection";
import RecentMealsSection from "../RecentMealsSection";
import MealQuickLogModal from "../MealQuickLogModal";
import type { MealTemplate, RecentMeal } from "../../../types/mealTemplate.types";

let mockTemplatesData: { templates: MealTemplate[] } | undefined;
let mockRecentData: RecentMeal[] | undefined;
let mockIsOnline = true;

jest.mock("../../../hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => mockIsOnline,
}));

jest.mock("../../../services/api", () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Request failed"),
}));

jest.mock("../../../services/mealTemplate.service", () => ({
  listMealTemplates: jest.fn(),
  setMealTemplateFavorite: jest.fn(),
  deleteMealTemplate: jest.fn(),
  getRecentMeals: jest.fn(),
  quickLogMeal: jest.fn(),
}));

jest.mock("../../../hooks/useBackOverlay", () => ({
  useBackOverlay: jest.fn(),
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useQuery: ({ queryKey }: { queryKey: unknown[] }) => {
    const keyStr = JSON.stringify(queryKey);
    if (keyStr.includes("meal-templates")) {
      return { data: mockTemplatesData, isLoading: false, isError: false, refetch: jest.fn() };
    }
    if (keyStr.includes("recent-meals")) {
      return {
        data: mockRecentData ? { meals: mockRecentData, isCachedFallback: false } : undefined,
        isLoading: false,
        isError: false,
        refetch: jest.fn(),
      };
    }
    return { data: undefined, isLoading: false, isError: false, refetch: jest.fn() };
  },
}));

const chickenFood = {
  _id: "f-chicken",
  name: "Chicken Breast, raw",
  aliases: ["chicken breast"],
  category: "meat",
  baseQuantity: 100,
  baseUnit: "g",
  servings: [],
  perBaseNutrition: { calories: 165, protein: 31, carbs: 0, fat: 3.6 },
};

describe("Meal Template & Quick Log Components", () => {
  beforeEach(() => {
    mockIsOnline = true;
    mockTemplatesData = undefined;
    mockRecentData = undefined;
  });

  it("renders saved meal template macros, unavailable-food warning, and explicit offline notice", () => {
    mockIsOnline = false;
    mockTemplatesData = {
      templates: [
        {
          id: "tpl-1",
          name: "Post-workout meal",
          category: "post_workout",
          isFavorite: true,
          items: [
            {
              foodId: "f-chicken",
              foodName: "Chicken Breast, raw",
              quantity: 200,
              unit: "g",
              availability: "available",
              unavailableReason: null,
              food: chickenFood,
              preview: { calories: 330, protein: 62, carbs: 0, fat: 7 },
            },
          ],
          totals: { calories: 330, protein: 62, carbs: 0, fat: 7 },
          knownTotals: { calories: 330, protein: 62, carbs: 0, fat: 7 },
          unavailableCount: 0,
          createdAt: "2026-12-25T10:00:00.000Z",
          updatedAt: "2026-12-25T10:00:00.000Z",
        },
        {
          id: "tpl-2",
          name: "Legacy Bar Snack",
          category: "snack",
          isFavorite: false,
          items: [
            {
              foodId: "deleted",
              foodName: "Old Bar",
              quantity: 1,
              unit: "piece",
              availability: "unavailable_food",
              unavailableReason: "Food is no longer available in the catalog.",
              food: null,
              preview: null,
            },
          ],
          totals: null,
          knownTotals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
          unavailableCount: 1,
          createdAt: "2026-12-25T10:00:00.000Z",
          updatedAt: "2026-12-25T10:00:00.000Z",
        },
      ],
    };

    const html = renderToStaticMarkup(
      <SavedMealTemplatesSection
        onCreateNew={jest.fn()}
        onEditTemplate={jest.fn()}
        onQuickLogTemplate={jest.fn()}
      />
    );

    expect(html).toContain("Post-workout meal");
    expect(html).toContain("Post-workout");
    expect(html).toContain("330 kcal");
    expect(html).toContain("Nutrition unknown for 1 item");
    expect(html).toContain("require an internet connection");
  });

  it("renders recent meals with immutable logged summary and unavailable warning", () => {
    mockRecentData = [
      {
        id: "2026-12-24::group::g1",
        date: "2026-12-24",
        mealGroupId: "g1",
        mealCategory: "post_workout",
        label: "Chicken Breast, raw",
        items: [
          {
            foodId: "deleted",
            foodName: "Deleted Food",
            quantity: 100,
            unit: "g",
            availability: "unavailable_food",
            unavailableReason: "Food is no longer available in the catalog.",
            food: null,
            preview: null,
            loggedMacros: { calories: 250, protein: 20, carbs: 20, fat: 8 },
          },
        ],
        loggedTotals: { calories: 250, protein: 20, carbs: 20, fat: 8 },
        unavailableCount: 1,
        lastLoggedAt: "2026-12-24T12:00:00.000Z",
      },
    ];

    const html = renderToStaticMarkup(
      <RecentMealsSection onReuseMeal={jest.fn()} onSaveAsTemplate={jest.fn()} />
    );

    expect(html).toContain("250 kcal");
    expect(html).toContain("2026-12-24");
    expect(html).toContain("no longer available in the catalog");
  });

  it("blocks final total and shows warning when MealQuickLogModal contains unavailable food", () => {
    const html = renderToStaticMarkup(
      <MealQuickLogModal
        title="Legacy Meal"
        date="2026-12-25"
        mealCategory="snack"
        initialItems={[
          {
            localId: "item-1",
            foodId: "f-chicken",
            foodName: "Chicken Breast, raw",
            quantity: 200,
            unit: "g",
            baseQuantityRef: 200,
            availability: "available",
            unavailableReason: null,
            food: chickenFood,
          },
          {
            localId: "item-2",
            foodId: "deleted",
            foodName: "Missing Food",
            quantity: 50,
            unit: "g",
            baseQuantityRef: 50,
            availability: "unavailable_food",
            unavailableReason: "Food is no longer available in the catalog.",
            food: null,
          },
        ]}
        onClose={jest.fn()}
      />
    );

    expect(html).toContain('data-testid="quick-log-blocked-notice"');
    expect(html).toContain("Known subtotal: 330 kcal");
    expect(html).toContain('disabled=""');
  });
});
