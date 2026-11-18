import { useCallback, useEffect, useRef } from "react";
import { useMsal } from "@azure/msal-react";
import type { ApiErrorBody } from "@repo/shared";
import { API_BASE_URL } from "./authConfig";
import { acquireApiToken, describeAuthError, isInteractionRequired, redirectForToken } from "./tokens";

/** Every API call ends in exactly one of these outcomes. Pages switch on `kind`. */
export type ApiResult<T> =
  | { kind: "ok"; data: T }
  /** 401 even after a fresh token: the API does not accept our tokens (config problem). */
  | { kind: "unauthorized"; message: string }
  /** 403: signed in correctly, but the user lacks the role. Never retried. */
  | { kind: "forbidden"; message: string }
  /** Silent renewal failed; the browser is being sent to Microsoft to sign in again. */
  | { kind: "redirecting" }
  | { kind: "error"; message: string };

/**
 * Hook that calls our API with a valid access token.
 *
 * Flow for each call:
 *   1. Get a token silently (cached, or renewed with the refresh token).
 *   2. Send it as "Authorization: Bearer <token>".
 *   3. On 401: the API rejected the token (e.g. it expired a second ago, or was
 *      revoked). Force a brand-new token and retry ONCE. Retrying more could
 *      loop forever if the problem is configuration.
 *   4. On 403: return "forbidden" immediately. A new token has the same roles,
 *      so retrying is pointless.
 */
export function useApi() {
  const { instance, inProgress } = useMsal();

  // Read the latest interaction status inside callbacks without re-creating them.
  const inProgressRef = useRef(inProgress);
  useEffect(() => {
    inProgressRef.current = inProgress;
  }, [inProgress]);

  const callApi = useCallback(
    async <T>(path: string): Promise<ApiResult<T>> => {
      // Gets a token, or tells us how getting one failed.
      const getToken = async (forceRefresh: boolean): Promise<string | ApiResult<T>> => {
        try {
          return (await acquireApiToken(instance, forceRefresh)).accessToken;
        } catch (error) {
          if (isInteractionRequired(error)) {
            await redirectForToken(instance, inProgressRef.current);
            return { kind: "redirecting" };
          }
          return { kind: "error", message: describeAuthError(error) };
        }
      };

      const send = (token: string) =>
        fetch(`${API_BASE_URL}${path}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

      try {
        let token = await getToken(false);
        if (typeof token !== "string") return token;

        let response = await send(token);

        if (response.status === 401) {
          console.info(`[api] 401 on ${path} (${await readError(response)}). Forcing token refresh and retrying once.`);
          token = await getToken(true);
          if (typeof token !== "string") return token;
          response = await send(token);
        }

        if (response.ok) {
          return { kind: "ok", data: (await response.json()) as T };
        }
        if (response.status === 401) {
          return { kind: "unauthorized", message: await readError(response) };
        }
        if (response.status === 403) {
          return { kind: "forbidden", message: await readError(response) };
        }
        return { kind: "error", message: `API returned ${response.status}: ${await readError(response)}` };
      } catch (error) {
        // fetch() only throws for network problems: API down, or blocked by CORS.
        return { kind: "error", message: `Could not reach the API at ${API_BASE_URL} (${describeAuthError(error)})` };
      }
    },
    [instance],
  );

  return { callApi };
}

/** Reads `{ error }` from an API error response, falling back to the status text. */
async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.clone().json()) as Partial<ApiErrorBody>;
    return body.error ?? response.statusText;
  } catch {
    return response.statusText;
  }
}
