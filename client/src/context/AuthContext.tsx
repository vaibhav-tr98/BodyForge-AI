import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import axios from "axios";
import type { User } from "../types";
import { loginUser, registerUser } from "../services/auth.service";
import { getProfile } from "../services/user.service";
import { registerUnauthorizedHandler } from "../services/api";
import { queryClient } from "../lib/queryClient";
import { clearBodyForgeCache } from "../lib/queryPersister";
import {
  getNutritionOutboxSnapshot,
  prepareNutritionOutboxAccountTransition,
  setNutritionSyncUserId,
} from "../lib/nutritionOutbox";

// ── Context shape ───────────────────────────────────────────────────────────────

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

// ── Provider ────────────────────────────────────────────────────────────────────

const TOKEN_KEY = "token";
const LAST_VERIFIED_USER_ID_KEY = "bodyforge:last-verified-user-id";

function getLastVerifiedUserId(): string | null {
  if (typeof localStorage === "undefined") return null;
  const raw = localStorage.getItem(LAST_VERIFIED_USER_ID_KEY);
  return raw && raw.trim() ? raw.trim() : null;
}

function shouldInvalidateSessionOnError(error: unknown): boolean {
  if (axios.isAxiosError(error) && error.response) {
    const status = error.response.status;
    return status === 401 || status === 403 || status === 404;
  }
  return false;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [hasValidTokenFallback, setHasValidTokenFallback] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(() =>
    Boolean(typeof localStorage !== "undefined" && localStorage.getItem(TOKEN_KEY))
  );
  const currentUserIdRef = useRef<string | null>(null);

  const syncUser = useCallback(async (nextUser: User | null) => {
    currentUserIdRef.current = nextUser?.id ?? null;
    if (typeof localStorage !== "undefined") {
      if (nextUser?.id) {
        localStorage.setItem(LAST_VERIFIED_USER_ID_KEY, nextUser.id);
      } else {
        localStorage.removeItem(LAST_VERIFIED_USER_ID_KEY);
      }
    }
    setUser(nextUser);
    const { setSyncUserId } = await import("../lib/syncQueue");
    setSyncUserId(nextUser?.id ?? null);
    await setNutritionSyncUserId(nextUser?.id ?? null, { canSync: Boolean(nextUser?.id) }).catch(
      () => undefined
    );
  }, []);

  const clearAuth = useCallback(async () => {
    // Synchronously bump sessionEpoch, pause sync, abort in-flight User A requests, and wait
    // for settlement BEFORE clearing the token so no request races across account state.
    await prepareNutritionOutboxAccountTransition().catch(() => undefined);
    const prevUserId = currentUserIdRef.current;
    currentUserIdRef.current = null;
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(LAST_VERIFIED_USER_ID_KEY);
    }
    setUser(null);
    setHasValidTokenFallback(false);
    queryClient.clear();
    await clearBodyForgeCache().catch(() => undefined);
    const { clearUserQueue, setSyncUserId } = await import("../lib/syncQueue");
    if (prevUserId) {
      await clearUserQueue(prevUserId).catch(() => undefined);
    }
    setSyncUserId(null);
  }, []);

  const resetCacheForNewSession = useCallback(async () => {
    queryClient.clear();
    await clearBodyForgeCache().catch(() => undefined);
  }, []);

  const storeToken = (token: string) => {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(TOKEN_KEY, token);
    }
  };

  // ── public API ──────────────────────────────────────────────────────────────

  const logout = useCallback(() => {
    void clearAuth();
  }, [clearAuth]);

  const refreshUser = useCallback(async () => {
    try {
      const userData = await getProfile();
      setHasValidTokenFallback(false);
      await syncUser(userData);
    } catch (error: unknown) {
      if (shouldInvalidateSessionOnError(error)) {
        await clearAuth();
      }
    }
  }, [clearAuth, syncUser]);

  const restorePreviousNutritionSyncIfUnchanged = useCallback(
    async (
      prevUserId: string | null,
      prevToken: string | null,
      prevCanSync: boolean,
      prevAuthRequired: boolean
    ) => {
      if (!prevUserId || !prevToken) return;
      const activeToken =
        typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
      if (currentUserIdRef.current !== prevUserId || activeToken !== prevToken) {
        return;
      }
      await setNutritionSyncUserId(prevUserId, {
        canSync: prevCanSync,
        ...(prevAuthRequired ? { authRequired: true } : {}),
      }).catch(() => undefined);
      const stillUnchangedToken =
        typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
      if (
        currentUserIdRef.current === prevUserId &&
        stillUnchangedToken === prevToken &&
        typeof queryClient.invalidateQueries === "function"
      ) {
        await queryClient.invalidateQueries().catch(() => undefined);
      }
    },
    []
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const prevUserId = currentUserIdRef.current;
      const prevToken =
        typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
      const prevSnapshot = getNutritionOutboxSnapshot();
      const prevCanSync = prevSnapshot.userId === prevUserId ? prevSnapshot.canSync : false;
      const prevAuthRequired =
        prevSnapshot.userId === prevUserId ? prevSnapshot.authRequired : false;

      await prepareNutritionOutboxAccountTransition().catch(() => undefined);
      await resetCacheForNewSession();
      let userData: User;
      let token: string;
      try {
        ({ user: userData, token } = await loginUser(email, password));
      } catch (error) {
        await restorePreviousNutritionSyncIfUnchanged(
          prevUserId,
          prevToken,
          prevCanSync,
          prevAuthRequired
        );
        throw error;
      }
      // Ensure no outbox flush started while loginUser() awaited the network before replacing JWT.
      await prepareNutritionOutboxAccountTransition().catch(() => undefined);
      storeToken(token);
      setHasValidTokenFallback(false);
      await syncUser(userData);
    },
    [resetCacheForNewSession, restorePreviousNutritionSyncIfUnchanged, syncUser],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const prevUserId = currentUserIdRef.current;
      const prevToken =
        typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
      const prevSnapshot = getNutritionOutboxSnapshot();
      const prevCanSync = prevSnapshot.userId === prevUserId ? prevSnapshot.canSync : false;
      const prevAuthRequired =
        prevSnapshot.userId === prevUserId ? prevSnapshot.authRequired : false;

      await prepareNutritionOutboxAccountTransition().catch(() => undefined);
      await resetCacheForNewSession();
      let userData: User;
      let token: string;
      try {
        ({ user: userData, token } = await registerUser(
          name,
          email,
          password,
        ));
      } catch (error) {
        await restorePreviousNutritionSyncIfUnchanged(
          prevUserId,
          prevToken,
          prevCanSync,
          prevAuthRequired
        );
        throw error;
      }
      await prepareNutritionOutboxAccountTransition().catch(() => undefined);
      storeToken(token);
      setHasValidTokenFallback(false);
      await syncUser(userData);
    },
    [resetCacheForNewSession, restorePreviousNutritionSyncIfUnchanged, syncUser],
  );

  // Register global 401 handler so api interceptor triggers deterministic cache eviction
  useEffect(() => {
    registerUnauthorizedHandler(clearAuth);
    return () => registerUnauthorizedHandler(null);
  }, [clearAuth]);

  // ── validate stored token on mount ──────────────────────────────────────────

  useEffect(() => {
    let cancelled = false;
    const storedToken = typeof localStorage !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null;
    if (!storedToken) {
      queryClient.clear();
      clearBodyForgeCache().catch(() => undefined);
      import("../lib/syncQueue").then((m) => m.setSyncUserId(null)).catch(() => undefined);
      void setNutritionSyncUserId(null, { canSync: false }).catch(() => undefined);
      return;
    }

    getProfile()
      .then(async (userData) => {
        if (cancelled) return;
        setHasValidTokenFallback(false);
        await syncUser(userData);
      })
      .catch(async (error: unknown) => {
        if (cancelled) return;
        if (shouldInvalidateSessionOnError(error)) {
          await clearAuth();
        } else {
          // Only retain offline token session when unreachable/transient server error.
          // Hydrate nutrition outbox/cache in read-only/queued mode (canSync: false) until verified online.
          setHasValidTokenFallback(true);
          const lastUserId = getLastVerifiedUserId();
          if (lastUserId) {
            await setNutritionSyncUserId(lastUserId, { canSync: false }).catch(() => undefined);
          }
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clearAuth, syncUser]);

  // ── render ──────────────────────────────────────────────────────────────────

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user) || hasValidTokenFallback,
        isLoading,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// ── Hook ────────────────────────────────────────────────────────────────────────

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
