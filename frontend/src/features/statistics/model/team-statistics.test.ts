import { Performance, performanceLeaders } from "./performance-leaders";
import { it, expect } from "vitest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import { TournamentStage } from "@/features/matches/model/competition-stage";
import {
  StageFilter,
  Venue,
  TeamMetric,
  atVenue,
  teamRecords,
  rankTeams,
  measureTeam,
} from "./team-statistics";
import { fixtureDistribution, halfTimeMatrix, Outcome, Period } from "./fixture-distribution";

const empty = { home: null, away: null };
const team = (name: string) => ({ id: name, name, logoUrl: null });
const game: FootballMatch = {
  id: "1",
  homeTeam: team("A"),
  awayTeam: team("B"),
  kickoffAt: null,
  tournamentRound: "League Stage - 1",
  status: {
    state: MatchState.Finished,
    finishType: FinishType.RegulationTime,
    elapsedMinutes: 90,
    extraMinutes: null,
  },
  scores: {
    halfTime: { home: 0, away: 1 },
    regulationTime: { home: 3, away: 1 },
    total: { home: 3, away: 1 },
    extraTime: empty,
    penalties: empty,
  },
  homeWinner: true,
  awayWinner: false,
};
const awayGame: FootballMatch = {
  ...game,
  id: "2",
  homeTeam: team("C"),
  awayTeam: team("A"),
  scores: { ...game.scores, halfTime: empty, regulationTime: { home: 0, away: 0 } },
};

it("counts a fixture once and reverses the score for the away club", () => {
  const { teams, fixtures } = teamRecords([game, awayGame], StageFilter.League);
  expect(fixtures).toHaveLength(2);
  expect(atVenue(teams, Venue.Home).map((t) => t.team.id)).toEqual(["A", "C"]);
  const away = atVenue(teams, Venue.Away);
  expect(away.map((t) => t.team.id)).toEqual(["A", "B"]);
  expect(away[1].games[0]).toMatchObject({ scored: 1, conceded: 3, beforeBreak: 1 });
  expect(measureTeam(teams[0], TeamMetric.Attack)).toEqual({ sample: 2, total: 3, average: 1.5 });
  expect(measureTeam(teams[0], TeamMetric.SecondHalf)).toEqual({ sample: 1, total: 3, average: 3 });
  expect(measureTeam(teams[2], TeamMetric.FirstHalf).average).toBeNull();
  expect(rankTeams(teams, TeamMetric.Defence)[0].team.id).toBe("C");
  expect(rankTeams(teams, TeamMetric.Blanks).map((t) => t.rank)).toEqual([1, 2, 3]);
  expect(rankTeams(teams, TeamMetric.Wins).map((t) => t.rank)).toEqual([1, 2, 2]);
});

it("excludes walkovers, live games and missing results and separates extra time from regulation", () => {
  const final = {
    ...game,
    tournamentRound: TournamentStage.Final,
    status: { ...game.status, finishType: FinishType.ExtraTime },
    scores: { ...game.scores, regulationTime: { home: 1, away: 1 } },
  };
  const matches = [
    final,
    ...[MatchState.Awarded, MatchState.Live].map((state) => ({
      ...game,
      status: { ...game.status, state },
    })),
    { ...game, scores: { ...game.scores, regulationTime: empty } },
  ];
  expect(teamRecords(matches, StageFilter.League).fixtures).toHaveLength(0);
  expect(teamRecords(matches, StageFilter.Season).fixtures).toHaveLength(1);
  expect(teamRecords(matches, StageFilter.Knockout).fixtures[0]).toMatchObject({
    scored: 1,
    conceded: 1,
  });
});

it("calculates halves independently and counts a comeback only with a valid half-time score", () => {
  const invalid = { ...game, scores: { ...game.scores, halfTime: { home: 4, away: 1 } } };
  const { fixtures } = teamRecords([game, awayGame, invalid], StageFilter.League);
  expect(fixtureDistribution(fixtures, Period.Full)).toMatchObject({
    played: 3,
    over: [2, 2, 2, 2, 0],
    both: 2,
    margins: [0, 2, 0, 1, 0, 0, 0],
  });
  expect(fixtureDistribution(fixtures, Period.First)).toMatchObject({
    played: 1,
    homeGoals: 0,
    awayGoals: 1,
  });
  expect(fixtureDistribution(fixtures, Period.Second)).toMatchObject({
    played: 1,
    homeGoals: 3,
    awayGoals: 0,
  });
  const matrix = halfTimeMatrix(fixtures);
  expect(matrix.sample).toBe(1);
  expect(matrix.counts[Outcome.Away][Outcome.Home]).toBe(1);
});

it("keeps unavailable metrics below ranked clubs in either sort direction", () => {
  const { teams } = teamRecords([game, awayGame], StageFilter.League);
  for (const ascending of [true, false]) {
    const rows = rankTeams(teams, TeamMetric.FirstHalf, ascending);
    expect(rows.map((row) => row.team.id)).toEqual(ascending ? ["A", "B", "C"] : ["B", "A", "C"]);
    expect(rows[2].average).toBeNull();
  }
});
it("weights shot conversion by attempts and ignores incomplete observations", () => {
  const { teams } = teamRecords([game, awayGame], StageFilter.League);
  const values = {
    shotsTotal: 10,
    shotsOnTarget: 6,
    possessionPercent: 55,
    corners: 3,
    fouls: 0,
    saves: null,
  };
  const away = { ...values, shotsTotal: 5, shotsOnTarget: null, fouls: null };
  const snapshots = new Map(
    [game, awayGame].map((match) => [
      match.id,
      { matchId: match.id, capturedAt: "2026-01-01T00:00:00Z", periods: [], home: values, away },
    ]),
  );
  const club = [teams[0]];
  expect(performanceLeaders(club, snapshots, Performance.Conversion)[0]).toMatchObject({
    sample: 2,
    value: 3 / 15,
  });
  expect(performanceLeaders(club, snapshots, Performance.Accuracy)[0]).toMatchObject({
    sample: 1,
    value: 0.6,
  });
  expect(performanceLeaders(club, snapshots, Performance.Fouls)[0]).toMatchObject({
    sample: 1,
    value: 0,
  });
  expect(performanceLeaders(club, snapshots, Performance.Saves)).toEqual([]);
  expect(performanceLeaders(club, snapshots, Performance.First)[0]).toMatchObject({
    sample: 1,
    value: 0,
  });
  expect(performanceLeaders(club, snapshots, Performance.Second)[0]).toMatchObject({
    sample: 1,
    value: 3,
  });
});
