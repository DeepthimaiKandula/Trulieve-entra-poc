import {
  InteractionRequiredAuthError,
  InteractionStatus,
  type AuthenticationResult,
  type IPublicClientApplication,
} from "@azure/msal-browser";
import { apiScopes } from "./authConfig";

/**
 * Getting an access token for our API, and what happens when it expires.
 *
 * We never store tokens ourselves. MSAL keeps them in its cache, and
 * `acquireTokenSilent` always gives us a usable one:
 *   - Access token still valid  -> returned from the cache (no network call).
 *   - Access token expired      -> MSAL sends the REFRESH token to Entra and gets
 *                                  a new access token AND a new refresh token
 *                                  (refresh token rotation). MSAL replaces the
 *                                  old refresh token in the cache for us.
 *   - Refresh token expired     -> MSAL tries a hidden iframe using the
 *     (24h max for SPAs)           user's Microsoft session cookie.
 *   - Nothing works             -> throws InteractionRequiredAuthError. The user
 *                                  must go through the login page again
 *                                  (see redirectForToken below).
 *
 * `forceRefresh: true` skips the cache and goes straight to the refresh-token
 * step. We use it (a) shortly before expiry and (b) after the API answered 401.
 */
export async function acquireApiToken(
  instance: IPublicClientApplication,
  forceRefresh = false,
): Promise<AuthenticationResult> {
  const account = instance.getActiveAccount();
  if (!account) {
    throw new Error("No signed-in account. Please sign in first.");
  }
  return instance.acquireTokenSilent({ scopes: apiScopes, account, forceRefresh });
}

/** True when silent renewal is impossible and the user must sign in again. */
export function isInteractionRequired(error: unknown): boolean {
  return error instanceof InteractionRequiredAuthError;
}

/**
 * Last resort when silent renewal failed (refresh token expired or revoked,
 * password changed, MFA/consent required): send the user to Microsoft to get
 * new tokens. If the Microsoft session is still alive this is a quick bounce
 * without a password prompt.
 *
 * Only one interaction may run at a time, so we skip it if MSAL is already busy
 * (otherwise MSAL throws "interaction_in_progress").
 */
export async function redirectForToken(
  instance: IPublicClientApplication,
  inProgress: InteractionStatus,
): Promise<void> {
  if (inProgress !== InteractionStatus.None) return;
  await instance.acquireTokenRedirect({
    scopes: apiScopes,
    account: instance.getActiveAccount() ?? undefined,
  });
}

/** Short readable text for an MSAL or network error (MSAL v5 messages are just doc links). */
export function describeAuthError(error: unknown): string {
  if (error && typeof error === "object" && "errorCode" in error) {
    return `Authentication error: ${String((error as { errorCode: unknown }).errorCode)}`;
  }
  return error instanceof Error ? error.message : String(error);
}
