import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { logout } from "../features/auth/session";
import { useSession } from "../features/auth/useSession";
import { useMondayClients } from "../features/monday/useMondayClients";

function initialsOf(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

export function DashboardPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const clients = useMondayClients(session.status === "authenticated");

  // The backend could not refresh the access token: the session is over, so sign in again.
  useEffect(() => {
    if (clients.status === "reauth") navigate("/", { replace: true });
  }, [clients.status, navigate]);

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setSignOutFailed(false);
    try {
      await logout();
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Sign out failed", error instanceof Error ? error.name : error);
      setSignOutFailed(true);
      setIsSigningOut(false);
    }
  };

  return (
    <main className="dashboard">
      <header className="dashboard-header">
        <h1>Trulieve Studio</h1>
        {session.status === "authenticated" && (
          <button
            type="button"
            className="signout-button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            aria-busy={isSigningOut}
          >
            {isSigningOut ? "Signing out…" : "Sign out"}
          </button>
        )}
      </header>

      {session.status === "loading" && (
        <p role="status" aria-live="polite">
          Checking your session…
        </p>
      )}

      {session.status === "authenticated" && (
        <section className="user-card" aria-labelledby="user-title">
          <div className="user-avatar" aria-hidden="true">
            {initialsOf(session.user.name)}
          </div>
          <div>
            <h2 id="user-title">Welcome, {session.user.name}</h2>
            {session.user.username && <p className="user-detail">{session.user.username}</p>}
          </div>
        </section>
      )}

      {session.status === "authenticated" && (
        <section className="clients-card" aria-labelledby="clients-title">
          <h2 id="clients-title">Monday clients</h2>
          {(clients.status === "idle" || clients.status === "loading") && (
            <p role="status" aria-live="polite">
              Loading clients…
            </p>
          )}
          {clients.status === "error" && (
            <p className="login-error" role="alert">
              We couldn't load your clients. Please try again later.
            </p>
          )}
          {clients.status === "ready" && (
            <table className="clients-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">ID</th>
                  <th scope="col">Task status</th>
                </tr>
              </thead>
              <tbody>
                {clients.clients.map((client) => (
                  <tr key={client.id}>
                    <td>{client.name}</td>
                    <td>{client.id}</td>
                    <td>{client.taskStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {signOutFailed && (
        <p className="login-error" role="alert">
          We couldn't sign you out. Please try again.
        </p>
      )}

      {session.status === "unauthenticated" && (
        <section className="user-card user-card--empty" aria-labelledby="signed-out-title">
          <div>
            <h2 id="signed-out-title">You are not signed in</h2>
            <p className="user-detail">Sign in with your Microsoft account to continue.</p>
            <Link className="dashboard-link" to="/">
              Go to sign in
            </Link>
          </div>
        </section>
      )}

      {session.status === "error" && (
        <p className="login-error" role="alert">
          We couldn't check your session. Make sure the API is running, then reload.
        </p>
      )}
    </main>
  );
}
