import { leagueForm, leagueRecords } from "./league-insights";
import { barRanking, raceSteps, raceSeries, RaceMetric } from "./league-race";
import { buildLeagueTable } from "@/features/matches/model/league-table";
import { collectLeagueProgress } from "./league-progress";
import { expect, it } from "vitest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { LEAGUE_TEAM_COUNT } from "@/features/matches/model/competition-stage";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import { buildLeaguePlacementHistory, leagueMatchday } from "./league-placement-history";

const missingScore = { home: null, away: null };
const halfLeague = LEAGUE_TEAM_COUNT / 2;

function team(index: number) {
  return { id: `team-${index}`, name: `Klub ${index}`, logoUrl: null };
}

function matchday(day: number): FootballMatch[] {
  return Array.from({ length: halfLeague }, (_, fixture) => ({
    id: `${day}-${fixture}`,
    tournamentRound: `League Stage - ${day}`,
    kickoffAt: null,
    status: {
      state: MatchState.Finished,
      finishType: FinishType.RegulationTime,
      elapsedMinutes: 90,
      extraMinutes: null,
    },
    homeTeam: team(fixture),
    awayTeam: team(halfLeague + ((fixture + day - 1) % halfLeague)),
    scores: {
      total: { home: 2, away: 1 },
      regulationTime: { home: 2, away: 1 },
      halfTime: missingScore,
      extraTime: missingScore,
      penalties: missingScore,
    },
    homeWinner: true,
    awayWinner: false,
  }));
}

it("parses league matchdays without assigning a number to other rounds", () => {
  const fixture = matchday(3)[0];
  expect(leagueMatchday(fixture)).toBe(3);
  for (const tournamentRound of [null, "League Stage", "League Stage - 0", "Play-offs - 1"]) {
    expect(leagueMatchday({ ...fixture, tournamentRound })).toBeNull();
  }
});

it("recalculates positions after each complete round, keeping ties and excluding other rounds", () => {
  const first = matchday(1);
  const second = matchday(2);
  second[0].scores.regulationTime = { home: 0, away: 3 };
  const qualifier = { ...first[0], id: "qualifier", tournamentRound: "Play-offs" };
  const history = buildLeaguePlacementHistory([
    ...second,
    qualifier,
    ...matchday(3).slice(1),
    ...first,
  ]);

  expect(history.map(({ matchday }) => matchday)).toEqual([1, 2]);
  expect(history[0].positions.size).toBe(LEAGUE_TEAM_COUNT);
  expect(history[0].sharedPositions).toBe(true);
  expect(history.map(({ positions }) => positions.get(team(0).id))).toEqual([1, 19]);
});

it("requires every prior matchday and the same clubs in every included round", () => {
  const first = matchday(1);
  const second = matchday(2);
  const third = matchday(3);
  expect(buildLeaguePlacementHistory([...first, ...third])).toHaveLength(1);
  second[0].homeTeam = team(LEAGUE_TEAM_COUNT);
  expect(buildLeaguePlacementHistory([...first, ...second, ...third])).toHaveLength(1);
  second[0].homeTeam = second[1].homeTeam;
  expect(buildLeaguePlacementHistory([...first, ...second, ...third])).toHaveLength(1);
  expect(buildLeaguePlacementHistory(third)).toEqual([]);
});

it("requires a resolved regulation result or a complete awarded result", () => {
  const first = matchday(1);
  const second = matchday(2);
  const fixture = second[0];
  fixture.status.state = MatchState.Live;
  expect(buildLeaguePlacementHistory([...first, ...second])).toHaveLength(1);

  fixture.status.state = MatchState.Finished;
  fixture.scores.regulationTime = { home: null, away: 1 };
  expect(buildLeaguePlacementHistory([...first, ...second])).toHaveLength(1);

  fixture.status.state = MatchState.Awarded;
  expect(buildLeaguePlacementHistory([...first, ...second])).toHaveLength(2);
  fixture.scores.total = { home: 2, away: null };
  expect(buildLeaguePlacementHistory([...first, ...second])).toHaveLength(1);
});

it("counts the same results in the table and the progress chart", () => {
  const [awarded, incomplete] = matchday(1);
  awarded.status.state = MatchState.Awarded;
  awarded.scores.regulationTime = missingScore;
  awarded.scores.total = { home: 3, away: 0 };
  incomplete.scores.regulationTime = missingScore;
  const matches = [awarded, incomplete];

  const table = buildLeagueTable(matches);
  const progress = collectLeagueProgress(matches);
  const awardedRow = table.rows.find(({ team }) => team.id === awarded.homeTeam.id);
  const incompleteRow = table.rows.find(({ team }) => team.id === incomplete.homeTeam.id);
  const points = progress.clubs.find(({ team }) => team.id === awarded.homeTeam.id)?.results.get(1);
  expect(awardedRow).toMatchObject({ played: 1, points: 3, goalsFor: 3 });
  expect(points).toEqual({ awarded: true, points: 3, goalsFor: 3, goalsAgainst: 0 });
  expect(incompleteRow).toMatchObject({ played: 0, points: 0 });
  expect(progress.clubs.find(({ team }) => team.id === incomplete.homeTeam.id)?.results.size).toBe(
    0,
  );
});

it("follows all clubs across complete rounds, preserving opponents, ties and point totals when highlighting teams", () => {
  const first = matchday(1);
  const second = matchday(2);
  second[0].scores.regulationTime = { home: 0, away: 3 };
  const steps = raceSteps(
    buildLeaguePlacementHistory([...second, ...first, ...matchday(3).slice(1)]),
  );
  expect(steps).toHaveLength(2);
  expect(steps[0].goals).toBe(54);
  expect(steps[0].risers).toHaveLength(0);
  expect(steps[1].fallers[0]).toMatchObject({ team: team(0), change: -18 });
  expect(steps[1].byId.get(team(19).id)?.result).toMatchObject({
    opponent: team(0),
    scored: 3,
    conceded: 0,
  });
  const pins = [team(0).id, team(19).id];
  expect(raceSeries(steps, RaceMetric.Position, pins, false)).toHaveLength(36);
  const selected = raceSeries(steps, RaceMetric.Points, pins, true);
  expect(selected).toHaveLength(2);
  expect(selected.find((entry) => entry.index === 0)?.values).toEqual([3, 3]);
  expect(selected.find((entry) => entry.index === 1)?.values).toEqual([0, 3]);
  expect(raceSeries(steps, RaceMetric.Difference, [team(0).id], true)[0].values).toEqual([1, -2]);
});

it("uses the ordered cutoff slots even with shared ranks and drops older games from recent form", () => {
  const fourth = matchday(4);
  fourth[0].scores.regulationTime = { home: 0, away: 0 };
  const steps = raceSteps(
    buildLeaguePlacementHistory([...matchday(1), ...matchday(2), ...matchday(3), ...fourth]),
  );
  expect(steps[0]).toMatchObject({ direct: 3, playoff: 0 });
  expect(steps[0].byId.get(team(0).id)).toMatchObject({ recent: 3, topEight: 0, topTwentyFour: 3 });
  expect(steps[3].byId.get(team(0).id)).toMatchObject({
    points: 10,
    recent: 7,
    topEight: -2,
    topTwentyFour: 10,
    efficiency: 83,
  });
  const form = leagueForm(steps);
  expect(form.span).toBe(2);
  expect(form.falling[0]).toMatchObject({ team: team(0), earlier: 6, recent: 4, delta: -2 });
  expect(form.rising[0]).toMatchObject({ team: team(21), delta: 1 });
  expect(leagueForm(steps.slice(0, 1)).rising).toEqual([]);
});

it("ranks bars by the correct direction, shares tied ranks and retains league ranks when filtered", () => {
  const day = raceSteps(buildLeaguePlacementHistory(matchday(1)))[0];
  for (const metric of Object.values(RaceMetric)) {
    const bars = barRanking(day, metric, [], false);
    expect(bars[0].team).toEqual(team(0));
    expect(bars[0].rank).toEqual(1);
    expect(bars[17].rank).toEqual(1);
    expect(bars[18].rank).toEqual(19);
    expect(bars.every((bar) => bar.width >= 0 && bar.width + bar.offset <= 100.0001)).toBe(true);
  }
  // Places are labelled with points, so teams with equal points get equal bars.
  const places = barRanking(day, RaceMetric.Position, [], false);
  expect(places.map(({ width }) => width)).toEqual(
    barRanking(day, RaceMetric.Points, [], false).map(({ width }) => width),
  );
  const isolated = barRanking(day, RaceMetric.Difference, [team(18).id], true);
  expect(isolated).toMatchObject([{ rank: 19, zero: 50, offset: 0, width: 50, value: -1 }]);
});

it("credits comebacks from both sides, skips invalid half scores and compares upsets to the previous table", () => {
  const first = matchday(1);
  first[0].scores.halfTime = { home: 0, away: 1 };
  first[1].scores.halfTime = { home: 0, away: 2 };
  const second = matchday(2);
  second[0].scores.halfTime = { home: 1, away: 0 };
  second[0].scores.regulationTime = { home: 1, away: 2 };
  const records = leagueRecords(raceSteps(buildLeaguePlacementHistory([...first, ...second])));
  expect(records.halfGames).toBe(2);
  expect(records.rescued.map((row) => row.value)).toEqual([3, 3]);
  expect(records.dropped.map((row) => row.value)).toEqual([3, 3]);
  expect(records.surprises).toMatchObject([{ team: team(19), value: 18 }]);
  expect(records.climbs[0]).toMatchObject({ team: team(19), value: 1 });
  expect(records.falls[0]).toMatchObject({ team: team(0), value: 18 });
  expect(records.closeRounds.map((day) => day.close)).toEqual([18, 18]);
});

it("counts the longest completed streak and distinguishes draws from wins", () => {
  const rounds = [1, 2, 3, 4].map(matchday);
  rounds[2][0].scores.regulationTime = { home: 1, away: 1 };
  const records = leagueRecords(raceSteps(buildLeaguePlacementHistory(rounds.flat())));
  const isClub = (entry: { team: { id: string } }) => entry.team.id === team(0).id;
  expect(records.wins.find(isClub)).toMatchObject({ value: 2 });
  expect(records.unbeaten.find(isClub)).toMatchObject({ value: 4 });
  expect(records.rescued).toEqual([]);
  expect(records.halfGames).toBe(0);
});

it("keeps a missing matchday and marks tied clubs on both sides of the qualifying cuts", () => {
  const progress = collectLeagueProgress([...matchday(1), ...matchday(3)]);
  expect(progress.matchdays).toEqual([1, 2, 3]);
  const [day] = raceSteps(buildLeaguePlacementHistory(matchday(1)));
  expect(day.rows[0].disputedRange).toBe("1–18, strefa nierozstrzygnięta");
  expect(day.rows[18].disputedRange).toBe("19–36, strefa nierozstrzygnięta");
});
