import { Router } from "express";
import { ReauthRequiredError, type TokenService } from "../auth/token.service.js";
import { clearSessionCookie } from "../session/sessionCookie.js";
import { requireSession, type SessionLocals } from "../session/requireSession.js";
import type { SessionStore } from "../session/sessionStore.js";

export type TaskStatus = "Not Started" | "In Progress" | "Done" | "Blocked";

export interface MondayClient {
  id: string;
  name: string;
  taskStatus: TaskStatus;
}

/** Dummy data standing in for a real Monday.com board. */
const DUMMY_CLIENTS: MondayClient[] = [
  { id: "1001", name: "Acme Corporation", taskStatus: "In Progress" },
  { id: "1002", name: "Globex Industries", taskStatus: "Done" },
  { id: "1003", name: "Initech Solutions", taskStatus: "Not Started" },
  { id: "1004", name: "Umbrella Health", taskStatus: "Blocked" },
  { id: "1005", name: "Stark Logistics", taskStatus: "In Progress" },
];

interface MondayRoutesOptions {
  sessions: SessionStore;
  tokens: TokenService;
  isProduction: boolean;
}

/**
 * GET /api/monday/clients: a protected call used to exercise token refresh.
 * 401 `{ error: "reauth_required" }` means the user has to sign in again.
 */
export function createMondayRouter({ sessions, tokens, isProduction }: MondayRoutesOptions): Router {
  const router = Router();

  router.get("/monday/clients", requireSession(sessions, isProduction), async (req, res) => {
    const { sessionId } = res.locals as SessionLocals;
    try {
      // Returns the stored token if it is still valid, otherwise refreshes it first.
      await tokens.getValidAccessToken(sessionId);

      // A real implementation would call Monday.com here with the access token.
      res.json({ clients: DUMMY_CLIENTS });
    } catch (error) {
      if (error instanceof ReauthRequiredError) {
        console.warn(
          JSON.stringify({
            level: "warn",
            event: "monday.reauth_required",
            requestId: req.id,
            reason: error.reason,
          }),
        );
        clearSessionCookie(res, isProduction);
        res.status(401).json({ error: "reauth_required" });
        return;
      }
      console.error(
        JSON.stringify({
          level: "error",
          event: "monday.clients_failed",
          requestId: req.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        }),
      );
      res.status(503).json({ error: "service_unavailable" });
    }
  });

  return router;
}
