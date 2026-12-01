import type { ZodType } from "zod";
import { ApiError, ApiErrorKind } from "./season-matches";

export enum MatchDetailResource {
  Events = "events",
  Statistics = "statistics",
  Lineups = "lineups",
  PlayerStatistics = "player-statistics",
}

export async function fetchMatchDetails<T extends { matchId: string }>(
  matchId: string,
  resource: MatchDetailResource,
  schema: ZodType<T>,
  signal: AbortSignal,
): Promise<T | null> {
  const response = await fetch(`/api/v1/matches/${encodeURIComponent(matchId)}/${resource}`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new ApiError(response.status);

  const result = schema.safeParse(await response.json());
  if (!result.success || result.data.matchId !== matchId) {
    throw new ApiError(null, ApiErrorKind.InvalidResponse);
  }
  return result.data;
}
