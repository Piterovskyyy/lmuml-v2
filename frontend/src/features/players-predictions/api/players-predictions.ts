import { z } from "zod";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { requestSignal } from "@/lib/request-signal";

import { scoredPredictionSchema } from "@/features/predictions/api/prediction-contract";

const playersPredictionsSchema = z.object({
  roundId: z.guid(),
  serverNow: z.iso.datetime({ offset: true }),
  players: z.array(
    z.object({
      id: z.guid(),
      displayName: z.string().min(1),
      isCurrentPlayer: z.boolean(),
      predictions: z.array(scoredPredictionSchema),
    }),
  ),
});

export type PlayersPredictions = z.infer<typeof playersPredictionsSchema>;
export type SharedPrediction = z.infer<typeof scoredPredictionSchema>;

export async function fetchPlayersPredictions(roundId: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/v1/player/betting-rounds/${encodeURIComponent(roundId)}/players-predictions`,
    {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: requestSignal(signal),
    },
  );
  if (!response.ok) throw new PlayerAccountError(response.status);
  const result = playersPredictionsSchema.parse(await response.json());
  if (result.roundId !== roundId) throw new Error("Unexpected predictions round");
  return result;
}
