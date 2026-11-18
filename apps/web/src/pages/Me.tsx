import { useCallback, useEffect, useState } from "react";
import { useIsAuthenticated, useMsal } from "@azure/msal-react";
import { InteractionStatus } from "@azure/msal-browser";
import type { MeResponse } from "@repo/shared";
import { useApi, type ApiResult } from "../auth/useApi";
import SignInNotice from "./SignInNotice";

/**
 * Calls GET /api/me. The API verifies the access token and returns the user
 * built ONLY from the verified claims, so this is "who the backend thinks you are".
 */
export default function Me() {
  const isAuthenticated = useIsAuthenticated();
  const { inProgress } = useMsal();
  const { callApi } = useApi();
  const [result, setResult] = useState<ApiResult<MeResponse> | null>(null);

  const load = useCallback(async () => {
    setResult(null);
    setResult(await callApi<MeResponse>("/api/me"));
  }, [callApi]);

  // Wait until MSAL is idle (e.g. not still finishing a redirect) before calling.
  useEffect(() => {
    if (isAuthenticated && inProgress === InteractionStatus.None) void load();
  }, [isAuthenticated, inProgress, load]);

  if (!isAuthenticated) return <SignInNotice />;

  return (
    <section className="card">
      <h2>My profile <span className="muted">(verified by the API)</span></h2>
      {!result && <p className="muted">Loading...</p>}
      {result?.kind === "ok" && <MeDetails me={result.data} />}
      {result?.kind === "redirecting" && <p className="muted">Your session expired. Redirecting to Microsoft...</p>}
      {result && result.kind !== "ok" && result.kind !== "redirecting" && <p className="error">{result.message}</p>}
      <button onClick={() => void load()} disabled={!result}>Reload</button>
    </section>
  );
}

function MeDetails({ me }: { me: MeResponse }) {
  const time = (unixSeconds?: number) => (unixSeconds ? new Date(unixSeconds * 1000).toLocaleTimeString() : "-");
  const rows: [string, string][] = [
    ["Name", me.name ?? "-"],
    ["Username", me.username ?? "-"],
    ["Object ID (oid)", me.oid],
    ["Tenant ID", me.tenantId],
    ["App roles", me.roles.length ? me.roles.join(", ") : "(none)"],
    ["Sign-in method", me.authMethod],
    ["Token scopes", me.token?.scopes.join(" ") ?? "-"],
    ["Token issued", time(me.token?.issuedAt)],
    ["Token expires", time(me.token?.expiresAt)],
  ];

  return (
    <>
      <table className="kv">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}><th>{label}</th><td>{value}</td></tr>
          ))}
        </tbody>
      </table>
      <details>
        <summary>Raw JSON</summary>
        <pre>{JSON.stringify(me, null, 2)}</pre>
      </details>
    </>
  );
}
