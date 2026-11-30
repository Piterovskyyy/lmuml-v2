import { z } from "zod";
import { PlayerAccountError } from "@/features/account/api/player-account";

const scoreSchema = z.number().int().min(0).max(99);
const predictionSchema = z.object({
  matchId: z.guid(),
  homeGoals: scoreSchema,
  awayGoals: scoreSchema,
});
const serverNow = z.iso.datetime({ offset: true });
const outcomeCountSchema = z.object({
  matchId: z.guid(),
  home: z.number().int().nonnegative(),
  draw: z.number().int().nonnegative(),
  away: z.number().int().nonnegative(),
});
const roundPredictionsSchema = z.object({
  predictions: z.array(
    predictionSchema.extend({
      points: z.number().int().nullable(),
      provisionalPoints: z.number().int().optional(),
    }),
  ),
  outcomeCounts: z.array(outcomeCountSchema).default([]),
  serverNow,
});
const savedPredictionsSchema = z.object({
  saved: z.array(predictionSchema),
  rejected: z.array(z.object({ matchId: z.guid(), reason: z.enum(["LOCKED", "NOT_IN_ROUND"]) })),
  serverNow,
});
const withdrawalStatus = z.enum(["WITHDRAWN", "LOCKED", "NOT_IN_ROUND"]);
const withdrawnPredictionSchema = z.object({
  status: withdrawalStatus,
  serverNow,
});
const withdrawnPredictionsSchema = z.object({
  results: z.array(z.object({ matchId: z.guid(), status: withdrawalStatus })),
  serverNow,
});

export type PlayerPrediction = z.infer<typeof predictionSchema>;
export type ScoredPlayerPrediction = z.infer<typeof roundPredictionsSchema>["predictions"][number];
export type MatchPredictionOutcome = z.infer<typeof outcomeCountSchema>;
export type PredictionRejection = z.infer<typeof savedPredictionsSchema>["rejected"][number];

async function request(roundId: string, options: RequestInit, endpoint?: string) {
  const timeout = AbortSignal.timeout(12_000);
  const endpointPath = endpoint ? "/" + encodeURIComponent(endpoint) : "";
  const response = await fetch(
    `/api/v1/player/betting-rounds/${encodeURIComponent(roundId)}/predictions${endpointPath}`,
    {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      ...options,
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    },
  );
  if (!response.ok) throw new PlayerAccountError(response.status);
  return response.json();
}

export async function fetchPlayerPredictions(roundId: string, signal: AbortSignal) {
  const payload = await request(roundId, { headers: { Accept: "application/json" }, signal });
  return roundPredictionsSchema.parse(payload);
}

export async function savePlayerPredictions(
  roundId: string,
  csrfToken: string,
  predictions: PlayerPrediction[],
) {
  const payload = await request(roundId, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-CSRF-TOKEN": csrfToken,
    },
    body: JSON.stringify({ predictions }),
  });
  return savedPredictionsSchema.parse(payload);
}

export async function withdrawPlayerPrediction(
  roundId: string,
  matchId: string,
  csrfToken: string,
) {
  const payload = await request(
    roundId,
    { method: "DELETE", headers: { Accept: "application/json", "X-CSRF-TOKEN": csrfToken } },
    matchId,
  );
  return withdrawnPredictionSchema.parse(payload);
}

export async function withdrawPlayerPredictions(
  roundId: string,
  matchIds: string[],
  csrfToken: string,
) {
  const payload = await request(
    roundId,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-CSRF-TOKEN": csrfToken,
      },
      body: JSON.stringify({ matchIds }),
    },
    "withdrawals",
  );
  const response = withdrawnPredictionsSchema.parse(payload);
  if (
    response.results.length !== matchIds.length ||
    response.results.some(({ matchId }, index) => matchId !== matchIds[index])
  ) {
    throw new Error("Unexpected matches in the withdrawal response");
  }
  return response;
}
