import { useContext, useEffect, useMemo, useState } from "react";
import { matchdayRefreshIntervalMs, useMatchdayRefresh } from "../model/use-matchday-refresh";
import { MatchDetailCacheContext, type MatchDetailLoader } from "./match-detail-cache";

export enum MatchDetailStatus {
  Loading = "loading",
  Ready = "ready",
  Unavailable = "unavailable",
  Error = "error",
}

type MatchDetailState<T> =
  | { status: MatchDetailStatus.Loading | MatchDetailStatus.Unavailable | MatchDetailStatus.Error }
  | { status: MatchDetailStatus.Ready; data: T };

const fixtureRefreshWindow = { before: 40 * 60_000, after: 4 * 60 * 60_000 };

export function useMatchDetail<T>(
  matchId: string,
  load: MatchDetailLoader<T>,
  kickoffAt?: string | null,
) {
  const cache = useContext(MatchDetailCacheContext);
  const [cached] = useState(() => {
    const entry = cache?.read(matchId, load);
    if (!entry) return;
    return { ...entry, fresh: Date.now() - entry.receivedAt < matchdayRefreshIntervalMs };
  });
  const [attempt, setAttempt] = useState({ number: 0, background: Boolean(cached) });
  const [snapshot, setSnapshot] = useState<
    | {
        matchId: string;
        attempt: number;
        state: MatchDetailState<T>;
      }
    | undefined
  >(
    () =>
      cached && {
        matchId,
        attempt: 0,
        state: { status: MatchDetailStatus.Ready, data: cached.data },
      },
  );

  const kickoffs = useMemo(() => (kickoffAt ? [kickoffAt] : undefined), [kickoffAt]);
  useMatchdayRefresh(
    kickoffs,
    () => setAttempt((previous) => ({ number: previous.number + 1, background: true })),
    { ...fixtureRefreshWindow, initialRefreshAt: cached?.fresh ? cached.receivedAt : undefined },
  );

  useEffect(() => {
    if (attempt.number === 0 && cached?.matchId === matchId && cached.fresh) return;
    const controller = new AbortController();

    function finish(state: MatchDetailState<T>) {
      if (!controller.signal.aborted) {
        setSnapshot((previous) => ({
          matchId,
          attempt: attempt.number,
          state:
            attempt.background &&
            state.status === MatchDetailStatus.Error &&
            previous?.matchId === matchId &&
            previous.state.status === MatchDetailStatus.Ready
              ? previous.state
              : state,
        }));
      }
    }

    load(matchId, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) cache?.remember(matchId, load, data);
        finish(
          data === null
            ? { status: MatchDetailStatus.Unavailable }
            : { status: MatchDetailStatus.Ready, data },
        );
      },
      () => finish({ status: MatchDetailStatus.Error }),
    );
    return () => controller.abort();
  }, [attempt, cache, cached, load, matchId]);

  const state: MatchDetailState<T> =
    snapshot?.matchId === matchId && (snapshot.attempt === attempt.number || attempt.background)
      ? snapshot.state
      : { status: MatchDetailStatus.Loading };

  return {
    state,
    reload: () => setAttempt((previous) => ({ number: previous.number + 1, background: false })),
  };
}
