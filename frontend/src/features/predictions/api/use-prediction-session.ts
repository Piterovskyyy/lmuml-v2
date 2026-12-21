import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { playerAccountApi, type PlayerSession } from "@/features/account/api/player-account";

type AuthenticatedSession = Extract<PlayerSession, { authenticated: true }>;
type SessionState =
  | { status: "checking" | "error"; previous?: AuthenticatedSession }
  | { status: "ready"; session: PlayerSession; sessionEnded?: boolean };

function subscribeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

function isVisible() {
  return !document.hidden;
}

function knownPlayer(state: SessionState) {
  if (state.status !== "ready") return state.previous;
  return state.session.authenticated ? state.session : undefined;
}

export function usePredictionSession(active: boolean) {
  const visible = useSyncExternalStore(subscribeVisibility, isVisible);
  const enabled = active && visible;
  const [state, setState] = useState<SessionState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!enabled || state.status !== "error") return;
    window.addEventListener("online", refresh);
    return () => window.removeEventListener("online", refresh);
  }, [enabled, refresh, state.status]);

  useLayoutEffect(() => {
    // Keep drafts in memory while leaving the page, but hide previous account data until verified.
    setState((previous) => ({ status: "checking", previous: knownPlayer(previous) }));
    if (!enabled) return;

    const controller = new AbortController();
    playerAccountApi
      .session(controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) {
          setState((previous) => ({
            status: "ready",
            session,
            sessionEnded: !session.authenticated && Boolean(knownPlayer(previous)),
          }));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState((previous) => ({ status: "error", previous: knownPlayer(previous) }));
        }
      });
    return () => controller.abort();
  }, [enabled, attempt]);

  return { state, player: knownPlayer(state), refresh };
}
