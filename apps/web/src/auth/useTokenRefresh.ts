import { useCallback, useEffect, useRef, useState } from "react";
import { useIsAuthenticated, useMsal } from "@azure/msal-react";
import { EventType, InteractionStatus, type AuthenticationResult, type EventMessage } from "@azure/msal-browser";
import { TOKEN_REFRESH_SKEW_MS } from "./authConfig";
import { acquireApiToken, describeAuthError, isInteractionRequired, redirectForToken } from "./tokens";

/** What the UI shows about the current access token. */
export type TokenStatus = {
  /** When the current access token stops working. */
  expiresOn: Date | null;
  /** Last time a NEW token came from Entra (not from the cache). */
  lastRenewedAt: Date | null;
  /** How many new tokens were fetched from Entra in this tab (each one also rotated the refresh token). */
  renewCount: number;
  refreshing: boolean;
  error: string | null;
  /** Manually force a renewal now (demo button). */
  refreshNow: () => void;
};

/**
 * Keeps the access token fresh in the background while the user is signed in.
 *
 * Access tokens live about 1 hour. Waiting for a 401 works (useApi retries),
 * but it costs a failed request. Instead we renew PROACTIVELY:
 *   - A timer fires TOKEN_REFRESH_SKEW_MS (5 min) before expiry and forces a
 *     renewal. MSAL uses the refresh token, and Entra returns a new access
 *     token plus a new refresh token (rotation).
 *   - Browsers slow down timers in background tabs, so when the tab becomes
 *     visible again we check the expiry and renew if needed.
 *   - The SPA refresh token itself ends 24h after sign-in (fixed by Entra).
 *     Then silent renewal fails with InteractionRequiredAuthError and we send
 *     the user to Microsoft once (usually no password prompt if the Microsoft
 *     session is still alive).
 *
 * Call this hook ONCE (in App), so there is only one timer.
 */
export function useTokenRefresh(): TokenStatus {
  const { instance, inProgress } = useMsal();
  const isAuthenticated = useIsAuthenticated();

  const [expiresOn, setExpiresOn] = useState<Date | null>(null);
  const [lastRenewedAt, setLastRenewedAt] = useState<Date | null>(null);
  const [renewCount, setRenewCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Latest interaction status, readable inside timers without restarting them.
  const inProgressRef = useRef(inProgress);
  useEffect(() => {
    inProgressRef.current = inProgress;
  }, [inProgress]);

  /** Gets a token (forceRefresh = skip cache). The expiry is updated by the event listener below. */
  const refresh = useCallback(
    async (forceRefresh: boolean) => {
      setRefreshing(true);
      try {
        await acquireApiToken(instance, forceRefresh);
        setError(null);
      } catch (err) {
        if (isInteractionRequired(err)) {
          // Refresh token expired/revoked: only an interactive sign-in can help.
          await redirectForToken(instance, inProgressRef.current);
        } else {
          setError(describeAuthError(err));
        }
      } finally {
        setRefreshing(false);
      }
    },
    [instance],
  );

  /**
   * Single source of truth: MSAL emits ACQUIRE_TOKEN_SUCCESS whenever ANY code
   * (this hook, useApi's 401 retry, the login redirect) gets a token. We read
   * the new expiry from there. `fromCache: false` means it really came from
   * Entra, i.e. a renewal that also rotated the refresh token.
   */
  useEffect(() => {
    const callbackId = instance.addEventCallback((event: EventMessage) => {
      if (event.eventType !== EventType.ACQUIRE_TOKEN_SUCCESS || !event.payload) return;
      const result = event.payload as AuthenticationResult;
      if (!result.expiresOn) return;
      setExpiresOn(result.expiresOn);
      if (!result.fromCache) {
        setLastRenewedAt(new Date());
        setRenewCount((count) => count + 1);
      }
    });
    return () => {
      if (callbackId) instance.removeEventCallback(callbackId);
    };
  }, [instance]);

  // After sign-in / page reload: load the current token once to learn its expiry.
  useEffect(() => {
    if (isAuthenticated && inProgress === InteractionStatus.None && !expiresOn) {
      void refresh(false);
    }
    if (!isAuthenticated) {
      setExpiresOn(null);
      setLastRenewedAt(null);
      setRenewCount(0);
      setError(null);
    }
  }, [isAuthenticated, inProgress, expiresOn, refresh]);

  // Proactive renewal timer: fire 5 minutes before expiry.
  useEffect(() => {
    if (!isAuthenticated || !expiresOn) return;
    // At least 30s, so a very short-lived token can never cause a tight renew loop.
    const delay = Math.max(expiresOn.getTime() - Date.now() - TOKEN_REFRESH_SKEW_MS, 30_000);
    const timer = window.setTimeout(() => void refresh(true), delay);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, expiresOn, refresh]);

  // Background tabs may miss the timer; catch up when the tab is shown again.
  useEffect(() => {
    if (!isAuthenticated) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible" || !expiresOn) return;
      if (expiresOn.getTime() - Date.now() < TOKEN_REFRESH_SKEW_MS) void refresh(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [isAuthenticated, expiresOn, refresh]);

  const refreshNow = useCallback(() => void refresh(true), [refresh]);

  return { expiresOn, lastRenewedAt, renewCount, refreshing, error, refreshNow };
}
