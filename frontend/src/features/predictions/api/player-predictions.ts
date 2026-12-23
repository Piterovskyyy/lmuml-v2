import { z } from "zod";
import { PlayerAccountError } from "@/features/account/api/player-account";

import { PredictionWriteStatus } from "../model/prediction-status";
import {
  nextGoalScenarioSchema,
  predictionSchema,
  scoredPredictionSchema,
} from "./prediction-contract";
const serverNow = z.iso.datetime({ offset: true });
const outcomeCountSchema = z.object({
  matchId: z.guid(),
  home: z.number().int().nonnegative(),
  draw: z.number().int().nonnegative(),
  away: z.number().int().nonnegative(),
});
const roundPredictionsSchema = z.object({
  predictions: z.array(
    scoredPredictionSchema.extend({
      revision: z.guid(),
      nextGoal: nextGoalScenarioSchema.optional(),
    }),
  ),
  outcomeCounts: z.array(outcomeCountSchema).default([]),
  serverNow,
});
const withdrawalStatus = z.enum([
  PredictionWriteStatus.Withdrawn,
  PredictionWriteStatus.Locked,
  PredictionWriteStatus.NotInRound,
  PredictionWriteStatus.PredictionChanged,
]);
const rejectionReason = z.enum([
  PredictionWriteStatus.Locked,
  PredictionWriteStatus.NotInRound,
  PredictionWriteStatus.ParticipantsChanged,
  PredictionWriteStatus.PredictionChanged,
]);
const savedPredictionsSchema = z.object({
  saved: z.array(predictionSchema.extend({ revision: z.guid() })),
  rejected: z.array(z.object({ matchId: z.guid(), reason: rejectionReason })),
  serverNow,
});
const withdrawnPredictionSchema = z.object({
  status: withdrawalStatus,
  serverNow,
});
const withdrawnPredictionsSchema = z.object({
  results: z.array(z.object({ matchId: z.guid(), status: withdrawalStatus })),
  serverNow,
});

export type PlayerPrediction = z.infer<typeof predictionSchema>;
export type PredictionParticipants = { homeTeamId: string; awayTeamId: string };
export type SubmittedPrediction = PlayerPrediction &
  PredictionParticipants & { expectedRevision: string | null };
export type PredictionWithdrawal = { matchId: string; expectedRevision: string };
export type ScoredPlayerPrediction = z.infer<typeof roundPredictionsSchema>["predictions"][number];
export type MatchPredictionOutcome = z.infer<typeof outcomeCountSchema>;
export type PredictionRejection = z.infer<typeof savedPredictionsSchema>["rejected"][number];

async function request(roundId: string, options: RequestInit, endpoint?: string, query = "") {
  const timeout = AbortSignal.timeout(12_000);
  const endpointPath = endpoint ? "/" + encodeURIComponent(endpoint) : "";
  const response = await fetch(
    `/api/v1/player/betting-rounds/${encodeURIComponent(roundId)}/predictions${endpointPath}${query}`,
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

export enum PredictionChangeAction {
  Initial = "INITIAL",
  Saved = "SAVED",
  Changed = "CHANGED",
  Withdrawn = "WITHDRAWN",
}

const predictionChanges = z.array(
  z.object({
    action: z.enum(PredictionChangeAction),
    recordedAt: z.iso.datetime({ offset: true }).nullish(),
    homeName: z.string().min(1),
    awayName: z.string().min(1),
    homeGoals: z.int().min(0).max(99),
    awayGoals: z.int().min(0).max(99),
  }),
);
export type PredictionChange = z.infer<typeof predictionChanges>[number];

export async function fetchPredictionChanges(
  roundId: string,
  playerId: string,
  signal: AbortSignal,
) {
  const payload = await request(
    roundId,
    {
      headers: { Accept: "application/json", "X-Expected-Player": playerId },
      signal,
    },
    "history",
  );
  return predictionChanges.parse(payload);
}

export async function fetchPlayerPredictions(
  roundId: string,
  playerId: string,
  signal: AbortSignal,
) {
  const payload = await request(roundId, {
    headers: { Accept: "application/json", "X-Expected-Player": playerId },
    signal,
  });
  return roundPredictionsSchema.parse(payload);
}

export async function savePlayerPredictions(
  roundId: string,
  csrfToken: string,
  predictions: SubmittedPrediction[],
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
  { matchId, expectedRevision }: PredictionWithdrawal,
  csrfToken: string,
) {
  const payload = await request(
    roundId,
    { method: "DELETE", headers: { Accept: "application/json", "X-CSRF-TOKEN": csrfToken } },
    matchId,
    `?${new URLSearchParams({ expectedRevision })}`,
  );
  return withdrawnPredictionSchema.parse(payload);
}

export async function withdrawPlayerPredictions(
  roundId: string,
  withdrawals: PredictionWithdrawal[],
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
      body: JSON.stringify({ withdrawals }),
    },
    "withdrawals",
  );
  const response = withdrawnPredictionsSchema.parse(payload);
  if (
    response.results.length !== withdrawals.length ||
    response.results.some(
      ({ matchId }, index) => matchId.toLowerCase() !== withdrawals[index].matchId.toLowerCase(),
    )
  ) {
    throw new Error("Unexpected matches in the withdrawal response");
  }
  return response;
}
