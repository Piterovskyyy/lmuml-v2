import { expect, it } from "vitest";
import { Consensus, type SettledPick } from "../api/prediction-statistics";
import {
  clubRecords,
  crowdChoices,
  radarValues,
  rankClubs,
  scoreMap,
  streaks,
} from "./personal-dashboard";

function pick(overrides: Partial<SettledPick> = {}): SettledPick {
  return {
    matchId: "a",
    round: 1,
    home: 2,
    away: 1,
    points: 0,
    correctOutcome: false,
    exactScore: false,
    consensus: Consensus.TooFew,
    ...overrides,
  };
}

it("keeps the active streak separate from the longest runs", () => {
  const hit = pick({ correctOutcome: true });
  const exact = pick({ correctOutcome: true, exactScore: true });
  expect(streaks([])).toEqual({ hits: 0, misses: 0, best: 0, worst: 0 });
  expect(streaks([hit, exact, pick(), pick(), pick(), hit])).toEqual({
    hits: 1,
    misses: 0,
    best: 2,
    worst: 3,
  });
});

it("excludes undecided and small samples from both sides of the comparison", () => {
  const upset = pick({ consensus: Consensus.Against, correctOutcome: true });
  const miss = pick({ consensus: Consensus.Against });
  const common = pick({ consensus: Consensus.With, correctOutcome: true });
  expect(crowdChoices([pick(), pick({ consensus: Consensus.Split }), upset, miss, common])).toEqual(
    { eligible: 3, against: [upset, miss], hits: [upset], withGroup: [common] },
  );
});

it("groups high scores for display while preserving the exact favorite and tied scores", () => {
  const four = pick({ home: 4, away: 6 });
  const five = pick({ home: 5, away: 6 });
  const result = scoreMap([four, five, five, pick(), pick()]);
  expect(result.grid[4][4]).toEqual([four, five, five]);
  expect(result.grid[2][1]).toHaveLength(2);
  expect(result).toMatchObject({ top: 2, max: 3, favorite: ["5 : 6", "2 : 1"] });
  expect(scoreMap([])).toMatchObject({ top: 0, max: 1, favorite: [] });
});

it("combines home and away picks per club and ignores missing matches", () => {
  const team = (name: string) => ({ id: name, name, logoUrl: null });
  const matches = new Map([
    ["a", { homeTeam: team("A"), awayTeam: team("B") }],
    ["b", { homeTeam: team("C"), awayTeam: team("A") }],
  ]);
  const rows = clubRecords(
    [
      pick({ points: 10, exactScore: true, correctOutcome: true }),
      pick({ matchId: "b", points: -2 }),
      pick({ matchId: "absent" }),
    ],
    matches,
  );
  expect(rows[0]).toMatchObject({ points: 8, hits: 1, exact: 1 });
  expect(rankClubs(rows, true).map((row) => row.team.name)).toEqual(["C", "A", "B"]);
  expect(rankClubs(rows, false).map((row) => row.team.name)).toEqual(["B", "A", "C"]);
});

it("includes exact scores in the one-goal tolerance and omits unavailable radar data", () => {
  const totals = { settledPredictions: 4, exactScores: 1, correctOutcomes: 3 };
  const analysis = {
    choices: [],
    oneGoalOff: 1,
    twoGoalsOff: 0,
    predictedGoals: 8,
    actualGoals: 7,
    correctHomeGoals: 2,
    correctAwayGoals: 1,
  };
  expect(radarValues(totals, analysis)).toEqual([0.75, 0.25, 0.5, 0.25, 0.5]);
  expect(radarValues({ ...totals, settledPredictions: 0 }, analysis)).toBeNull();
  expect(radarValues(totals, { ...analysis, correctAwayGoals: undefined })).toBeNull();
});
