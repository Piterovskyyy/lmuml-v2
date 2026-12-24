import { z } from "zod";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { requestSignal } from "@/lib/request-signal";

const resultCounts = z.object({
  settledPredictions: z.number().int().nonnegative(),
  exactScores: z.number().int().nonnegative(),
  correctOutcomes: z.number().int().nonnegative(),
});

export enum PredictedOutcome {
  Home = "HOME",
  Draw = "DRAW",
  Away = "AWAY",
}

const count = z.int().nonnegative();
const analysisSchema = z.object({
  choices: z
    .array(
      z.object({
        outcome: z.enum(PredictedOutcome),
        homeWins: count,
        draws: count,
        awayWins: count,
      }),
    )
    .length(3)
    .refine((rows) => new Set(rows.map((row) => row.outcome)).size === 3),
  oneGoalOff: count,
  twoGoalsOff: count,
  predictedGoals: count,
  actualGoals: count,
  correctHomeGoals: count.optional(),
  correctAwayGoals: count.optional(),
});

export type PredictionAnalysis = z.infer<typeof analysisSchema>;
export type PredictionCounts = z.infer<typeof resultCounts>;

const gameStatisticsSchema = resultCounts.extend({
  seasonName: z.string().min(1),
  analysis: analysisSchema.optional(),
  playersWithSettledPredictions: z.number().int().nonnegative(),
  sharedCutoff: z.boolean().optional(),
  leaders: z
    .array(
      z.object({
        position: z.number().int().positive(),
        displayName: z.string().min(1),
        points: z.number().int(),
      }),
    )
    .optional(),
  rounds: z
    .array(
      resultCounts.extend({
        points: z.int().optional(),
        number: z.number().int().positive(),
        name: z.string().min(1),
      }),
    )
    .optional(),
});

const playerTotals = resultCounts.extend({ points: z.number().int() });
export enum Consensus {
  With = "WITH_MAJORITY",
  Against = "AGAINST_MAJORITY",
  Split = "SPLIT",
  TooFew = "TOO_FEW",
  Unknown = "UNKNOWN",
}
const predictionHistorySchema = z.object({
  standings: z.array(
    z.object({
      round: z.int().positive(),
      position: z.int().positive(),
      players: z.int().positive(),
      points: z.int(),
    }),
  ),
  picks: z.array(
    z.object({
      matchId: z.guid(),
      round: z.int().positive(),
      home: count,
      away: count,
      points: z.int(),
      resultHome: count.optional(),
      resultAway: count.optional(),
      correctOutcome: z.boolean(),
      exactScore: z.boolean(),
      consensus: z.enum(Consensus).catch(Consensus.Unknown),
    }),
  ),
});
export type PredictionHistory = z.infer<typeof predictionHistorySchema>;
export type SettledPick = PredictionHistory["picks"][number];

const playerStatisticsSchema = z.object({
  history: predictionHistorySchema.optional(),
  seasonName: z.string().min(1),
  analysis: analysisSchema.optional(),
  totals: playerTotals,
  rounds: z.array(
    playerTotals.extend({
      id: z.guid(),
      number: z.number().int().positive(),
      name: z.string().min(1),
    }),
  ),
});

export type GameStatistics = z.infer<typeof gameStatisticsSchema>;
export type PlayerStatistics = z.infer<typeof playerStatisticsSchema>;

async function readStatistics(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    headers: { Accept: "application/json" },
    signal: requestSignal(signal),
  });
  if (!response.ok) throw new PlayerAccountError(response.status);
  return response.json();
}

export async function fetchGameStatistics(seasonCode: string, signal: AbortSignal) {
  return gameStatisticsSchema.parse(
    await readStatistics(
      `/api/v1/seasons/${encodeURIComponent(seasonCode)}/prediction-statistics`,
      signal,
    ),
  );
}

export async function fetchPlayerStatistics(seasonCode: string, signal: AbortSignal) {
  return playerStatisticsSchema.parse(
    await readStatistics(
      `/api/v1/player/seasons/${encodeURIComponent(seasonCode)}/statistics`,
      signal,
    ),
  );
}
