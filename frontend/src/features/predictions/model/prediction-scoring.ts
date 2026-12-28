import type { PredictionScore } from "./prediction-score";

export const CORRECT_OUTCOME_POINTS = 10;
export const WRONG_OUTCOME_POINTS = 5;

/** Explains one pick in the browser. The server alone settles picks and builds the ranking. */
export function scorePrediction(pick: PredictionScore, result: PredictionScore) {
  const correctOutcome = Math.sign(pick.home - pick.away) === Math.sign(result.home - result.away);
  const goalDifference = Math.abs(pick.home - result.home) + Math.abs(pick.away - result.away);
  const base = correctOutcome ? CORRECT_OUTCOME_POINTS : WRONG_OUTCOME_POINTS;
  return { points: base - goalDifference, correctOutcome, goalDifference };
}
