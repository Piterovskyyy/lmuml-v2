export type PredictionScore = { home: number; away: number };
export type PredictionDraft = { home: string; away: string };
export type PredictionEntry = { draft: PredictionDraft; saved: PredictionScore | null };

export const PREDICTION_MAX_GOALS = 99;
export const PREDICTION_GOAL_DIGITS = String(PREDICTION_MAX_GOALS).length;
export const PREDICTION_GOAL_PATTERN = `[0-9]{1,${PREDICTION_GOAL_DIGITS}}`;

const completeGoal = new RegExp(`^${PREDICTION_GOAL_PATTERN}$`);

export function isPredictionGoalDraft(value: string): boolean {
  return value === "" || completeGoal.test(value);
}

export function draftFromScore(score: PredictionScore | null): PredictionDraft {
  return score ? { home: String(score.home), away: String(score.away) } : { home: "", away: "" };
}

export function scoreFromDraft(draft: PredictionDraft): PredictionScore | null {
  if (!completeGoal.test(draft.home) || !completeGoal.test(draft.away)) return null;
  return { home: Number(draft.home), away: Number(draft.away) };
}

export function draftChanged(draft: PredictionDraft, saved: PredictionScore | null): boolean {
  if (!saved) return draft.home !== "" || draft.away !== "";
  const score = scoreFromDraft(draft);
  return !score || score.home !== saved.home || score.away !== saved.away;
}
