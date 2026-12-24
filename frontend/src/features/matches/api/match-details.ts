import type { ZodType } from "zod";
import { requestSignal } from "@/lib/request-signal";
import { ApiError, ApiErrorKind } from "./season-matches";

export enum MatchDetailResource {
  Events = "events",
  Statistics = "statistics",
  Lineups = "lineups",
  PlayerStatistics = "player-statistics",
  Preview = "preview",
  Venue = "venue",
}

export async function fetchMatchResource<T>(
  matchId: string,
  resource: MatchDetailResource,
  schema: ZodType<T>,
  signal: AbortSignal,
): Promise<T | null> {
  const response = await fetch(`/api/v1/matches/${encodeURIComponent(matchId)}/${resource}`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: requestSignal(signal),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new ApiError(response.status);

  const result = schema.safeParse(await response.json());
  if (!result.success) {
    throw new ApiError(null, ApiErrorKind.InvalidResponse);
  }
  return result.data;
}

export async function fetchMatchDetails<T extends { matchId: string }>(
  matchId: string,
  resource: MatchDetailResource,
  schema: ZodType<T>,
  signal: AbortSignal,
): Promise<T | null> {
  const data = await fetchMatchResource(matchId, resource, schema, signal);
  if (data !== null && data.matchId !== matchId) {
    throw new ApiError(null, ApiErrorKind.InvalidResponse);
  }
  return data;
}
