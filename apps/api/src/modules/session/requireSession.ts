import type { RequestHandler } from "express";
import { readCookie } from "../../shared/cookies.js";
import { clearSessionCookie, SESSION_COOKIE } from "./sessionCookie.js";
import type { SessionStore } from "./sessionStore.js";

/** Set by requireSession for the handlers after it. */
export interface SessionLocals {
  sessionId: string;
}

/**
 * Guards a route: the browser must hold a valid session cookie.
 * Otherwise answers 401 `{ error: "reauth_required" }`, which tells React to go to login.
 */
export function requireSession(sessions: SessionStore, isProduction: boolean): RequestHandler {
  return async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    const sessionId = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (!sessionId) {
      res.status(401).json({ error: "reauth_required" });
      return;
    }

    try {
      const session = await sessions.get(sessionId);
      if (!session) {
        // Expired or unknown: drop the stale cookie so the browser stops sending it.
        clearSessionCookie(res, isProduction);
        res.status(401).json({ error: "reauth_required" });
        return;
      }
      (res.locals as SessionLocals).sessionId = sessionId;
      next();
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
  };
}
