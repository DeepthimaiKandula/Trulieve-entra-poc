import { getAuthErrorMessage } from "../features/auth/authErrors";
import { MicrosoftLoginButton } from "../features/auth/MicrosoftLoginButton";
import { useMicrosoftLogin } from "../features/auth/useMicrosoftLogin";

export function LoginPage() {
  const { isRedirecting, startLogin } = useMicrosoftLogin();
  const errorMessage = getAuthErrorMessage(window.location.search);

  return (
    <main className="login">
      <section className="login-card" aria-labelledby="login-title">
        <h1 id="login-title">Trulieve Studio</h1>
        <p className="login-subtitle">Sign in with your organizational Microsoft account.</p>
        {errorMessage && (
          <p className="login-error" role="alert">
            {errorMessage}
          </p>
        )}
        <MicrosoftLoginButton isLoading={isRedirecting} onClick={startLogin} />
        <p className="login-hint" role="status" aria-live="polite">
          {isRedirecting ? "Taking you to the Microsoft sign-in page…" : "\u00A0"}
        </p>
      </section>
    </main>
  );
}
