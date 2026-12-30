import { z } from "zod";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { requestSignal } from "@/lib/request-signal";
import { serverClockOffset, type ServerAnswer } from "@/lib/server-clock";

const roundSchema = z.object({
  id: z.guid(),
  number: z.number().int().positive(),
  name: z.string().min(1),
});

const placeAfterGoalSchema = z.object({
  position: z.number().int().positive(),
  points: z.number().int(),
});

/** The signed-in player's place in the live ranking after one more goal in a match. */
const nextGoalSchema = z.object({
  matchId: z.guid(),
  /** The score the answer starts from. */
  homeGoals: z.number().int().nonnegative(),
  awayGoals: z.number().int().nonnegative(),
  home: placeAfterGoalSchema,
  away: placeAfterGoalSchema,
});

export const playerRankingSchema = z.object({
  seasonName: z.string().min(1),
  rounds: z.array(roundSchema),
  roundId: z.guid().nullable(),
  throughRoundId: z.guid().nullable().optional(),
  latestScoredRound: roundSchema.nullable().optional(),
  fixturesCapturedAt: z.iso.datetime({ offset: true }).nullable().optional(),
  fixturesRevision: z.int().nonnegative().optional(),
  refreshKickoffs: z.array(z.iso.datetime({ offset: true })).optional(),
  projectedEntries: z
    .array(
      z.object({
        position: z.number().int().positive(),
        officialPosition: z.number().int().positive().nullable(),
        playerId: z.guid().optional(),
        displayName: z.string().min(1),
        points: z.number().int(),
        livePoints: z.number().int(),
        livePredictions: z.number().int().nonnegative(),
        exactScores: z.number().int().nonnegative(),
        correctOutcomes: z.number().int().nonnegative(),
        isCurrentPlayer: z.boolean(),
      }),
    )
    .optional(),
  nextGoals: z.array(nextGoalSchema).optional(),
  liveEntries: z
    .array(
      z.object({
        displayName: z.string().min(1),
        points: z.number().int(),
        predictions: z.number().int().positive(),
        isCurrentPlayer: z.boolean(),
      }),
    )
    .optional(),
  entries: z.array(
    z.object({
      position: z.number().int().positive(),
      playerId: z.guid().optional(),
      displayName: z.string().min(1),
      points: z.number().int(),
      latestRoundPoints: z.number().int().nullable().optional(),
      exactScores: z.number().int().nonnegative(),
      correctOutcomes: z.number().int().nonnegative(),
      settledPredictions: z.number().int().positive(),
      isCurrentPlayer: z.boolean(),
    }),
  ),
});

export type PlayerRanking = z.infer<typeof playerRankingSchema> & ServerAnswer;
export type NextGoalPlaces = z.infer<typeof nextGoalSchema>;
export enum RankingSort {
  Points = "POINTS",
  ExactScores = "EXACT_SCORES",
  Outcomes = "OUTCOMES",
}
export type RankingScope =
  { roundId: string; throughRoundId?: never } | { throughRoundId: string; roundId?: never } | null;

export function rankingScopeParams(scope: RankingScope): URLSearchParams {
  const params = new URLSearchParams();
  if (scope?.roundId) params.set("roundId", scope.roundId);
  if (scope?.throughRoundId) params.set("throughRoundId", scope.throughRoundId);
  return params;
}

export function matchesRankingScope(ranking: PlayerRanking, scope: RankingScope): boolean {
  return (
    ranking.roundId === (scope?.roundId ?? null) &&
    (ranking.throughRoundId ?? null) === (scope?.throughRoundId ?? null)
  );
}

export async function fetchPlayerRanking(
  seasonCode: string,
  scope: RankingScope,
  sort: RankingSort,
  signal: AbortSignal,
) {
  const params = rankingScopeParams(scope);
  if (sort !== RankingSort.Points) params.set("sort", sort);
  const search = params.toString();
  const query = search ? `?${search}` : "";
  const response = await fetch(
    `/api/v1/player/seasons/${encodeURIComponent(seasonCode)}/ranking${query}`,
    {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: requestSignal(signal),
    },
  );
  if (!response.ok) throw new PlayerAccountError(response.status);
  const ranking = playerRankingSchema.parse(await response.json());
  if (!matchesRankingScope(ranking, scope)) throw new Error("Nieprawidłowy zakres rankingu.");
  return { ...ranking, serverClockOffset: serverClockOffset(response) };
}
