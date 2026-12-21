import { expect, it } from "vitest";
import {
  PredictedOutcome,
  type GameStatistics,
  type PlayerStatistics,
} from "../api/prediction-statistics";
import {
  choiceBreakdown,
  hitDistribution,
  margins,
  trendData,
  TrendMetric,
  trendValue,
} from "./prediction-insights";

const counts = { settledPredictions: 6, exactScores: 1, correctOutcomes: 3 };
const analysis = {
  choices: [
    { outcome: PredictedOutcome.Draw, homeWins: 1, draws: 1, awayWins: 0 },
    { outcome: PredictedOutcome.Away, homeWins: 0, draws: 0, awayWins: 0 },
    { outcome: PredictedOutcome.Home, homeWins: 2, draws: 1, awayWins: 1 },
  ],
  oneGoalOff: 2,
  twoGoalsOff: 1,
  predictedGoals: 15,
  actualGoals: 13,
};

it("uses the chosen result as denominator and distinguishes no picks from misses", () => {
  expect(choiceBreakdown(analysis)).toMatchObject([
    { total: 4, hits: 2, accuracy: 0.5 },
    { total: 2, hits: 1, accuracy: 0.5 },
    { total: 0, hits: 0, accuracy: null },
  ]);
});
it("counts each settled pick once including exact scores", () => {
  expect(hitDistribution(counts).map((row) => row.count)).toEqual([1, 2, 3]);
  expect(margins(counts, analysis).map((row) => row.count)).toEqual([1, 2, 1, 2]);
});
it("aligns by round number, retains negative points, and leaves skipped rounds empty", () => {
  const game: GameStatistics = {
    ...counts,
    seasonName: "Liga",
    playersWithSettledPredictions: 2,
    rounds: [1, 2, 3].map((number) => ({ ...counts, number, name: "Runda " + number, points: 9 })),
  };
  const player: PlayerStatistics = {
    seasonName: "Liga",
    totals: { ...counts, points: -3 },
    rounds: [
      { ...counts, id: "3", name: "Runda 3", number: 3, points: -3 },
      { ...counts, id: "1", name: "Runda 1", number: 1, points: 0 },
    ],
  };
  const rows = trendData(game, player, TrendMetric.Points);
  expect(rows.map((row) => row.mine)).toEqual([0, null, -0.5]);
  expect(rows[0].group).toBe(1.5);
  expect(trendValue(TrendMetric.Points, rows[1].mine)).toBe("—");
  expect(trendData(game, undefined, TrendMetric.Outcome)[0].group).toBe(0.5);
});
