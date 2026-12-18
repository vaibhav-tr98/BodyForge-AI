import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { shouldRetryQuery } from "../lib/queryRetry";
import {
  buildActivityQueryKey,
  getActivities,
} from "../services/activity.service";
import {
  ACTIVITY_SESSION_QUERY_KEYS,
  abandonActivitySession,
  completeActivitySession,
  createManualActivitySession,
  getActivitySessionById,
  getActivitySessions,
  getInProgressActivitySessions,
  startActivitySession,
} from "../services/activitySession.service";
import type {
  AbandonActivitySessionRequest,
  ActivityCatalogueFilters,
  ActivitySession,
  ActivitySessionHistoryFilters,
  CompleteActivitySessionRequest,
  CreateManualActivitySessionRequest,
  PaginatedActivities,
  PaginatedActivitySessions,
  StartActivitySessionRequest,
} from "../types/activity";

export function useActivityCatalog(
  filters: ActivityCatalogueFilters = {},
  enabled: boolean = true
) {
  return useQuery<PaginatedActivities, Error>({
    queryKey: buildActivityQueryKey(filters),
    queryFn: () => getActivities(filters),
    staleTime: 10 * 60 * 1000,
    retry: shouldRetryQuery,
    enabled,
  });
}

export function useInProgressActivitySessions() {
  return useQuery<PaginatedActivitySessions, Error>({
    queryKey: ACTIVITY_SESSION_QUERY_KEYS.inProgress(),
    queryFn: getInProgressActivitySessions,
    staleTime: 30 * 1000,
    retry: shouldRetryQuery,
  });
}

export function useActivitySessionHistory(
  filters: ActivitySessionHistoryFilters = {}
) {
  return useQuery<PaginatedActivitySessions, Error>({
    queryKey: ACTIVITY_SESSION_QUERY_KEYS.history(filters),
    queryFn: () => getActivitySessions(filters),
    staleTime: 60 * 1000,
    retry: shouldRetryQuery,
    placeholderData: (prev) => prev,
  });
}

export function useActivitySessionDetail(sessionId: string | null) {
  return useQuery<ActivitySession, Error>({
    queryKey: ACTIVITY_SESSION_QUERY_KEYS.detail(sessionId ?? ""),
    queryFn: () => getActivitySessionById(sessionId!),
    enabled: Boolean(sessionId),
    staleTime: 60 * 1000,
    retry: shouldRetryQuery,
  });
}

export function useStartActivitySession() {
  const queryClient = useQueryClient();

  return useMutation<ActivitySession, Error, StartActivitySessionRequest>({
    mutationFn: (payload) => startActivitySession(payload),
    onSuccess: (session) => {
      queryClient.setQueryData(
        ACTIVITY_SESSION_QUERY_KEYS.detail(session.id),
        session
      );
      queryClient.invalidateQueries({
        queryKey: ACTIVITY_SESSION_QUERY_KEYS.all,
      });
    },
  });
}

export function useCompleteActivitySession() {
  const queryClient = useQueryClient();

  return useMutation<
    ActivitySession,
    Error,
    { id: string; payload?: CompleteActivitySessionRequest }
  >({
    mutationFn: ({ id, payload }) => completeActivitySession(id, payload),
    onSuccess: (session) => {
      queryClient.setQueryData(
        ACTIVITY_SESSION_QUERY_KEYS.detail(session.id),
        session
      );
      queryClient.invalidateQueries({
        queryKey: ACTIVITY_SESSION_QUERY_KEYS.all,
      });
    },
  });
}

export function useAbandonActivitySession() {
  const queryClient = useQueryClient();

  return useMutation<
    ActivitySession,
    Error,
    { id: string; payload?: AbandonActivitySessionRequest }
  >({
    mutationFn: ({ id, payload }) => abandonActivitySession(id, payload),
    onSuccess: (session) => {
      queryClient.setQueryData(
        ACTIVITY_SESSION_QUERY_KEYS.detail(session.id),
        session
      );
      queryClient.invalidateQueries({
        queryKey: ACTIVITY_SESSION_QUERY_KEYS.all,
      });
    },
  });
}

export function useCreateManualActivitySession() {
  const queryClient = useQueryClient();

  return useMutation<ActivitySession, Error, CreateManualActivitySessionRequest>({
    mutationFn: (payload) => createManualActivitySession(payload),
    onSuccess: (session) => {
      queryClient.setQueryData(
        ACTIVITY_SESSION_QUERY_KEYS.detail(session.id),
        session
      );
      queryClient.invalidateQueries({
        queryKey: ACTIVITY_SESSION_QUERY_KEYS.all,
      });
    },
  });
}
