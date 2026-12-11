/**
 * When the stored access token should be treated as expired (epoch milliseconds).
 *
 * Source: the `exp` claim (seconds) of the validated ID token, which Entra issues for
 * one hour. It is never later than the access token's own expiry, so refreshing by it
 * can only be slightly early, never late. Fallback: `expires_in` from the token response.
 *
 * `devCapSeconds` (non-production only) shortens the lifetime so a refresh can be
 * watched in a minute instead of an hour.
 */
export function resolveAccessTokenExpiry({
  idTokenExp,
  expiresInSeconds,
  devCapSeconds,
  now = Date.now(),
}: {
  idTokenExp: unknown;
  expiresInSeconds: unknown;
  devCapSeconds?: number;
  now?: number;
}): number {
  let expiresAt: number;
  if (typeof idTokenExp === "number" && Number.isFinite(idTokenExp)) {
    expiresAt = idTokenExp * 1000;
  } else if (typeof expiresInSeconds === "number" && Number.isFinite(expiresInSeconds)) {
    expiresAt = now + expiresInSeconds * 1000;
  } else {
    // Nothing usable from Entra: treat the token as already expired so it is refreshed.
    expiresAt = now;
  }
  if (devCapSeconds !== undefined) expiresAt = Math.min(expiresAt, now + devCapSeconds * 1000);
  return expiresAt;
}
