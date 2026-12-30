import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { playerAccountApi, type PlayerSession } from "@/features/account/api/player-account";

type AuthenticatedSession = Extract<PlayerSession, { authenticated: true }>;
type SessionState =
  | { status: "checking" | "error"; previous?: AuthenticatedSession; endedPlayerId?: string }
  | { status: "ready"; session: PlayerSession; endedPlayerId?: string };

// Longer than the time limit of one request, so checks never overlap.
const QUIET_CHECK_MS = 20_000;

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

function confirmedSession(session: PlayerSession) {
  return (previous: SessionState): SessionState => ({
    status: "ready",
    session,
    endedPlayerId: session.authenticated
      ? undefined
      : (knownPlayer(previous)?.player.id ?? previous.endedPlayerId),
  });
}

export function usePredictionSession(active: boolean) {
  const visible = useSyncExternalStore(subscribeVisibility, isVisible);
  const enabled = active && visible;
  const [state, setState] = useState<SessionState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!enabled || state.status !== "error") return;
    const controller = new AbortController();
    // A browser that stayed connected gets no "online" event when the server returns. Until it
    // answers, leave the message and the focus alone.
    const timer = window.setInterval(() => {
      playerAccountApi.session(controller.signal).then(
        (session) => {
          if (!controller.signal.aborted) setState(confirmedSession(session));
        },
        () => {},
      );
    }, QUIET_CHECK_MS);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(timer);
      controller.abort();
      window.removeEventListener("online", refresh);
    };
  }, [enabled, refresh, state.status]);

  useLayoutEffect(() => {
    // Keep drafts in memory while leaving the page, but hide previous account data until verified.
    setState((previous) => ({
      status: "checking",
      previous: knownPlayer(previous),
      endedPlayerId: previous.endedPlayerId,
    }));
    if (!enabled) return;

    const controller = new AbortController();
    playerAccountApi
      .session(controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) setState(confirmedSession(session));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState((previous) => ({
            status: "error",
            previous: knownPlayer(previous),
            endedPlayerId: previous.endedPlayerId,
          }));
        }
      });
    return () => controller.abort();
  }, [enabled, attempt]);

  return { state, player: knownPlayer(state), refresh };
}
