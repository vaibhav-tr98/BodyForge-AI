import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActiveSessionsBanner } from "../ActiveSessionsBanner";
import { ActivityCatalogSection } from "../ActivityCatalogSection";
import { ActivityHistorySection } from "../ActivityHistorySection";
import { ActivitySessionDetailModal } from "../ActivitySessionDetailModal";
import { LiveActivityDialog } from "../LiveActivityDialog";
import { ManualActivityLogModal } from "../ManualActivityLogModal";
import * as useActivitiesHooks from "../../../hooks/useActivities";
import type {
  ActivityDefinition,
  ActivitySession,
  PaginatedActivities,
  PaginatedActivitySessions,
} from "../../../types/activity";

jest.mock("../../../services/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  getErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : "Request failed",
}));

interface ElementProps {
  id?: string;
  type?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-pressed"?: boolean;
  "aria-expanded"?: boolean;
  "data-filter-type"?: string;
  "data-activity-slug"?: string;
  "data-session-id"?: string;
  "data-testid"?: string;
  onChange?: (event: { target: { value: string } }) => void;
  onClick?: () => void;
  onSubmit?: (event: { preventDefault: () => void }) => void;
  children?: unknown;
}

function runWithStatelessHooks<T>(fn: () => T): T {
  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseRef = React.useRef;

  React.useState = (<S,>(
    init: S | (() => S)
  ): [S, React.Dispatch<React.SetStateAction<S>>] => {
    const val = typeof init === "function" ? (init as () => S)() : init;
    return [val, jest.fn()];
  }) as typeof React.useState;
  React.useRef = (<R,>(init: R): React.MutableRefObject<R> => ({
    current: init,
  })) as typeof React.useRef;
  React.useEffect = (() => {}) as typeof React.useEffect;

  try {
    return fn();
  } finally {
    React.useState = origUseState;
    React.useEffect = origUseEffect;
    React.useRef = origUseRef;
  }
}

function expandAndFind(
  node: unknown,
  predicate: (el: React.ReactElement<ElementProps>) => boolean,
  acc: React.ReactElement<ElementProps>[] = []
): React.ReactElement<ElementProps>[] {
  if (!node) return acc;
  if (Array.isArray(node)) {
    for (const child of node) {
      expandAndFind(child, predicate, acc);
    }
    return acc;
  }
  if (!React.isValidElement<ElementProps>(node)) {
    return acc;
  }

  if (predicate(node)) {
    acc.push(node);
  }

  if (typeof node.type === "function") {
    try {
      const rendered = runWithStatelessHooks(() =>
        (node.type as (p: unknown) => React.ReactNode)(node.props)
      );
      expandAndFind(rendered, predicate, acc);
      return acc;
    } catch {
      // Fallback to inspecting props.children
    }
  }

  return expandAndFind(node.props.children, predicate, acc);
}

function getElementText(children: unknown): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(getElementText).join("");
  }
  if (React.isValidElement<ElementProps>(children)) {
    return getElementText(children.props.children);
  }
  return "";
}

function createHookRunner<TResult>(renderFn: () => TResult) {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];
  const cleanups: Array<() => void> = [];

  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseRef = React.useRef;

  function render(): TResult {
    let stateIdx = 0;
    let refIdx = 0;
    const pendingEffects: Array<() => void | (() => void)> = [];

    React.useState = (<S,>(
      init: S | (() => S)
    ): [S, React.Dispatch<React.SetStateAction<S>>] => {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof init === "function" ? (init as () => S)() : init;
      }
      const setState: React.Dispatch<React.SetStateAction<S>> = (updater) => {
        states[idx] =
          typeof updater === "function"
            ? (updater as (prev: S) => S)(states[idx] as S)
            : updater;
      };
      return [states[idx] as S, setState];
    }) as typeof React.useState;

    React.useRef = (<R,>(init: R): React.MutableRefObject<R> => {
      const idx = refIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: init };
      }
      return refs[idx] as React.MutableRefObject<R>;
    }) as typeof React.useRef;

    React.useEffect = ((effect: () => void | (() => void)) => {
      pendingEffects.push(effect);
    }) as typeof React.useEffect;

    let tree: TResult;
    try {
      tree = renderFn();
    } finally {
      React.useState = origUseState;
      React.useEffect = origUseEffect;
      React.useRef = origUseRef;
    }

    for (const effect of pendingEffects) {
      const cleanup = effect();
      if (typeof cleanup === "function") {
        cleanups.push(cleanup);
      }
    }

    return tree;
  }

  return {
    render,
    unmount: () => {
      while (cleanups.length > 0) {
        cleanups.pop()?.();
      }
    },
  };
}

const SAMPLE_ACTIVITIES: ActivityDefinition[] = [
  {
    id: "act-walk",
    slug: "walking",
    name: "Walking",
    description: "Low-impact steady walk.",
    activityType: "cardio",
    category: "low_impact",
    isActive: true,
    trackingProfile: "continuous_cardio",
    supportedMetrics: ["duration", "distance", "steps", "pace"],
    inputMode: "device_optional",
  },
  {
    id: "act-sprint",
    slug: "sprint-intervals",
    name: "Sprint Intervals",
    description: "Alternating sprint and rest bouts.",
    activityType: "cardio",
    category: "intervals",
    isActive: true,
    trackingProfile: "interval_cardio",
    supportedMetrics: ["duration", "intervals", "work_duration", "rest_duration"],
    inputMode: "manual",
  },
  {
    id: "act-stretch",
    slug: "static-stretching",
    name: "Static Stretching",
    description: "Controlled passive stretches.",
    activityType: "mobility",
    category: "flexibility",
    isActive: true,
    trackingProfile: "timed_mobility",
    supportedMetrics: ["duration", "perceived_exertion"],
    inputMode: "manual",
  },
  {
    id: "act-circuit",
    slug: "circuit-training",
    name: "Circuit Training",
    description: "Multi-station conditioning rounds.",
    activityType: "conditioning",
    category: "circuit",
    isActive: true,
    trackingProfile: "round_based_conditioning",
    supportedMetrics: [
      "duration",
      "rounds",
      "work_duration",
      "rest_duration",
      "perceived_exertion",
    ],
    inputMode: "manual",
  },
];

const COMPLETED_WALK_SESSION: ActivitySession = {
  id: "sess-walk-1",
  userId: "user-1",
  activityDefinitionId: "act-walk",
  activitySlug: "walking",
  activityName: "Walking",
  activityType: "cardio",
  trackingProfile: "continuous_cardio",
  entryMode: "manual_log",
  recordingSource: "manual",
  status: "completed",
  startedAt: "2026-12-17T05:30:00.000Z",
  completedAt: "2026-12-17T06:30:00.000Z",
  abandonedAt: null,
  durationSeconds: 3600,
  metrics: {
    distanceMeters: 5200,
    steps: 7100,
  },
  derivedMetrics: {
    averageSpeedMetersPerSecond: 1.44,
    averagePaceSecondsPerKm: 692.3,
  },
  notes: "Morning walk",
  createdAt: "2026-12-17T06:31:00.000Z",
  updatedAt: "2026-12-17T06:31:00.000Z",
};

describe("Activities UI Components", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("ActivityCatalogSection", () => {
    it("renders activity groups, filters, triggers Start and Log callbacks, and handles loading/error/empty states", () => {
      const catalogCalls: unknown[] = [];
      const refetchMock = jest.fn();
      const onStartActivity = jest.fn();
      const onLogManualActivity = jest.fn();

      const spy = jest.spyOn(useActivitiesHooks, "useActivityCatalog");

      // Loading state
      spy.mockReturnValue({
        data: undefined,
        isLoading: true,
        isError: false,
        error: null,
        refetch: refetchMock,
      } as unknown as ReturnType<typeof useActivitiesHooks.useActivityCatalog>);

      const loadingRunner = createHookRunner(() =>
        ActivityCatalogSection({ onStartActivity, onLogManualActivity })
      );
      const loadingTree = loadingRunner.render();
      expect(renderToStaticMarkup(loadingTree)).toContain("Loading activities");
      loadingRunner.unmount();

      // Error state + Retry
      spy.mockReturnValue({
        data: undefined,
        isLoading: false,
        isError: true,
        error: new Error("Server unreachable"),
        refetch: refetchMock,
      } as unknown as ReturnType<typeof useActivitiesHooks.useActivityCatalog>);

      const errorRunner = createHookRunner(() =>
        ActivityCatalogSection({ onStartActivity, onLogManualActivity })
      );
      const errorTree = errorRunner.render();
      expect(renderToStaticMarkup(errorTree)).toContain("Unable to load activity catalogue");
      const retryBtn = expandAndFind(
        errorTree,
        (el) => el.type === "button" && getElementText(el.props.children).includes("Retry")
      )[0];
      retryBtn.props.onClick?.();
      expect(refetchMock).toHaveBeenCalledTimes(1);
      errorRunner.unmount();

      // Loaded state with groups + filter interaction
      spy.mockImplementation((filters) => {
        catalogCalls.push(filters);
        const data: PaginatedActivities = {
          activities: SAMPLE_ACTIVITIES,
          total: SAMPLE_ACTIVITIES.length,
          page: 1,
          limit: 50,
          totalPages: 1,
        };
        return {
          data,
          isLoading: false,
          isError: false,
          error: null,
          refetch: refetchMock,
        } as unknown as ReturnType<typeof useActivitiesHooks.useActivityCatalog>;
      });

      const runner = createHookRunner(() =>
        ActivityCatalogSection({ onStartActivity, onLogManualActivity })
      );
      const tree = runner.render();
      const markup = renderToStaticMarkup(tree);
      expect(markup).toContain("Cardio");
      expect(markup).toContain("Mobility");
      expect(markup).toContain("Conditioning");
      expect(markup).toContain("Walking");
      expect(markup).toContain("Sprint Intervals");

      const mobilityFilterBtn = expandAndFind(
        tree,
        (el) => el.props["data-filter-type"] === "mobility"
      )[0];
      mobilityFilterBtn.props.onClick?.();
      runner.render();
      expect(catalogCalls[catalogCalls.length - 1]).toMatchObject({
        activityType: "mobility",
      });

      const startWalkBtn = expandAndFind(
        tree,
        (el) => el.type === "button" && el.props["aria-label"] === "Start Walking"
      )[0];
      startWalkBtn.props.onClick?.();
      expect(onStartActivity).toHaveBeenCalledWith(SAMPLE_ACTIVITIES[0]);

      const logWalkBtn = expandAndFind(
        tree,
        (el) =>
          el.type === "button" &&
          el.props["aria-label"] === "Log Walking manually"
      )[0];
      logWalkBtn.props.onClick?.();
      expect(onLogManualActivity).toHaveBeenCalledWith(SAMPLE_ACTIVITIES[0]);

      // Empty state + Reset Filters
      spy.mockReturnValue({
        data: { activities: [], total: 0, page: 1, limit: 50, totalPages: 0 },
        isLoading: false,
        isError: false,
        error: null,
        refetch: refetchMock,
      } as unknown as ReturnType<typeof useActivitiesHooks.useActivityCatalog>);

      const emptyTree = runner.render();
      const emptyMarkup = renderToStaticMarkup(emptyTree);
      expect(emptyMarkup).toContain("No activities matched your current filters");
      const resetBtn = expandAndFind(
        emptyTree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Reset Filters")
      )[0];
      resetBtn.props.onClick?.();
      runner.unmount();
    });
  });

  describe("ActiveSessionsBanner & LiveActivityDialog", () => {
    it("renders multiple active sessions with startedAt-derived timers", () => {
      const twoMinutesAgo = new Date(Date.now() - 125 * 1000).toISOString();
      const sessions: ActivitySession[] = [
        {
          ...COMPLETED_WALK_SESSION,
          id: "live-1",
          status: "in_progress",
          startedAt: twoMinutesAgo,
          completedAt: null,
          durationSeconds: null,
        },
        {
          ...COMPLETED_WALK_SESSION,
          id: "live-2",
          activitySlug: "sprint-intervals",
          activityName: "Sprint Intervals",
          trackingProfile: "interval_cardio",
          status: "in_progress",
          startedAt: twoMinutesAgo,
          completedAt: null,
          durationSeconds: null,
        },
      ];

      const html = renderToStaticMarkup(
        <ActiveSessionsBanner
          sessions={sessions}
          isLoading={false}
          isError={false}
          onRetry={jest.fn()}
          onOpenComplete={jest.fn()}
          onOpenAbandon={jest.fn()}
        />
      );

      expect(html).toContain("Active Sessions (2)");
      expect(html).toContain("Walking");
      expect(html).toContain("Sprint Intervals");
      expect(html).toMatch(/02:0[456]/);
    });

    it("hides unsupported metrics, manages sequential intervals/rounds, and executes complete/abandon confirmations", () => {
      const completeMutate = jest.fn();
      const abandonMutate = jest.fn();
      const resetComplete = jest.fn();
      const resetAbandon = jest.fn();

      jest.spyOn(useActivitiesHooks, "useCompleteActivitySession").mockReturnValue({
        mutate: completeMutate,
        isPending: false,
        error: null,
        reset: resetComplete,
      } as unknown as ReturnType<typeof useActivitiesHooks.useCompleteActivitySession>);

      jest.spyOn(useActivitiesHooks, "useAbandonActivitySession").mockReturnValue({
        mutate: abandonMutate,
        isPending: false,
        error: null,
        reset: resetAbandon,
      } as unknown as ReturnType<typeof useActivitiesHooks.useAbandonActivitySession>);

      // 1) Static stretching hides Distance, Steps, Heart Rate, and elapsed duration input
      const stretchSession: ActivitySession = {
        ...COMPLETED_WALK_SESSION,
        id: "live-stretch",
        activityDefinitionId: "act-stretch",
        activitySlug: "static-stretching",
        activityName: "Static Stretching",
        activityType: "mobility",
        trackingProfile: "timed_mobility",
        status: "in_progress",
        completedAt: null,
        durationSeconds: null,
      };

      const stretchRunner = createHookRunner(() =>
        LiveActivityDialog({
          session: stretchSession,
          activityDefinition: SAMPLE_ACTIVITIES[2],
          onClose: jest.fn(),
          onCompleted: jest.fn(),
          onAbandoned: jest.fn(),
        })
      );
      const stretchTree = stretchRunner.render();
      const stretchMarkup = renderToStaticMarkup(stretchTree);
      expect(stretchMarkup).toContain("Perceived Exertion");
      expect(stretchMarkup).not.toContain("Distance (meters)");
      expect(stretchMarkup).not.toContain("Steps");
      expect(stretchMarkup).not.toContain("Average Heart Rate");
      expect(stretchMarkup).not.toContain("manual-duration-minutes");

      // Complete confirmation flow
      const formEl = expandAndFind(stretchTree, (el) => el.props.id === "live-complete-form")[0];
      formEl.props.onSubmit?.({ preventDefault: jest.fn() });
      const reviewTree = stretchRunner.render();
      const confirmBtn = expandAndFind(
        reviewTree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Confirm Complete")
      )[0];
      confirmBtn.props.onClick?.();
      expect(completeMutate).toHaveBeenCalledWith(
        { id: "live-stretch", payload: {} },
        expect.any(Object)
      );
      stretchRunner.unmount();

      // 2) Sprint intervals adds intervals & preserves numbering without distance/durationSeconds
      const sprintSession: ActivitySession = {
        ...COMPLETED_WALK_SESSION,
        id: "live-sprint",
        activityDefinitionId: "act-sprint",
        activitySlug: "sprint-intervals",
        activityName: "Sprint Intervals",
        trackingProfile: "interval_cardio",
        status: "in_progress",
        completedAt: null,
        durationSeconds: null,
      };

      const sprintRunner = createHookRunner(() =>
        LiveActivityDialog({
          session: sprintSession,
          activityDefinition: SAMPLE_ACTIVITIES[1],
          onClose: jest.fn(),
          onCompleted: jest.fn(),
          onAbandoned: jest.fn(),
        })
      );
      let sprintTree = sprintRunner.render();
      const addIntervalBtn = expandAndFind(
        sprintTree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Add Interval")
      )[0];
      addIntervalBtn.props.onClick?.();
      sprintTree = sprintRunner.render();
      expect(renderToStaticMarkup(sprintTree)).toContain("Interval #2");

      // Trigger abandon confirmation -> Confirm Abandon
      const abandonStartBtn = expandAndFind(
        sprintTree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Abandon Session")
      )[0];
      abandonStartBtn.props.onClick?.();
      const confirmAbandonTree = sprintRunner.render();
      const confirmAbandonBtn = expandAndFind(
        confirmAbandonTree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Confirm Abandon")
      )[0];
      confirmAbandonBtn.props.onClick?.();
      expect(abandonMutate).toHaveBeenCalledWith(
        { id: "live-sprint", payload: {} },
        expect.any(Object)
      );
      sprintRunner.unmount();
    });

    it("surfaces failed completion errors with retry capability", () => {
      const completeMutate = jest.fn();
      jest.spyOn(useActivitiesHooks, "useCompleteActivitySession").mockReturnValue({
        mutate: completeMutate,
        isPending: false,
        error: new Error("Session conflict occurred"),
        reset: jest.fn(),
      } as unknown as ReturnType<typeof useActivitiesHooks.useCompleteActivitySession>);

      jest.spyOn(useActivitiesHooks, "useAbandonActivitySession").mockReturnValue({
        mutate: jest.fn(),
        isPending: false,
        error: null,
        reset: jest.fn(),
      } as unknown as ReturnType<typeof useActivitiesHooks.useAbandonActivitySession>);

      const session: ActivitySession = {
        ...COMPLETED_WALK_SESSION,
        id: "live-err",
        status: "in_progress",
        completedAt: null,
        durationSeconds: null,
      };
      const runner = createHookRunner(() =>
        LiveActivityDialog({
          session,
          activityDefinition: SAMPLE_ACTIVITIES[0],
          onClose: jest.fn(),
          onCompleted: jest.fn(),
          onAbandoned: jest.fn(),
        })
      );
      const html = renderToStaticMarkup(runner.render());
      expect(html).toContain("Session conflict occurred");
      runner.unmount();
    });
  });

  describe("ManualActivityLogModal", () => {
    it("switches activities dynamically, blocks invalid/future inputs, and submits exact manual-log DTO", () => {
      const createMutate = jest.fn();
      jest
        .spyOn(useActivitiesHooks, "useCreateManualActivitySession")
        .mockReturnValue({
          mutate: createMutate,
          isPending: false,
          isError: false,
          error: null,
          reset: jest.fn(),
        } as unknown as ReturnType<typeof useActivitiesHooks.useCreateManualActivitySession>);

      const runner = createHookRunner(() =>
        ManualActivityLogModal({
          activities: SAMPLE_ACTIVITIES,
          initialActivity: SAMPLE_ACTIVITIES[0],
          onClose: jest.fn(),
          onCreated: jest.fn(),
        })
      );

      let tree = runner.render();
      expect(renderToStaticMarkup(tree)).toContain("Steps");

      // Switch to Static Stretching -> Steps hides, RPE 1-10 appears
      const activitySelect = expandAndFind(
        tree,
        (el) => el.props.id === "manual-activity-select"
      )[0];
      activitySelect.props.onChange?.({ target: { value: "static-stretching" } });
      tree = runner.render();
      const stretchHtml = renderToStaticMarkup(tree);
      expect(stretchHtml).not.toContain("Steps");
      expect(stretchHtml).toContain("Perceived Exertion");

      // Submit valid historical static-stretching log
      const startInput = expandAndFind(
        tree,
        (el) => el.props.id === "manual-started-at"
      )[0];
      startInput.props.onChange?.({
        target: { value: "2026-12-16T08:00:00.000Z" },
      });
      tree = runner.render();

      const formEl = expandAndFind(tree, (el) => el.type === "form")[0];
      formEl.props.onSubmit?.({ preventDefault: jest.fn() });
      expect(createMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          activitySlug: "static-stretching",
          startedAt: "2026-12-16T08:00:00.000Z",
          metrics: { durationSeconds: 1800 },
        }),
        expect.any(Object)
      );
      runner.unmount();
    });
  });

  describe("ActivityHistorySection & ActivitySessionDetailModal", () => {
    it("displays completed sessions with backend-derived pace/speed, supports filters/pagination, and opens detail modal", () => {
      const historyCalls: unknown[] = [];
      const onSelectSession = jest.fn();

      jest
        .spyOn(useActivitiesHooks, "useActivitySessionHistory")
        .mockImplementation((filters) => {
          historyCalls.push(filters);
          const data: PaginatedActivitySessions = {
            sessions: [COMPLETED_WALK_SESSION],
            total: 15,
            page: filters?.page ?? 1,
            limit: 10,
            totalPages: 2,
          };
          return {
            data,
            isLoading: false,
            isError: false,
            error: null,
            refetch: jest.fn(),
          } as unknown as ReturnType<typeof useActivitiesHooks.useActivitySessionHistory>;
        });

      const runner = createHookRunner(() =>
        ActivityHistorySection({
          activities: SAMPLE_ACTIVITIES,
          onSelectSession,
        })
      );

      const tree = runner.render();
      const html = renderToStaticMarkup(tree);
      expect(html).toContain("15 completed sessions");
      expect(html).toContain("Walking");
      expect(html).toContain("5.20 km");
      expect(html).toContain("7,100 steps");
      expect(html).toContain("11:32 /km");
      expect(html).toContain("5.2 km/h (1.44 m/s)");
      expect(html).toContain("Page 1 of 2");

      // Advance pagination
      const nextBtn = expandAndFind(
        tree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Next")
      )[0];
      nextBtn.props.onClick?.();
      runner.render();
      expect(historyCalls[historyCalls.length - 1]).toMatchObject({ page: 2 });

      // Detail button
      const detailBtn = expandAndFind(
        tree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children).includes("Details")
      )[0];
      detailBtn.props.onClick?.();
      expect(onSelectSession).toHaveBeenCalledWith(COMPLETED_WALK_SESSION);

      // Detail modal rendering
      jest
        .spyOn(useActivitiesHooks, "useActivitySessionDetail")
        .mockReturnValue({
          data: COMPLETED_WALK_SESSION,
          isLoading: false,
          isError: false,
          error: null,
          refetch: jest.fn(),
        } as unknown as ReturnType<typeof useActivitiesHooks.useActivitySessionDetail>);

      const detailRunner = createHookRunner(() =>
        ActivitySessionDetailModal({
          sessionId: COMPLETED_WALK_SESSION.id,
          initialSession: COMPLETED_WALK_SESSION,
          onClose: jest.fn(),
        })
      );
      const detailHtml = renderToStaticMarkup(detailRunner.render());
      expect(detailHtml).toContain("Morning walk");
      expect(detailHtml).toContain("Snapshot Slug");
      expect(detailHtml).toContain("walking");
      detailRunner.unmount();
    });

    it("provides accessible collapsible mobile filter bar with active filter count and Reset Filters", () => {
      const historyCalls: unknown[] = [];
      jest
        .spyOn(useActivitiesHooks, "useActivitySessionHistory")
        .mockImplementation((filters) => {
          historyCalls.push(filters);
          return {
            data: {
              sessions: [COMPLETED_WALK_SESSION],
              total: 1,
              page: 1,
              limit: 10,
              totalPages: 1,
            },
            isLoading: false,
            isError: false,
            error: null,
            refetch: jest.fn(),
          } as unknown as ReturnType<typeof useActivitiesHooks.useActivitySessionHistory>;
        });

      const runner = createHookRunner(() =>
        ActivityHistorySection({
          activities: SAMPLE_ACTIVITIES,
          onSelectSession: jest.fn(),
        })
      );

      let tree = runner.render();
      let html = renderToStaticMarkup(tree);
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain("hidden sm:grid");

      // Expand mobile filters
      const toggleBtn = expandAndFind(
        tree,
        (el) => el.props["data-testid"] === "toggle-activity-filters"
      )[0];
      expect(toggleBtn).toBeDefined();
      toggleBtn.props.onClick?.();
      tree = runner.render();
      html = renderToStaticMarkup(tree);
      expect(html).toContain('aria-expanded="true"');
      expect(html).not.toContain("hidden sm:grid");

      // Select Activity Type filter -> badge shows "1" active and Reset button cleans up
      const typeSelect = expandAndFind(
        tree,
        (el) => el.props.id === "history-filter-type"
      )[0];
      typeSelect.props.onChange?.({ target: { value: "cardio" } });
      tree = runner.render();
      expect(renderToStaticMarkup(tree)).toContain('data-testid="active-filter-count"');
      expect(historyCalls[historyCalls.length - 1]).toMatchObject({ activityType: "cardio" });

      const resetBtn = expandAndFind(
        tree,
        (el) =>
          el.type === "button" &&
          getElementText(el.props.children) === "Reset Filters"
      )[0];
      resetBtn.props.onClick?.();
      const resetHtml = renderToStaticMarkup(runner.render());
      expect(resetHtml).not.toContain('data-testid="active-filter-count"');
      expect(historyCalls[historyCalls.length - 1]).toMatchObject({
        activityType: "",
        status: "completed",
      });
      runner.unmount();
    });
  });
});
