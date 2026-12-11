/**
 * Maps the short error codes the backend puts in `/?error=...` to safe,
 * user-friendly messages. Unknown codes get a generic message, so raw server
 * or Microsoft error text is never rendered.
 */
const MESSAGES: Record<string, string> = {
  login_unavailable: "Microsoft sign-in is temporarily unavailable. Please try again in a moment.",
  too_many_attempts: "Too many sign-in attempts. Please wait a minute and try again.",
  login_expired: "Your sign-in attempt expired. Please start again.",
  state_mismatch: "We couldn't verify that sign-in request. Please try again.",
  access_denied: "Sign-in was cancelled or not permitted for this account.",
  provider_error: "Microsoft reported a problem during sign-in. Please try again.",
  token_exchange_failed: "We couldn't complete sign-in with Microsoft. Please try again.",
};

const GENERIC_MESSAGE = "We couldn't sign you in. Please try again.";

export function getAuthErrorMessage(search: string): string | null {
  const code = new URLSearchParams(search).get("error");
  if (!code) return null;
  return MESSAGES[code] ?? GENERIC_MESSAGE;
}
