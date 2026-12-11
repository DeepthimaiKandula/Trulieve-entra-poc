import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../../lib/config";

export const LOGIN_URL = `${API_BASE_URL}/auth/login`;

/**
 * Starts the login flow via top-level browser navigation to the Express BFF.
 * React never builds the Entra URL or touches tokens/PKCE; Express owns that.
 */
export function useMicrosoftLogin() {
  const [isRedirecting, setIsRedirecting] = useState(false);
  // A ref blocks rapid double-clicks that fire before React re-renders.
  const startedRef = useRef(false);

  const startLogin = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    setIsRedirecting(true);
    window.location.assign(LOGIN_URL);
  }, []);

  // If the user returns via the browser Back button (bfcache), re-enable the button.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        startedRef.current = false;
        setIsRedirecting(false);
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  return { isRedirecting, startLogin };
}
