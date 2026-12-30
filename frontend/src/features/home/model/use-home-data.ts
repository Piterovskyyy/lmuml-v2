import { useCallback, useEffect, useMemo, useState } from "react";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { useMatchdayRefresh } from "@/features/matches/model/use-matchday-refresh";
import { formatKickoffTime } from "@/features/matches/model/match-presentation";
import { useSeasonUpdates } from "@/features/matches/model/use-season-updates";
import { fetchPlayersPredictions } from "@/features/players-predictions/api/players-predictions";
import { usePublishedRounds } from "@/features/predictions/api/use-published-rounds";
import {
  EMPTY_PREDICTION_ROUNDS,
  useOpenPredictionRound,
} from "@/features/predictions/model/use-open-prediction-round";
import { fetchPlayerRanking, RankingSort } from "@/features/ranking/api/player-ranking";
import { fetchRoundRecap } from "../api/round-recap";
import { homeStage, HomeStage } from "./home-stage";
import { seasonResult } from "./season-result";
import { usePlayerRead } from "./use-player-read";
import { useResultsDelay } from "./use-results-delay";

export type HomeProblem = {
  text: string;
  /** Older data is still on the page. */
  hasData: boolean;
};

const NO_MATCHES: readonly FootballMatch[] = [];

/** Everything Start shows about one season, refreshed together when results change. */
export function useHomeData(
  seasonCode: string,
  viewer: { checking: boolean; playerId: string | undefined },
) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((previous) => previous + 1), []);

  const published = usePublishedRounds(seasonCode, revision);
  const rounds = published.data?.rounds ?? EMPTY_PREDICTION_ROUNDS;
  const { next, now } = useOpenPredictionRound(rounds);
  // Without the rounds nothing says that there is nothing to pick.
  const { stage, round } = published.data
    ? homeStage(rounds, next !== undefined, now)
    : { stage: HomeStage.Before, round: undefined };

  const readRanking = useCallback(
    (signal: AbortSignal) => fetchPlayerRanking(seasonCode, null, RankingSort.Points, signal),
    [seasonCode],
  );
  const readRecap = useCallback(
    (signal: AbortSignal) => fetchRoundRecap(seasonCode, signal),
    [seasonCode],
  );
  // Guests have no live picks of their own, so they need other players' picks only after a round.
  const picksRoundId = viewer.playerId || stage === HomeStage.After ? round?.id : undefined;
  const readPicks = useMemo(
    () =>
      picksRoundId
        ? (signal: AbortSignal) => fetchPlayersPredictions(picksRoundId, signal)
        : undefined,
    [picksRoundId],
  );
  const reading = { ...viewer, revision };
  const ranking = usePlayerRead(readRanking, reading);
  const recap = usePlayerRead(readRecap, reading);
  // Before the first results there is nothing to sum up.
  const recapExpected = stage !== HomeStage.After || round !== undefined;
  // The server reveals the picks of a match at its kickoff, which changes no result.
  const kickedOff = round?.matches.filter(
    ({ kickoffAt }) => kickoffAt && Date.parse(kickoffAt) <= now,
  ).length;
  const picks = usePlayerRead(readPicks, { ...reading, revision: `${revision}:${kickedOff}` });

  const capturedAt = ranking.data?.fixturesCapturedAt ?? published.data?.fixturesCapturedAt;
  const outdated =
    (published.failed && Boolean(published.data)) || (ranking.failed && Boolean(ranking.data));
  const delayed = useResultsDelay(
    stage === HomeStage.Live && round ? round.matches : NO_MATCHES,
    capturedAt,
    ranking.data?.serverClockOffset ?? published.data?.serverClockOffset,
  );
  const shownAt = (outdated || delayed) && capturedAt ? formatKickoffTime(capturedAt) : undefined;

  const streaming = useSeasonUpdates(seasonCode, refresh, {
    enabled: Boolean(published.data),
    fixturesCapturedAt: published.data?.fixturesCapturedAt,
    fixturesRevision: published.data?.fixturesRevision,
  });
  const kickoffs = useMemo(
    () =>
      published.data?.rounds.flatMap(({ matches }) =>
        matches.flatMap(({ kickoffAt }) => (kickoffAt ? [kickoffAt] : [])),
      ),
    [published.data],
  );
  useMatchdayRefresh(kickoffs, refresh, {
    enabled: Boolean(published.data),
    active: !streaming || outdated,
  });
  // Publishing a round changes no fixture, so a returning player needs a fresh list.
  useEffect(() => {
    function resume() {
      if (!document.hidden) refresh();
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [refresh]);

  function findProblem(): HomeProblem | undefined {
    if (published.seasonMissing) return { text: "Nie znaleziono tego sezonu.", hasData: false };
    if (outdated) {
      const kept = shownAt ? `Pokazujemy dane z ${shownAt}.` : "Pokazujemy poprzednie dane.";
      return { text: `Nie udało się odświeżyć wyników. ${kept}`, hasData: true };
    }
    if (published.failed) {
      const missing = ranking.failed ? "meczów i rankingu" : "meczów";
      return { text: `Nie udało się pobrać ${missing}.`, hasData: false };
    }
    if (ranking.failed) return { text: "Nie udało się pobrać rankingu.", hasData: false };
    if (recap.failed) {
      return {
        text: recap.data
          ? "Nie udało się odświeżyć podsumowania rundy."
          : "Nie udało się pobrać podsumowania rundy.",
        hasData: Boolean(recap.data),
      };
    }
    if (picks.failed) {
      return { text: "Nie udało się pobrać typów graczy.", hasData: Boolean(picks.data) };
    }
  }

  return {
    seasonCode,
    published: published.data,
    loadingRounds: published.loading,
    rounds,
    openRoundId: next?.round.id,
    now,
    stage,
    round,
    ranking,
    recap: recap.data,
    loadingRecap: recapExpected && recap.data === undefined && !recap.failed,
    picks: picks.data,
    /** The time of the results on the page, set only when they are not current. */
    shownAt,
    /** Set after the final, with the winner once the ranking counts it. */
    seasonResult: seasonResult(
      rounds.flatMap(({ matches }) => matches),
      ranking.data,
      published.data?.fixturesCapturedAt,
    ),
    problem: findProblem(),
    refresh,
  };
}

export type HomeData = ReturnType<typeof useHomeData>;
