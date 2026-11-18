import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import {
  EventType,
  PublicClientApplication,
  type AccountInfo,
  type AuthenticationResult,
  type EventMessage,
} from "@azure/msal-browser";
import { MsalProvider } from "@azure/msal-react";
import App from "./App";
import { missingEnvVars, msalConfig } from "./auth/authConfig";
import "./index.css";

async function bootstrap() {
  const root = createRoot(document.getElementById("root")!);

  // Show a clear setup message instead of a cryptic MSAL error.
  if (missingEnvVars.length > 0) {
    root.render(
      <main className="page">
        <h1>Configuration missing</h1>
        <p>Copy <code>apps/web/.env.example</code> to <code>apps/web/.env.local</code>, fill in these values, and restart:</p>
        <ul>{missingEnvVars.map((name) => <li key={name}><code>{name}</code></li>)}</ul>
      </main>,
    );
    return;
  }

  // ONE MSAL instance for the whole app. initialize() must finish before any
  // other MSAL call or render (it loads the cache from sessionStorage).
  const msalInstance = new PublicClientApplication(msalConfig);
  console.log("MSAL instance created", msalInstance);
  await msalInstance.initialize();

  // After a page reload the user may already be signed in (tokens are in
  // sessionStorage). Pick that account so silent token calls know who to use.
  if (!msalInstance.getActiveAccount()) {
    console.log("No active account found, setting first account");
    const [firstAccount] = msalInstance.getAllAccounts();
    console.log("First account", firstAccount);
    if (firstAccount) msalInstance.setActiveAccount(firstAccount);
  }

  // Keep the active account in sync after sign-in.
  // MSAL v5: LOGIN_SUCCESS carries an AccountInfo, ACQUIRE_TOKEN_SUCCESS an AuthenticationResult.
  msalInstance.addEventCallback((event: EventMessage) => {
    let account: AccountInfo | null = null;
    if (event.eventType === EventType.LOGIN_SUCCESS && event.payload) {
      account = event.payload as AccountInfo;
    } else if (event.eventType === EventType.ACQUIRE_TOKEN_SUCCESS && event.payload) {
      account = (event.payload as AuthenticationResult).account;
    }
    if (account && account.homeAccountId !== msalInstance.getActiveAccount()?.homeAccountId) {
      msalInstance.setActiveAccount(account);
      console.log("Setting active account", account);
    }
  });

  // MsalProvider finishes the login when the user comes back from Microsoft
  // (handleRedirectPromise) and exposes auth state to components via hooks.
  root.render(
    <StrictMode>
      <MsalProvider instance={msalInstance}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </MsalProvider>
    </StrictMode>,
  );
}

void bootstrap();
