import { z } from "zod";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { requestSignal } from "@/lib/request-signal";

const namedPlayer = z.object({ displayName: z.string().min(1) });
const points = z.number().int();
const roundRecapSchema = z.object({
  round: z.object({ id: z.guid(), number: z.number().int().positive(), name: z.string().min(1) }),
  winners: z.array(namedPlayer.extend({ points })),
  biggestClimbers: z.array(namedPlayer.extend({ placesGained: z.number().int().positive() })),
  personal: z
    .object({
      points,
      position: z.number().int().positive().optional(),
      previousPosition: z.number().int().positive().nullable().optional(),
      bestMatch: z.object({
        matchId: z.guid(),
        homeTeamName: z.string().min(1),
        awayTeamName: z.string().min(1),
        points,
      }),
    })
    .nullable(),
});

const responseSchema = z.object({ recap: roundRecapSchema.nullable() });

export type RoundRecap = z.infer<typeof roundRecapSchema>;

export async function fetchRoundRecap(seasonCode: string, signal: AbortSignal) {
  const response = await fetch(`/api/v1/seasons/${encodeURIComponent(seasonCode)}/round-recap`, {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    headers: { Accept: "application/json" },
    signal: requestSignal(signal),
  });
  if (!response.ok) throw new PlayerAccountError(response.status);
  return responseSchema.parse(await response.json()).recap;
}
