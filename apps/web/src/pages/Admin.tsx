import { useEffect, useState } from "react";
import { useIsAuthenticated, useMsal } from "@azure/msal-react";
import { InteractionStatus } from "@azure/msal-browser";
import type { AdminResponse } from "@repo/shared";
import { useApi, type ApiResult } from "../auth/useApi";
import SignInNotice from "./SignInNotice";

/**
 * Calls GET /api/admin, which needs the "Admin" app role.
 * Users without the role get 403, shown as "You do not have access".
 */
export default function Admin() {
  const isAuthenticated = useIsAuthenticated();
  const { inProgress } = useMsal();
  const { callApi } = useApi();
  const [result, setResult] = useState<ApiResult<AdminResponse> | null>(null);

  useEffect(() => {
    if (isAuthenticated && inProgress === InteractionStatus.None) {
      void callApi<AdminResponse>("/api/admin").then(setResult);
    }
  }, [isAuthenticated, inProgress, callApi]);

  if (!isAuthenticated) return <SignInNotice />;

  return (
    <section className="card">
      <h2>Admin area</h2>
      {!result && <p className="muted">Loading...</p>}
      {result?.kind === "ok" && <p className="success">{result.data.message}</p>}
      {result?.kind === "forbidden" && (
        <p className="error">You do not have access. Ask an admin to assign you the "Admin" app role.</p>
      )}
      {result?.kind === "redirecting" && <p className="muted">Your session expired. Redirecting to Microsoft...</p>}
      {(result?.kind === "unauthorized" || result?.kind === "error") && <p className="error">{result.message}</p>}
    </section>
  );
}
