import type { FootballMatch } from "@/features/matches/api/season-matches";
import { completedLeagueScore, leaguePoints } from "@/features/matches/model/league-score";
import { MatchState } from "@/features/matches/model/match-status";
import { leagueMatchday } from "./league-placement-history";

type Team = FootballMatch["homeTeam"];
type MatchdayResult = { awarded?: boolean; points: number; goalsFor: number; goalsAgainst: number };
export type ClubProgress = { team: Team; results: Map<number, MatchdayResult> };
type ChartPoint = { matchday: number; result: MatchdayResult | null };

const clubOrder = new Intl.Collator("pl-PL");

export function collectLeagueProgress(matches: readonly FootballMatch[]) {
  const clubs = new Map<string, ClubProgress>();
  let lastMatchday = 0;

  function progressFor(team: Team) {
    const existing = clubs.get(team.id);
    if (existing) return existing;
    const progress: ClubProgress = { team, results: new Map() };
    clubs.set(team.id, progress);
    return progress;
  }

  function recordResult(
    club: ClubProgress,
    matchday: number,
    goalsFor: number,
    goalsAgainst: number,
    awarded: boolean,
  ) {
    const previous = club.results.get(matchday);
    club.results.set(matchday, {
      ...(awarded || previous?.awarded ? { awarded: true } : {}),
      points: (previous?.points ?? 0) + leaguePoints(goalsFor, goalsAgainst),
      goalsFor: (previous?.goalsFor ?? 0) + goalsFor,
      goalsAgainst: (previous?.goalsAgainst ?? 0) + goalsAgainst,
    });
  }

  for (const match of matches) {
    const matchday = leagueMatchday(match);
    if (matchday === null) continue;

    const homeClub = progressFor(match.homeTeam);
    const awayClub = progressFor(match.awayTeam);
    const score = completedLeagueScore(match);
    if (!score) continue;
    const { home, away } = score;

    lastMatchday = Math.max(lastMatchday, matchday);
    const awarded = match.status.state === MatchState.Awarded;
    recordResult(homeClub, matchday, home, away, awarded);
    recordResult(awayClub, matchday, away, home, awarded);
  }

  return {
    clubs: [...clubs.values()].sort((a, b) => clubOrder.compare(a.team.name, b.team.name)),
    matchdays: Array.from({ length: lastMatchday }, (_, index) => index + 1),
  };
}

export function resultsByMatchday(club: ClubProgress, matchdays: readonly number[]): ChartPoint[] {
  let totalPoints = 0;
  return matchdays.map((matchday) => {
    const result = club.results.get(matchday);
    if (!result) return { matchday, result: null };
    totalPoints += result.points;
    return { matchday, result: { ...result, points: totalPoints } };
  });
}
