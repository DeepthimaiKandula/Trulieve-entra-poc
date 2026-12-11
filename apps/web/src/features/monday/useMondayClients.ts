import { useEffect, useState } from "react";
import { fetchMondayClients, ReauthRequiredError, type MondayClient } from "./mondayApi";

export type MondayClientsState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; clients: MondayClient[] }
  | { status: "error" }
  | { status: "reauth" };

/** Loads the clients once `enabled` becomes true (after the session check succeeds). */
export function useMondayClients(enabled: boolean): MondayClientsState {
  const [state, setState] = useState<MondayClientsState>({ status: "idle" });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ status: "loading" });
    fetchMondayClients(controller.signal)
      .then((clients) => setState({ status: "ready", clients }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ReauthRequiredError) {
          setState({ status: "reauth" });
          return;
        }
        console.error("Could not load Monday clients", error instanceof Error ? error.name : error);
        setState({ status: "error" });
      });
    return () => controller.abort();
  }, [enabled]);

  return state;
}
