import type { FootballMatch } from "@/features/matches/api/season-matches";
import {
  Consensus,
  type SettledPick,
  type PredictionCounts,
  type PredictionAnalysis,
} from "../api/prediction-statistics";

export function streaks(picks: readonly SettledPick[]) {
  let hits = 0,
    misses = 0,
    best = 0,
    worst = 0;
  for (const pick of picks) {
    hits = pick.correctOutcome ? hits + 1 : 0;
    misses = pick.correctOutcome ? 0 : misses + 1;
    best = Math.max(best, hits);
    worst = Math.max(worst, misses);
  }
  return { best, worst, hits, misses };
}

export function crowdChoices(picks: readonly SettledPick[]) {
  const against = picks.filter((pick) => pick.consensus === Consensus.Against);
  const withGroup = picks.filter((pick) => pick.consensus === Consensus.With);
  const hits = against.filter((pick) => pick.correctOutcome);
  return { against, withGroup, hits, eligible: against.length + withGroup.length };
}

type Team = FootballMatch["homeTeam"];
export type ClubRecord = {
  team: Team;
  picks: SettledPick[];
  hits: number;
  points: number;
  exact: number;
};
export function clubRecords(
  picks: readonly SettledPick[],
  matches: ReadonlyMap<string, Pick<FootballMatch, "homeTeam" | "awayTeam">>,
) {
  const teams = new Map<string, ClubRecord>();
  for (const pick of picks) {
    const match = matches.get(pick.matchId);
    if (!match) continue;
    for (const team of [match.homeTeam, match.awayTeam]) {
      const row: ClubRecord = teams.get(team.id) ?? {
        team,
        picks: [],
        hits: 0,
        points: 0,
        exact: 0,
      };
      row.picks.push(pick);
      row.hits += Number(pick.correctOutcome);
      row.exact += Number(pick.exactScore);
      row.points += pick.points;
      teams.set(team.id, row);
    }
  }
  return [...teams.values()];
}
export function rankClubs(clubs: ClubRecord[], hardest: boolean) {
  return [...clubs].sort((a, b) => {
    const diff = a.hits / a.picks.length - b.hits / b.picks.length;
    return (
      (hardest ? diff : -diff) ||
      b.picks.length - a.picks.length ||
      a.team.name.localeCompare(b.team.name, "pl")
    );
  });
}

export const goalBuckets = ["0", "1", "2", "3", "4+"];
export function scoreMap(picks: readonly SettledPick[]) {
  const grid = goalBuckets.map(() => goalBuckets.map(() => [] as SettledPick[]));
  const last = goalBuckets.length - 1;
  const scores = new Map<string, number>();
  for (const pick of picks) {
    grid[Math.min(last, pick.home)][Math.min(last, pick.away)].push(pick);
    const score = pick.home + " : " + pick.away;
    scores.set(score, (scores.get(score) ?? 0) + 1);
  }
  const top = Math.max(0, ...scores.values());
  const favorite = [...scores.keys()].filter((score) => scores.get(score) === top);
  return { grid, top, favorite, max: Math.max(1, ...grid.flat().map((cell) => cell.length)) };
}

export const radarLabels = [
  "1/X/2",
  "Dokładny wynik",
  "Gole gospodarzy",
  "Gole gości",
  "Błąd do 1 gola",
];
export function radarValues(totals: PredictionCounts, analysis?: PredictionAnalysis) {
  if (
    !totals.settledPredictions ||
    analysis?.correctHomeGoals === undefined ||
    analysis.correctAwayGoals === undefined
  )
    return null;
  return [
    totals.correctOutcomes,
    totals.exactScores,
    analysis.correctHomeGoals,
    analysis.correctAwayGoals,
    totals.exactScores + analysis.oneGoalOff,
  ].map((count) => count / totals.settledPredictions);
}
