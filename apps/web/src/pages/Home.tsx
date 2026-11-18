import { useEffect, useState } from "react";
import { AuthenticatedTemplate, UnauthenticatedTemplate, useMsal } from "@azure/msal-react";
import type { TokenStatus } from "../auth/useTokenRefresh";

type Props = { tokenStatus: TokenStatus };

/**
 * Home page.
 * Signed out: short explanation.
 * Signed in : user details from the ID token, plus the live state of the
 *             access token (expiry countdown, renewals) to show rotation working.
 */
export default function Home({ tokenStatus }: Props) {
  return (
    <>
      <UnauthenticatedTemplate>
        <h1>Welcome</h1>
        <p>This sample signs you in with Microsoft Entra ID and calls a NestJS API that verifies your access token.</p>
        <p className="muted">Click <b>Sign in</b> to start.</p>
      </UnauthenticatedTemplate>

      <AuthenticatedTemplate>
        <UserDetails />
        <TokenPanel status={tokenStatus} />
      </AuthenticatedTemplate>
    </>
  );
}

/**
 * Claims from the ID token, decoded by MSAL in the browser. Good for display,
 * but the browser could tamper with them, so the API never relies on these.
 * Compare with "My profile (API)", which shows what the backend verified.
 */
function UserDetails() {
  const { instance } = useMsal();
  const account = instance.getActiveAccount();
  if (!account) return null;

  const claims = account.idTokenClaims ?? {};
  const rows: [string, string | undefined][] = [
    ["Name", account.name],
    ["Username / email", account.username],
    ["Object ID (oid)", claims.oid],
    ["Tenant ID (tid)", account.tenantId],
    ["Signed in at", claims.iat ? new Date(claims.iat * 1000).toLocaleString() : undefined],
  ];

  return (
    <section className="card">
      <h2>Your details <span className="muted">(from the ID token)</span></h2>
      <table className="kv">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}><th>{label}</th><td>{value ?? "-"}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function TokenPanel({ status }: { status: TokenStatus }) {
  const now = useNow();
  const secondsLeft = status.expiresOn ? Math.max(0, Math.round((status.expiresOn.getTime() - now) / 1000)) : null;

  return (
    <section className="card">
      <h2>Access token</h2>
      <table className="kv">
        <tbody>
          <tr><th>Expires at</th><td>{status.expiresOn?.toLocaleTimeString() ?? "-"}</td></tr>
          <tr><th>Time left</th><td>{secondsLeft === null ? "-" : formatDuration(secondsLeft)}</td></tr>
          <tr><th>Auto-renew</th><td>about 5 minutes before expiry</td></tr>
          <tr><th>Last renewed</th><td>{status.lastRenewedAt?.toLocaleTimeString() ?? "-"}</td></tr>
          <tr><th>New tokens from Entra (this tab)</th><td>{status.renewCount}</td></tr>
        </tbody>
      </table>
      {status.error && <p className="error">{status.error}</p>}
      <button onClick={status.refreshNow} disabled={status.refreshing}>
        {status.refreshing ? "Renewing..." : "Renew token now"}
      </button>
      <p className="muted small">
        Each renewal uses the refresh token to get a new access token and a new refresh token (rotation).
        The refresh token stops working 24 hours after sign-in; after that you are sent to Microsoft once to sign in again.
      </p>
    </section>
  );
}

/** Current time, updated every second (for the countdown). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

function formatDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}
