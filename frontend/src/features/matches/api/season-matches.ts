import { z } from "zod";
import { requestSignal } from "@/lib/request-signal";
import { serverClockOffset, type ServerAnswer } from "@/lib/server-clock";
import { FinishType, MatchState } from "../model/match-status";

const nonnegativeInt = z.number().int().nonnegative();
const nullableGoals = nonnegativeInt.nullable();
const scoreSchema = z.object({ home: nullableGoals, away: nullableGoals });
const idSchema = z.guid();
const dateTimeSchema = z.iso.datetime({ offset: true });
const logoUrlSchema = z
  .url({ protocol: /^https?$/ })
  .nullable()
  .catch(null);
const matchStateSchema = z.enum(MatchState);
const finishTypeSchema = z.enum(FinishType);
const teamSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  logoUrl: logoUrlSchema,
});

export enum FormResult {
  Win = "W",
  Draw = "D",
  Loss = "L",
}

const formSchema = z.array(z.enum(FormResult)).max(5);
const standingsSchema = z.object({
  capturedAt: dateTimeSchema,
  rows: z.array(
    z.object({
      position: z.number().int().positive(),
      team: teamSchema,
      played: nonnegativeInt,
      won: nonnegativeInt,
      drawn: nonnegativeInt,
      lost: nonnegativeInt,
      goalsFor: nonnegativeInt,
      goalsAgainst: nonnegativeInt,
      goalDifference: z.number().int(),
      points: z.number().int(),
      form: z
        .string()
        .transform((value) => formSchema.safeParse([...value]).data ?? null)
        .nullable(),
    }),
  ),
});

const matchSchema = z.object({
  id: idSchema,
  tournamentRound: z.string().nullable(),
  kickoffAt: dateTimeSchema.nullable(),
  predictionsLocked: z.boolean().optional(),
  scoreCorrection: z
    .object({
      previous: z.object({ home: nonnegativeInt, away: nonnegativeInt }),
      correctedAt: dateTimeSchema,
    })
    .nullish(),
  status: z.object({
    // A new backend status must remain renderable instead of breaking the season.
    state: z
      .string()
      .transform((value) => matchStateSchema.safeParse(value).data ?? MatchState.Unknown),
    finishType: z
      .string()
      .transform((value) => finishTypeSchema.safeParse(value).data ?? null)
      .nullable(),
    elapsedMinutes: nullableGoals,
    extraMinutes: nullableGoals,
  }),
  homeTeam: teamSchema,
  awayTeam: teamSchema,
  scores: z.object({
    total: scoreSchema,
    halfTime: scoreSchema,
    regulationTime: scoreSchema,
    extraTime: scoreSchema,
    penalties: scoreSchema,
  }),
  homeWinner: z.boolean().nullable(),
  awayWinner: z.boolean().nullable(),
});

export const seasonMatchesResponseSchema = z.object({
  season: z.object({
    id: idSchema,
    code: z.string().min(1),
    name: z.string().min(1),
    startYear: z.number().int().min(1000).max(9999),
  }),
  competition: z.object({
    id: idSchema,
    code: z.string().min(1),
    name: z.string().min(1),
    logoUrl: logoUrlSchema,
  }),
  matches: z.array(matchSchema),
  fixturesCapturedAt: dateTimeSchema.nullable().optional(),
  fixturesRevision: nonnegativeInt.optional(),
  standings: standingsSchema.nullable().optional(),
});

export type SeasonMatchesResponse = z.infer<typeof seasonMatchesResponseSchema>;
export type SeasonMatchesPayload = z.input<typeof seasonMatchesResponseSchema>;
export type SeasonStandings = z.infer<typeof standingsSchema>;
export type Season = SeasonMatchesResponse["season"];
export type Competition = SeasonMatchesResponse["competition"];
export type FootballMatch = z.infer<typeof matchSchema>;
export type MatchItem = FootballMatch;
export type MatchStatus = FootballMatch["status"];
export type ScorePair = z.infer<typeof scoreSchema>;
export enum ApiErrorKind {
  Http = "http",
  Network = "network",
  Timeout = "timeout",
  InvalidResponse = "invalid-response",
}

export class ApiError extends Error {
  constructor(
    readonly status: number | null,
    readonly kind = ApiErrorKind.Http,
  ) {
    super("Nie udało się pobrać meczów.");
    this.name = "ApiError";
  }
}

export async function fetchSeasonMatches(
  seasonCode: string,
  signal?: AbortSignal,
): Promise<SeasonMatchesResponse> {
  const data = await fetchSeasonData(seasonCode, "matches", seasonMatchesResponseSchema, signal);
  if (data.season.code !== seasonCode) throw new ApiError(null, ApiErrorKind.InvalidResponse);
  return data;
}

export async function fetchSeasonData<T extends object>(
  seasonCode: string,
  resource:
    | "matches"
    | "betting-rounds"
    | `teams/${string}/profile`
    | `teams/${string}/players/${number}/career`,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<T & ServerAnswer> {
  const limitedSignal = requestSignal(signal);

  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`/api/v1/seasons/${encodeURIComponent(seasonCode)}/${resource}`, {
      signal: limitedSignal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new ApiError(response.status);
    payload = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ApiError) throw error;
    if (limitedSignal.aborted) throw new ApiError(null, ApiErrorKind.Timeout);
    if (error instanceof SyntaxError) throw new ApiError(null, ApiErrorKind.InvalidResponse);
    throw new ApiError(null, ApiErrorKind.Network);
  }

  const result = schema.safeParse(payload);
  if (!result.success) throw new ApiError(null, ApiErrorKind.InvalidResponse);
  return { ...result.data, serverClockOffset: serverClockOffset(response) };
}
