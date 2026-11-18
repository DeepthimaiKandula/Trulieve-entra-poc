/** Shown on protected pages when nobody is signed in. Never auto-redirects (avoids login loops). */
export default function SignInNotice() {
  return <p className="muted">Please use <b>Sign in</b> (top right) to see this page.</p>;
}
