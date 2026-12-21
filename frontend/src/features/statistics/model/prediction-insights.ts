import {
  PredictedOutcome,
  type GameStatistics,
  type PlayerStatistics,
  type PredictionAnalysis,
  type PredictionCounts,
} from "../api/prediction-statistics";
import { statisticsLabels } from "./statistics-labels";

export const percent = new Intl.NumberFormat("pl-PL", {
  style: "percent",
  maximumFractionDigits: 1,
});
export const decimal = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });

export function hitDistribution({
  settledPredictions,
  correctOutcomes,
  exactScores,
}: PredictionCounts) {
  return [
    { kind: "exact", label: "Dokładne wyniki", count: exactScores },
    { kind: "outcome", label: "Tylko 1/X/2", count: correctOutcomes - exactScores },
    { kind: "miss", label: "Nietrafione", count: settledPredictions - correctOutcomes },
  ];
}

const labels = {
  [PredictedOutcome.Home]: "Gospodarze",
  [PredictedOutcome.Draw]: "Remis",
  [PredictedOutcome.Away]: "Goście",
};

export function choiceBreakdown(analysis: PredictionAnalysis) {
  return Object.values(PredictedOutcome).map((outcome, index) => {
    const choice = analysis.choices.find((row) => row.outcome === outcome)!;
    const counts = [choice.homeWins, choice.draws, choice.awayWins];
    const total = counts.reduce((sum, n) => sum + n, 0);
    return {
      outcome,
      label: labels[outcome],
      counts,
      total,
      hits: counts[index],
      accuracy: total ? counts[index] / total : null,
    };
  });
}

export function margins(totals: PredictionCounts, analysis: PredictionAnalysis) {
  const { exactScores, settledPredictions } = totals;
  const { oneGoalOff, twoGoalsOff } = analysis;
  return [
    { label: "0", count: exactScores },
    { label: "1", count: oneGoalOff },
    { label: "2", count: twoGoalsOff },
    { label: "3+", count: settledPredictions - exactScores - oneGoalOff - twoGoalsOff },
  ];
}

export enum TrendMetric {
  Outcome = "correctOutcomes",
  Exact = "exactScores",
  Points = "points",
  Volume = "settledPredictions",
}
export const trendLabels: Record<TrendMetric, string> = {
  [TrendMetric.Outcome]: statisticsLabels.outcomeAccuracy,
  [TrendMetric.Exact]: statisticsLabels.exactScores,
  [TrendMetric.Points]: "Punkty za typ",
  [TrendMetric.Volume]: statisticsLabels.settledPredictions,
};

type Round = NonNullable<GameStatistics["rounds"]>[number];
function measure(round: Round | undefined, metric: TrendMetric) {
  if (!round?.settledPredictions) return null;
  const value = round[metric];
  if (value === undefined) return null;
  return metric === TrendMetric.Volume ? value : value / round.settledPredictions;
}
export function trendData(
  data: GameStatistics,
  personal: PlayerStatistics | undefined,
  metric: TrendMetric,
) {
  const mine = new Map(personal?.rounds.map((row) => [row.number, row]));
  return (data.rounds ?? [])
    .filter((round) => round.settledPredictions > 0)
    .map((round) => ({
      name: round.name,
      number: round.number,
      group: measure(round, metric),
      mine: measure(mine.get(round.number), metric),
    }));
}
export function trendValue(metric: TrendMetric, value: number | null) {
  if (value === null) return "—";
  if (metric === TrendMetric.Points) return decimal.format(value) + " pkt";
  if (metric === TrendMetric.Volume) return decimal.format(value);
  return percent.format(value);
}
