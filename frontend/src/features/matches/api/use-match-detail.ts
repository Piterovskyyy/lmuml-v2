import { useEffect, useState } from "react";

export enum MatchDetailStatus {
  Loading = "loading",
  Ready = "ready",
  Unavailable = "unavailable",
  Error = "error",
}

type MatchDetailState<T> =
  | { status: MatchDetailStatus.Loading | MatchDetailStatus.Unavailable | MatchDetailStatus.Error }
  | { status: MatchDetailStatus.Ready; data: T };

type MatchDetailLoader<T> = (matchId: string, signal: AbortSignal) => Promise<T | null>;

export function useMatchDetail<T>(matchId: string, load: MatchDetailLoader<T>) {
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    matchId: string;
    attempt: number;
    state: MatchDetailState<T>;
  }>();

  useEffect(() => {
    const controller = new AbortController();

    function finish(state: MatchDetailState<T>) {
      if (!controller.signal.aborted) setSnapshot({ matchId, attempt, state });
    }

    load(matchId, controller.signal).then(
      (data) => {
        finish(
          data === null
            ? { status: MatchDetailStatus.Unavailable }
            : { status: MatchDetailStatus.Ready, data },
        );
      },
      () => finish({ status: MatchDetailStatus.Error }),
    );
    return () => controller.abort();
  }, [attempt, load, matchId]);

  const state: MatchDetailState<T> =
    snapshot?.matchId === matchId && snapshot.attempt === attempt
      ? snapshot.state
      : { status: MatchDetailStatus.Loading };

  return { state, reload: () => setAttempt((previous) => previous + 1) };
}
