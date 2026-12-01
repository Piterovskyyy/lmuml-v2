import { z } from "zod";
import { PREDICTION_MAX_GOALS } from "../model/prediction-score";

const scoreSchema = z.number().int().min(0).max(PREDICTION_MAX_GOALS);

export const predictionSchema = z.object({
  matchId: z.guid(),
  homeGoals: scoreSchema,
  awayGoals: scoreSchema,
});

export const scoredPredictionSchema = predictionSchema.extend({
  points: z.number().int().nullable(),
  provisionalPoints: z.number().int().optional(),
  homeTeamId: z.guid().optional(),
  awayTeamId: z.guid().optional(),
  requiresConfirmation: z.boolean().optional(),
});
