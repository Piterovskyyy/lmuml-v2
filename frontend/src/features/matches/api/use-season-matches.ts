import { useCallback, useEffect, useMemo, useState } from "react";
import { MatchState } from "../model/match-status";
import { useMatchdayRefresh } from "../model/use-matchday-refresh";
import { useSeasonUpdates } from "../model/use-season-updates";
import {
  ApiError,
  ApiErrorKind,
  fetchSeasonMatches,
  type SeasonMatchesResponse,
} from "./season-matches";

export enum SeasonMatchesStatus {
  Loading = "loading",
  Ready = "ready",
  Error = "error",
}

type SeasonState =
  | { status: SeasonMatchesStatus.Loading; data?: SeasonMatchesResponse }
  | { status: SeasonMatchesStatus.Ready; data: SeasonMatchesResponse }
  | { status: SeasonMatchesStatus.Error; error: ApiError; data?: SeasonMatchesResponse };

type SeasonSnapshot = {
  seasonCode: string;
  attempt: number;
  state: Exclude<SeasonState, { status: SeasonMatchesStatus.Loading }>;
};

const refreshableStates = new Set([
  MatchState.Scheduled,
  MatchState.Live,
  MatchState.Break,
  MatchState.Suspended,
  MatchState.Finished,
  MatchState.Awarded,
]);

export function useSeasonMatches(
  seasonCode: string,
  active: boolean,
  {
    streamUpdates = false,
    onResultsRefresh,
  }: {
    streamUpdates?: boolean;
    onResultsRefresh?: () => void;
  } = {},
) {
  const [snapshot, setSnapshot] = useState<SeasonSnapshot>();
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((previous) => previous + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetchSeasonMatches(seasonCode, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setSnapshot({
          seasonCode,
          attempt,
          state: { status: SeasonMatchesStatus.Ready, data },
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setSnapshot((previous) => ({
          seasonCode,
          attempt,
          state: {
            status: SeasonMatchesStatus.Error,
            error: error instanceof ApiError ? error : new ApiError(null, ApiErrorKind.Network),
            data: previous?.seasonCode === seasonCode ? previous.state.data : undefined,
          },
        }));
      });
    return () => controller.abort();
  }, [seasonCode, attempt]);

  const currentSnapshot = snapshot?.seasonCode === seasonCode ? snapshot : undefined;
  const state: SeasonState =
    currentSnapshot?.attempt === attempt
      ? currentSnapshot.state
      : { status: SeasonMatchesStatus.Loading, data: currentSnapshot?.state.data };
  const currentSeason = state.data;
  const matches = currentSeason?.matches;
  const kickoffs = useMemo(
    () =>
      matches?.flatMap(({ kickoffAt, status }) =>
        kickoffAt !== null && refreshableStates.has(status.state) ? [kickoffAt] : [],
      ),
    [matches],
  );
  const streaming = useSeasonUpdates(seasonCode, reload, {
    enabled: active && streamUpdates,
    fixturesCapturedAt: currentSeason?.fixturesCapturedAt,
    fixturesRevision: currentSeason?.fixturesRevision,
    standingsCapturedAt: currentSeason ? (currentSeason.standings?.capturedAt ?? null) : undefined,
    onFixturesChanged: onResultsRefresh,
  });
  function refreshMatchday() {
    reload();
    onResultsRefresh?.();
  }
  useMatchdayRefresh(kickoffs, refreshMatchday, {
    enabled: state.status !== SeasonMatchesStatus.Loading,
    active: active && (!streaming || state.status === SeasonMatchesStatus.Error),
  });

  return { state, reload };
}
