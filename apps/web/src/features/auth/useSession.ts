import { useEffect, useState } from "react";
import { fetchSession, type SessionUser } from "./session";

export type SessionState =
  | { status: "loading" }
  | { status: "authenticated"; user: SessionUser }
  | { status: "unauthenticated" }
  | { status: "error" };

/** Loads the current session once on mount via GET /api/session. */
export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetchSession(controller.signal)
      .then((session) => {
        setState(
          session.authenticated
            ? { status: "authenticated", user: session.user }
            : { status: "unauthenticated" },
        );
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load the session", error instanceof Error ? error.name : error);
        setState({ status: "error" });
      });
    return () => controller.abort();
  }, []);

  return state;
}
