import type { CookieOptions, Response } from "express";

export const SESSION_COOKIE = "cs_session";

/**
 * The application session cookie: a random id only, never tokens or user data.
 * Lax lets it ride along on normal navigations and same-site fetch() calls.
 */
function sessionCookieOptions(isProduction: boolean): CookieOptions {
  return { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/" };
}

export function setSessionCookie(
  res: Response,
  id: string,
  { isProduction, ttlMs }: { isProduction: boolean; ttlMs: number },
): void {
  res.cookie(SESSION_COOKIE, id, { ...sessionCookieOptions(isProduction), maxAge: ttlMs });
}

export function clearSessionCookie(res: Response, isProduction: boolean): void {
  // Attributes (path, secure, sameSite) must match the ones used when it was set.
  res.clearCookie(SESSION_COOKIE, sessionCookieOptions(isProduction));
}
