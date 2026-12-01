import type { FootballMatch } from "../api/season-matches";
import { isResolvedMatch } from "./competition-stage";
import { MatchState } from "./match-status";

type LeagueScore = { home: number; away: number };

export function completedLeagueScore(match: FootballMatch): LeagueScore | null {
  if (!isResolvedMatch(match)) return null;

  const { regulationTime, total } = match.scores;
  if (regulationTime.home !== null && regulationTime.away !== null) {
    return { home: regulationTime.home, away: regulationTime.away };
  }
  if (match.status.state === MatchState.Awarded && total.home !== null && total.away !== null) {
    return { home: total.home, away: total.away };
  }
  return null;
}

export function leaguePoints(goalsFor: number, goalsAgainst: number): number {
  if (goalsFor > goalsAgainst) return 3;
  return goalsFor === goalsAgainst ? 1 : 0;
}
