import { Router } from "express";
import { readCookie } from "../../shared/cookies.js";
import { clearSessionCookie, SESSION_COOKIE } from "./sessionCookie.js";
import type { SessionStore } from "./sessionStore.js";

interface SessionRoutesOptions {
  sessions: SessionStore;
  isProduction: boolean;
}

/**
 * GET /api/session: tells React whether the browser is signed in.
 *   { authenticated: false }
 *   { authenticated: true, user: { name, username? } }
 * Only safe display fields are returned: never tokens, ids from Entra, or the session id.
 */
export function createSessionRouter({ sessions, isProduction }: SessionRoutesOptions): Router {
  const router = Router();

  router.get("/session", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const sessionId = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (!sessionId) {
      res.json({ authenticated: false });
      return;
    }

    try {
      const session = await sessions.get(sessionId);
      if (!session) {
        // Expired or unknown: drop the stale cookie so the browser stops sending it.
        clearSessionCookie(res, isProduction);
        res.json({ authenticated: false });
        return;
      }

      const { name, username } = session.user;
      res.json({
        authenticated: true,
        user: { name: name ?? username ?? "Signed-in user", username },
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          event: "session.lookup_failed",
          requestId: req.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        }),
      );
      res.status(503).json({ error: "session_unavailable" });
    }
  });

  return router;
}
