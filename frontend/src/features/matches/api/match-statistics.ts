import { z } from "zod";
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
