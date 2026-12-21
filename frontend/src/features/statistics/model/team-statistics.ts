import type { FootballMatch } from "@/features/matches/api/season-matches";
import { isLeagueMatch, knockoutStages } from "@/features/matches/model/competition-stage";
import { MatchState } from "@/features/matches/model/match-status";

export enum StageFilter {
  League = "league",
  Knockout = "knockout",
  Season = "season",
}
export enum Venue {
  All = "all",
  Home = "home",
  Away = "away",
}
export enum TeamMetric {
  Attack = "attack",
  Defence = "defence",
  Wins = "wins",
  Shutouts = "shutouts",
  BothScore = "both-score",
  FirstHalf = "first-half",
  SecondHalf = "second-half",
  Blanks = "blanks",
  BothHalves = "both-halves",
  TwoGoals = "two-goals",
  ThreeGoals = "three-goals",
  FourGoals = "four-goals",
}

type Team = FootballMatch["homeTeam"];
export type TeamGame = {
  match: FootballMatch;
  home: boolean;
  opponent: Team;
  scored: number;
  conceded: number;
  beforeBreak: number | null;
};
export function validHalfTime(match: FootballMatch) {
  const {
    halfTime: { home, away },
    regulationTime,
  } = match.scores;
  if (
    home === null ||
    away === null ||
    regulationTime.home === null ||
    regulationTime.away === null ||
    home > regulationTime.home ||
    away > regulationTime.away
  )
    return null;
  return { home, away };
}
export type TeamRecord = { team: Team; games: TeamGame[] };
export type Measure = { total: number; sample: number; average: number | null };

export function inStage(match: FootballMatch, stage: StageFilter) {
  switch (stage) {
    case StageFilter.League:
      return isLeagueMatch(match);
    case StageFilter.Knockout:
      return knockoutStages.some((round) => round === match.tournamentRound);
    case StageFilter.Season:
      return true;
  }
}

export function teamRecords(matches: readonly FootballMatch[], stage: StageFilter) {
  const teams = new Map<string, TeamRecord>();
  const fixtures: TeamGame[] = [];
  for (const match of matches) {
    if (match.status.state !== MatchState.Finished || !inStage(match, stage)) continue;
    const {
      regulationTime: { home, away },
    } = match.scores;
    if (home === null || away === null) continue;
    const halfTime = validHalfTime(match);
    for (const isHome of [true, false]) {
      const team = isHome ? match.homeTeam : match.awayTeam;
      const scored = isHome ? home : away;
      const half = isHome ? halfTime?.home : halfTime?.away;
      const record: TeamRecord = teams.get(team.id) ?? { team, games: [] };
      const game = {
        match,
        home: isHome,
        opponent: isHome ? match.awayTeam : match.homeTeam,
        scored,
        conceded: isHome ? away : home,
        beforeBreak: half ?? null,
      };
      record.games.push(game);
      if (isHome) fixtures.push(game);
      teams.set(team.id, record);
    }
  }
  // The season API returns fixtures in kickoff order.
  return {
    fixtures,
    teams: Array.from(teams.values()).sort((a, b) => a.team.name.localeCompare(b.team.name, "pl")),
  };
}

export function atVenue(teams: TeamRecord[], venue: Venue) {
  if (venue === Venue.All) return teams;
  return teams
    .map((record) => ({
      ...record,
      games: record.games.filter((game) => game.home === (venue === Venue.Home)),
    }))
    .filter((record) => record.games.length > 0);
}

export function gameResult({ scored, conceded }: TeamGame) {
  return scored > conceded ? "Z" : scored < conceded ? "P" : "R";
}

function contribution(game: TeamGame, metric: TeamMetric) {
  const { scored, conceded, beforeBreak } = game;
  switch (metric) {
    case TeamMetric.Attack:
      return scored;
    case TeamMetric.Defence:
      return conceded;
    case TeamMetric.Wins:
      return Number(scored > conceded);
    case TeamMetric.Shutouts:
      return Number(conceded === 0);
    case TeamMetric.BothScore:
      return Number(scored > 0 && conceded > 0);
    case TeamMetric.Blanks:
      return Number(scored === 0);
    case TeamMetric.BothHalves:
      return beforeBreak === null ? null : Number(beforeBreak > 0 && scored > beforeBreak);
    case TeamMetric.TwoGoals:
      return Number(scored + conceded >= 2);
    case TeamMetric.FourGoals:
      return Number(scored + conceded >= 4);
    case TeamMetric.ThreeGoals:
      return Number(scored + conceded >= 3);
    case TeamMetric.FirstHalf:
      return beforeBreak;
    case TeamMetric.SecondHalf:
      return beforeBreak === null ? null : scored - beforeBreak;
  }
}

export function measureTeam({ games }: TeamRecord, metric: TeamMetric): Measure {
  let total = 0,
    sample = 0;
  for (const game of games) {
    const score = contribution(game, metric);
    if (score === null) continue;
    sample++;
    total += score;
  }
  return { total, sample, average: sample ? total / sample : null };
}

export function rankTeams(
  teams: readonly TeamRecord[],
  metric: TeamMetric,
  ascending = metric === TeamMetric.Defence,
) {
  const direction = ascending ? 1 : -1;
  const ordered = teams
    .map((record) => ({ ...record, ...measureTeam(record, metric) }))
    .sort(
      (a, b) =>
        Number(a.average === null) - Number(b.average === null) ||
        direction * ((a.average ?? 0) - (b.average ?? 0)) ||
        b.sample - a.sample ||
        a.team.name.localeCompare(b.team.name, "pl"),
    );
  let rank = 0;
  return ordered.map((entry, index) => {
    if (entry.average !== ordered[index - 1]?.average) rank = index + 1;
    return { ...entry, rank: entry.average === null ? "—" : rank };
  });
}
