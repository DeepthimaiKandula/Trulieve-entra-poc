import { API_BASE_URL } from "../../lib/config";

export type TaskStatus = "Not Started" | "In Progress" | "Done" | "Blocked";

export interface MondayClient {
  id: string;
  name: string;
  taskStatus: TaskStatus;
}

export const MONDAY_CLIENTS_URL = `${API_BASE_URL}/api/monday/clients`;

/** The backend could not keep the user signed in (session or refresh token ended). */
export class ReauthRequiredError extends Error {
  constructor() {
    super("reauth_required");
    this.name = "ReauthRequiredError";
  }
}

/**
 * Protected call. The browser sends the HttpOnly session cookie; the backend checks
 * the access token and refreshes it itself if needed, so React never handles tokens
 * and does not retry: a 401 means the user must sign in again.
 */
export async function fetchMondayClients(signal?: AbortSignal): Promise<MondayClient[]> {
  const response = await fetch(MONDAY_CLIENTS_URL, {
    credentials: "include",
    headers: { Accept: "application/json" },
    signal,
  });
  if (response.status === 401) throw new ReauthRequiredError();
  if (!response.ok) throw new Error(`Monday clients request failed (${response.status})`);

  const body = (await response.json()) as { clients?: MondayClient[] };
  if (!Array.isArray(body.clients)) throw new Error("Unexpected Monday clients response");
  return body.clients;
}
