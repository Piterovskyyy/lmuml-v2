import { z } from "zod";
import { requestSignal } from "@/lib/request-signal";
import { fetchMatchDetails, MatchDetailResource } from "./match-details";

export enum MatchStatisticsPeriod {
  FullMatch = "FULL_MATCH",
  FirstHalf = "FIRST_HALF",
  SecondHalf = "SECOND_HALF",
}

const count = z.number().int().nonnegative().nullable();
const teamStatisticsSchema = z.object({
  shotsTotal: count,
  shotsOnTarget: count,
  possessionPercent: z.number().min(0).max(100).nullable(),
  corners: count,
  fouls: count,
  saves: count,
});
const statisticsSnapshotSchema = z.object({
  capturedAt: z.iso.datetime({ offset: true }),
  home: teamStatisticsSchema,
  away: teamStatisticsSchema,
});
const statisticsPeriodSchema = statisticsSnapshotSchema.extend({
  period: z.enum([MatchStatisticsPeriod.FirstHalf, MatchStatisticsPeriod.SecondHalf]),
});
const matchStatisticsSchema = statisticsSnapshotSchema.extend({
  matchId: z.guid(),
  periods: z.array(statisticsPeriodSchema).default([]),
});

export type MatchStatistics = z.infer<typeof matchStatisticsSchema>;

export function fetchMatchStatistics(
  matchId: string,
  signal: AbortSignal,
): Promise<MatchStatistics | null> {
  return fetchMatchDetails(matchId, MatchDetailResource.Statistics, matchStatisticsSchema, signal);
}

export async function fetchSeasonMatchStatistics(seasonCode: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/v1/seasons/${encodeURIComponent(seasonCode)}/match-statistics`,
    {
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: requestSignal(signal),
    },
  );
  if (!response.ok) throw new Error(`Season match statistics returned HTTP ${response.status}.`);
  const entries = z.array(matchStatisticsSchema).parse(await response.json());
  return new Map(entries.map((item) => [item.matchId, item]));
}
