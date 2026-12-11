import { Router, type CookieOptions } from "express";
import { rateLimit } from "express-rate-limit";
import { CallbackError, type AuthService } from "./auth.service.js";
import { describeCallbackParams } from "./callbackLog.js";
import { readCookie } from "../../shared/cookies.js";
import { clearSessionCookie, SESSION_COOKIE, setSessionCookie } from "../session/sessionCookie.js";
import type { SessionStore } from "../session/sessionStore.js";

export const LOGIN_TRANSACTION_COOKIE = "cs_login_tx";
/** Where the browser lands (on the React app) after a successful callback. */
export const POST_LOGIN_PATH = "/dashboard";
const TRANSACTION_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;

interface AuthRoutesOptions {
  authService: AuthService;
  sessions: SessionStore;
  sessionTtlMs: number;
  isProduction: boolean;
  webOrigin: string;
  /** Local debugging only: log full callback values instead of masked ones. */
  logCallbackFull: boolean;
}

export function createAuthRouter({
  authService,
  sessions,
  sessionTtlMs,
  isProduction,
  webOrigin,
  logCallbackFull,
}: AuthRoutesOptions): Router {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.redirect(302, `${webOrigin}/?error=too_many_attempts`);
    },
  });

  // Lax is required: the cookie must come back on the top-level GET from Entra.
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/auth",
    maxAge: TRANSACTION_COOKIE_MAX_AGE_MS,
  };

  // GET /auth/login: start the OIDC flow. Reached by browser navigation, not fetch().
  router.get("/login", loginLimiter, async (req, res) => {
    try {
      const { authorizationUrl, transactionId } = await authService.startLogin();
      res.cookie(LOGIN_TRANSACTION_COOKIE, transactionId, cookieOptions);
      res.setHeader("Cache-Control", "no-store");
      res.redirect(302, authorizationUrl);
    } catch (error) {
      // Never forward provider or internal error details to the browser or logs.
      console.error(
        JSON.stringify({
          level: "error",
          event: "auth.login.failed",
          requestId: req.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        }),
      );
      res.redirect(302, `${webOrigin}/?error=login_unavailable`);
    }
  });

  // GET /auth/callback: Entra redirects the browser here with ?code=...&state=... (or ?error=...).
  // Flow: check state -> exchange code -> validate ID token -> (session + cookie: next) -> redirect to React.
  router.get("/callback", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const transactionId = readCookie(req.headers.cookie, LOGIN_TRANSACTION_COOKIE);

    console.log(
      JSON.stringify({
        level: "info",
        event: "auth.callback.received",
        requestId: req.id,
        loginCookiePresent: transactionId !== undefined,
        params: describeCallbackParams(req.query, { full: logCallbackFull }),
      }),
    );

    // The login transaction is single use: always drop its cookie, success or failure.
    res.clearCookie(LOGIN_TRANSACTION_COOKIE, { ...cookieOptions, maxAge: undefined });

    try {
      // Steps 1-3 (check state, exchange code, validate ID token) run in the service.
      const rawQuery = req.originalUrl.split("?")[1] ?? "";
      const { identity, refreshToken, accessToken, accessTokenExpiresAt } =
        await authService.completeLogin({ transactionId, rawQuery });

      console.log(
        JSON.stringify({
          level: "info",
          event: "auth.callback.token_exchange_ok",
          requestId: req.id,
          idTokenValidated: true,
          hasName: identity.name !== undefined,
        }),
      );

      // ── Step 4: Create the server-side session ───────────────────────────
      // A brand-new random id is issued on every login (session id rotation). If
      // the browser still held an old session, end it so it cannot be reused.
      let sessionId: string;
      try {
        const previousSessionId = readCookie(req.headers.cookie, SESSION_COOKIE);
        if (previousSessionId) await sessions.destroy(previousSessionId);
        sessionId = await sessions.create({
          user: identity,
          refreshToken,
          accessToken,
          accessTokenExpiresAt,
        });
      } catch (sessionError) {
        throw new CallbackError(
          "session_failed",
          sessionError instanceof Error ? sessionError.name : "UnknownError",
        );
      }

      // ── Step 5: Set-Cookie: session ──────────────────────────────────────
      setSessionCookie(res, sessionId, { isProduction, ttlMs: sessionTtlMs });

      // ── Step 6: Redirect back to React ───────────────────────────────────
      res.redirect(302, `${webOrigin}${POST_LOGIN_PATH}`);
    } catch (error) {
      const code = error instanceof CallbackError ? error.code : "token_exchange_failed";
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "auth.callback.failed",
          requestId: req.id,
          code,
          detail: error instanceof CallbackError ? error.detail : undefined,
        }),
      );
      res.redirect(302, `${webOrigin}/?error=${code}`);
    }
  });

  // POST /auth/logout: end the server-side session and clear its cookie.
  // CSRF guard: a cookie-authenticated POST must come from our own frontend origin.
  router.post("/logout", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.origin !== webOrigin) {
      res.status(403).json({ error: "forbidden" });
      return;
    }

    const sessionId = readCookie(req.headers.cookie, SESSION_COOKIE);
    // Clear the cookie even if the server-side delete fails below.
    clearSessionCookie(res, isProduction);
    try {
      if (sessionId) await sessions.destroy(sessionId);
      res.status(204).end();
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          event: "auth.logout.failed",
          requestId: req.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        }),
      );
      res.status(503).json({ error: "logout_unavailable" });
    }
  });

  return router;
}
