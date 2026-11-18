import { NavLink, Route, Routes } from "react-router-dom";
import { AuthenticatedTemplate, UnauthenticatedTemplate, useMsal } from "@azure/msal-react";
import { InteractionStatus } from "@azure/msal-browser";
import { loginRequest } from "./auth/authConfig";
import { describeAuthError } from "./auth/tokens";
import { useTokenRefresh } from "./auth/useTokenRefresh";
import Admin from "./pages/Admin";
import Home from "./pages/Home";
import Me from "./pages/Me";

export default function App() {
  const { instance, inProgress } = useMsal();
  const account = instance.getActiveAccount();

  // Only start a new sign-in/sign-out when MSAL is idle. Starting one while
  // another is running throws "interaction_in_progress" (e.g. on a double click).
  const idle = inProgress === InteractionStatus.None;

  // One background timer for the whole app that keeps the access token fresh.
  const tokenStatus = useTokenRefresh();

  // Sign in ONLY when the user clicks. Calling loginRedirect automatically on
  // page load can cause an endless redirect loop.
  const signIn = () => {
    instance.loginRedirect(loginRequest).catch((err) => console.error(describeAuthError(err)));
  };

  // Clears MSAL's tokens from sessionStorage AND ends the Microsoft session,
  // then Microsoft sends the user back to postLogoutRedirectUri.
  const signOut = () => {
    instance.logoutRedirect({ account }).catch((err) => console.error(describeAuthError(err)));
  };

  return (
    <div className="app">
      <header className="header">
        <strong>Entra Sample</strong>

        <AuthenticatedTemplate>
          <nav className="nav">
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/me">My profile (API)</NavLink>
            <NavLink to="/admin">Admin</NavLink>
          </nav>
        </AuthenticatedTemplate>

        <div className="header-right">
          <UnauthenticatedTemplate>
            <button onClick={signIn} disabled={!idle}>Sign in</button>
          </UnauthenticatedTemplate>
          <AuthenticatedTemplate>
            <span>Signed in as <b>{account?.name ?? account?.username}</b></span>
            <button onClick={signOut} disabled={!idle}>Sign out</button>
          </AuthenticatedTemplate>
        </div>
      </header>

      {!idle && <p className="banner">Talking to Microsoft ({inProgress})...</p>}

      <main className="page">
        <Routes>
          <Route path="/" element={<Home tokenStatus={tokenStatus} />} />
          <Route path="/me" element={<Me />} />
          <Route path="/admin" element={<Admin />} />
        </Routes>
      </main>
    </div>
  );
}
