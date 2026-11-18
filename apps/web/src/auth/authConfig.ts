import type { Configuration, RedirectRequest } from "@azure/msal-browser";

/**
 * MSAL configuration for the React SPA.
 *
 * How sign-in works (Authorization Code flow + PKCE, redirect only):
 *   1. "Sign in" sends the browser to Microsoft's login page.
 *   2. Microsoft sends the browser back to /redirect.html with a one-time code.
 *   3. MSAL swaps the code for three tokens and keeps them in sessionStorage:
 *        - ID token      : who the user is (shown in the UI).
 *        - Access token  : sent to our API as "Bearer". Lives about 1 hour.
 *        - Refresh token : used by MSAL to get new access tokens silently.
 *                          For SPAs it lives at most 24 hours.
 */

const env = {
  tenantId: import.meta.env.VITE_ENTRA_TENANT_ID?.trim() ?? "",
  spaClientId: import.meta.env.VITE_ENTRA_SPA_CLIENT_ID?.trim() ?? "",
  apiClientId: import.meta.env.VITE_ENTRA_API_CLIENT_ID?.trim() ?? "",
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL?.trim() || "http://localhost:3000").replace(/\/$/, ""),
};

/** Names of required variables that are empty. main.tsx shows them instead of the app. */
export const missingEnvVars: string[] = [
  ["VITE_ENTRA_TENANT_ID", env.tenantId],
  ["VITE_ENTRA_SPA_CLIENT_ID", env.spaClientId],
  ["VITE_ENTRA_API_CLIENT_ID", env.apiClientId],
].flatMap(([name, value]) => (value ? [] : [name]));

export const API_BASE_URL = env.apiBaseUrl;

export const msalConfig: Configuration = {
  auth: {
    clientId: env.spaClientId,
    // Our tenant only (single-tenant app). Never "common" for a workforce app.
    authority: `https://login.microsoftonline.com/${env.tenantId}`,
    // MSAL v5 needs a dedicated "redirect bridge" page (see redirect.html).
    // This exact URL must be registered under "Single-page application".
    redirectUri: `${window.location.origin}/redirect.html`,
    // Where Microsoft sends the user after sign-out. Register this URL too.
    postLogoutRedirectUri: window.location.origin,
  },
  cache: {
    // Tokens are cleared when the tab closes and are not shared between tabs.
    cacheLocation: "sessionStorage",
  },
};

/**
 * The permission our API exposes. Asking for it gives us an access token whose
 * `aud` is our API (not Microsoft Graph), which is what the API checks.
 */
export const apiScopes = [`api://${env.apiClientId}/access_as_user`];

/** Used by "Sign in". Requesting the API scope up front means consent happens once, at login. */
export const loginRequest: RedirectRequest = { scopes: apiScopes };

/**
 * Proactive refresh: get a new access token this long BEFORE the current one
 * expires, so an API call never goes out with a token that dies mid-flight.
 */
export const TOKEN_REFRESH_SKEW_MS = 5 * 60 * 1000;
