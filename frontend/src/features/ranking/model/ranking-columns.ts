import { RankingSort } from "../api/player-ranking";

export enum RankingMetric {
  ExactScores = "exactScores",
  CorrectOutcomes = "correctOutcomes",
  SettledPredictions = "settledPredictions",
  Points = "points",
}

export const metricLabels = {
  [RankingMetric.ExactScores]: "Dokładne wyniki",
  [RankingMetric.CorrectOutcomes]: "Trafione 1/X/2",
  [RankingMetric.SettledPredictions]: "Rozliczone typy",
  [RankingMetric.Points]: "Punkty",
} as const satisfies Record<RankingMetric, string>;

export const rankingModes = {
  [RankingSort.Points]: {
    label: metricLabels[RankingMetric.Points],
    metric: RankingMetric.Points,
    tiebreak: RankingMetric.ExactScores,
    order: "Decydują punkty, potem liczba dokładnych wyników.",
  },
  [RankingSort.ExactScores]: {
    label: metricLabels[RankingMetric.ExactScores],
    metric: RankingMetric.ExactScores,
    tiebreak: RankingMetric.Points,
    order: "Decyduje liczba dokładnych wyników, potem punkty.",
  },
  [RankingSort.Outcomes]: {
    label: "1/X/2",
    metric: RankingMetric.CorrectOutcomes,
    tiebreak: RankingMetric.Points,
    order: "Decyduje liczba trafień 1/X/2, potem punkty.",
  },
} as const satisfies Record<
  RankingSort,
  { label: string; metric: RankingMetric; tiebreak: RankingMetric; order: string }
>;
