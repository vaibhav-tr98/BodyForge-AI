import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import toast from "react-hot-toast";
import { ActivitiesPage } from "../ActivitiesPage";
import * as useActivitiesHooks from "../../hooks/useActivities";
import type {
  ActivityDefinition,
  ActivitySession,
} from "../../types/activity";

jest.mock("../../services/api", () => ({
  api: { get: jest.fn(), post: jest.fn() },
  getErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : "Request failed",
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

interface ElementProps {
  id?: string;
  type?: string;
  "aria-label"?: string;
  "data-testid"?: string;
  onClick?: () => void;
  children?: unknown;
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
      const rendered = (node.type as (p: unknown) => React.ReactNode)(node.props);
      expandAndFind(rendered, predicate, acc);
      return acc;
    } catch {
      // Child component relies on hook runner or separate render phase
    }
  }
  return expandAndFind(node.props.children, predicate, acc);
}

function findInExpandedTree(
  node: unknown,
  predicate: (el: React.ReactElement<ElementProps>) => boolean
): React.ReactElement<ElementProps>[] {
  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseRef = React.useRef;
  const origUseCallback = React.useCallback;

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
  React.useCallback = (<F,>(cb: F) => cb) as typeof React.useCallback;

  try {
    return expandAndFind(node, predicate);
  } finally {
    React.useState = origUseState;
    React.useEffect = origUseEffect;
    React.useRef = origUseRef;
    React.useCallback = origUseCallback;
  }
}

function createPageRunner(renderFn: () => React.ReactElement) {
  const states: unknown[] = [];
  const refs: Array<{ current: unknown }> = [];

  const origUseState = React.useState;
  const origUseEffect = React.useEffect;
  const origUseRef = React.useRef;
  const origUseCallback = React.useCallback;

  function render(): React.ReactElement {
    let stateIdx = 0;
    let refIdx = 0;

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

    React.useEffect = (() => {}) as typeof React.useEffect;
    React.useCallback = (<F,>(cb: F) => cb) as typeof React.useCallback;

    try {
      return renderFn();
    } finally {
      React.useState = origUseState;
      React.useEffect = origUseEffect;
      React.useRef = origUseRef;
      React.useCallback = origUseCallback;
    }
  }

  return { render };
}

const WALK_DEF: ActivityDefinition = {
  id: "def-walk",
  slug: "walking",
  name: "Walking",
  description: "Steady outdoor or indoor walk.",
  activityType: "cardio",
  isActive: true,
  trackingProfile: "continuous_cardio",
  supportedMetrics: ["duration", "distance", "steps", "pace"],
  inputMode: "device_optional",
};

const IN_PROGRESS_SESSION: ActivitySession = {
  id: "live-restored-1",
  userId: "user-1",
  activityDefinitionId: "def-walk",
  activitySlug: "walking",
  activityName: "Walking",
  activityType: "cardio",
  trackingProfile: "continuous_cardio",
  entryMode: "live",
  recordingSource: "manual",
  status: "in_progress",
  startedAt: new Date(Date.now() - 95 * 1000).toISOString(),
  completedAt: null,
  abandonedAt: null,
  durationSeconds: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe("ActivitiesPage Integration", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it("restores existing in_progress sessions on load without creating a new session, starts new sessions on click, and displays completion summaries", () => {
    const startMutate = jest.fn();

    jest.spyOn(useActivitiesHooks, "useActivityCatalog").mockReturnValue({
      data: {
        activities: [WALK_DEF],
        total: 1,
        page: 1,
        limit: 50,
        totalPages: 1,
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useActivitiesHooks.useActivityCatalog>);

    jest
      .spyOn(useActivitiesHooks, "useInProgressActivitySessions")
      .mockReturnValue({
        data: {
          sessions: [IN_PROGRESS_SESSION],
          total: 1,
          page: 1,
          limit: 50,
          totalPages: 1,
        },
        isLoading: false,
        isError: false,
        error: null,
        refetch: jest.fn(),
      } as unknown as ReturnType<typeof useActivitiesHooks.useInProgressActivitySessions>);

    jest.spyOn(useActivitiesHooks, "useActivitySessionHistory").mockReturnValue({
      data: {
        sessions: [],
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useActivitiesHooks.useActivitySessionHistory>);

    jest.spyOn(useActivitiesHooks, "useStartActivitySession").mockReturnValue({
      mutate: startMutate,
      isPending: false,
    } as unknown as ReturnType<typeof useActivitiesHooks.useStartActivitySession>);

    jest.spyOn(useActivitiesHooks, "useCompleteActivitySession").mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
      error: null,
      reset: jest.fn(),
    } as unknown as ReturnType<typeof useActivitiesHooks.useCompleteActivitySession>);

    jest.spyOn(useActivitiesHooks, "useAbandonActivitySession").mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
      error: null,
      reset: jest.fn(),
    } as unknown as ReturnType<typeof useActivitiesHooks.useAbandonActivitySession>);

    jest.spyOn(useActivitiesHooks, "useCreateManualActivitySession").mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
      isError: false,
      error: null,
      reset: jest.fn(),
    } as unknown as ReturnType<typeof useActivitiesHooks.useCreateManualActivitySession>);

    const runner = createPageRunner(() => ActivitiesPage());
    let tree = runner.render();
    const initialHtml = renderToStaticMarkup(tree);

    // Restores existing in_progress session without calling startMutation automatically
    expect(startMutate).not.toHaveBeenCalled();
    expect(initialHtml).toContain("Active Sessions (1)");
    expect(initialHtml).toContain("Walking");

    // Clicking Start calls startMutation and handles success opening summary upon completion callback
    const startBtn = findInExpandedTree(
      tree,
      (el) => el.type === "button" && el.props["aria-label"] === "Start Walking"
    )[0];
    startBtn.props.onClick?.();
    expect(startMutate).toHaveBeenCalledWith(
      { activitySlug: "walking" },
      expect.any(Object)
    );

    const startCallCallbacks = startMutate.mock.calls[0][1] as {
      onSuccess: (s: ActivitySession) => void;
    };
    const newSession: ActivitySession = {
      ...IN_PROGRESS_SESSION,
      id: "live-new-2",
    };
    startCallCallbacks.onSuccess(newSession);
    expect(toast.success).toHaveBeenCalledWith("Started Walking");

    tree = runner.render();
    const liveDialog = findInExpandedTree(
      tree,
      (el) => typeof el.type === "function" && el.type.name === "LiveActivityDialog"
    )[0] as unknown as React.ReactElement<{
      onCompleted: (s: ActivitySession) => void;
    }>;

    expect(liveDialog).toBeDefined();

    // Simulate completion callback -> displays completion-summary-banner
    liveDialog.props.onCompleted({
      ...newSession,
      status: "completed",
      completedAt: new Date().toISOString(),
      durationSeconds: 1800,
      metrics: { distanceMeters: 2500 },
      derivedMetrics: { averagePaceSecondsPerKm: 720 },
    });

    tree = runner.render();
    const afterCompleteHtml = renderToStaticMarkup(tree);
    expect(afterCompleteHtml).toContain("Walking Saved");
    expect(afterCompleteHtml).toContain("2.50 km");
    expect(afterCompleteHtml).toContain("12:00 /km");

    // Clicking Log Past Activity opens ManualActivityLogModal
    const logPastBtn = findInExpandedTree(
      tree,
      (el) =>
        el.type === "button" &&
        typeof el.props.children === "string"
          ? false
          : el.type === "button" &&
            Array.isArray(el.props.children) &&
            el.props.children.includes("Log Past Activity")
    )[0];
    logPastBtn.props.onClick?.();
    tree = runner.render();
    const manualModal = findInExpandedTree(
      tree,
      (el) =>
        typeof el.type === "function" &&
        el.type.name === "ManualActivityLogModal"
    )[0];
    expect(manualModal).toBeDefined();
  });
});
