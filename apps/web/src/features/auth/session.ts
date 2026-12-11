import { API_BASE_URL } from "../../lib/config";

/** Safe user info returned by the backend. Never contains tokens. */
export interface SessionUser {
  name: string;
  username?: string;
}

export type SessionResponse =
  | { authenticated: false }
  | { authenticated: true; user: SessionUser };

export const SESSION_URL = `${API_BASE_URL}/api/session`;
export const LOGOUT_URL = `${API_BASE_URL}/auth/logout`;

/**
 * Ends the server-side session. A fetch() POST (not navigation): the browser sends the
 * HttpOnly cookie and its Origin header, which the backend checks as a CSRF guard.
 */
export async function logout(): Promise<void> {
  const response = await fetch(LOGOUT_URL, { method: "POST", credentials: "include" });
  if (!response.ok) throw new Error(`Logout failed (${response.status})`);
}

/**
 * Asks the backend who is signed in. The HttpOnly session cookie is sent by the
 * browser (`credentials: "include"`); React never sees or stores it.
 */
export async function fetchSession(signal?: AbortSignal): Promise<SessionResponse> {
  const response = await fetch(SESSION_URL, {
    credentials: "include",
    headers: { Accept: "application/json" },
    signal,
  });
  if (response.status === 401) return { authenticated: false };
  if (!response.ok) throw new Error(`Session request failed (${response.status})`);

  const body = (await response.json()) as Partial<SessionResponse>;
  if (body.authenticated === true && body.user && typeof body.user.name === "string") {
    return { authenticated: true, user: { name: body.user.name, username: body.user.username } };
  }
  return { authenticated: false };
}
