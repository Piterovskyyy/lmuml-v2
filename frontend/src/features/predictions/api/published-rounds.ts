import { z } from "zod";
import { readableItems } from "@/lib/readable-items";
import type { ServerAnswer } from "@/lib/server-clock";
import { recentTeamMatchesSchema } from "@/features/matches/api/recent-team-matches";
import {
  fetchSeasonData,
  seasonMatchesResponseSchema,
} from "@/features/matches/api/season-matches";

const { season, competition, matches, fixturesCapturedAt, fixturesRevision } =
  seasonMatchesResponseSchema.shape;
const total = z.number().int().nonnegative();
const leaguePositionSchema = z.object({
  leagueName: z.string().min(1),
  position: z.number().int().positive(),
});
const teamPreviewSummarySchema = z.object({
  leaguePosition: leaguePositionSchema.nullable().catch(null).optional(),
  recentMatches: recentTeamMatchesSchema.catch([]).optional(),
  missing: total.nullable(),
  questionable: total.nullable(),
});
const matchPreviewSummarySchema = z.object({
  matchId: z.guid(),
  lineupsAvailable: z.boolean().catch(false).optional(),
  home: teamPreviewSummarySchema,
  away: teamPreviewSummarySchema,
});

const percent = z.number().int().min(0).max(100);
const matchModelForecastSchema = z.object({
  matchId: z.guid(),
  capturedAt: z.iso.datetime({ offset: true }),
  home: percent,
  draw: percent,
  away: percent,
});

const publishedRoundSchema = z
  .object({
    id: z.guid(),
    number: z.number().int().positive(),
    name: z.string().min(1),
    publishedAt: z.iso.datetime({ offset: true }),
    awaitingFinal: z.boolean(),
    matches: readableItems(matches.element),
    previewSummaries: readableItems(matchPreviewSummarySchema)
      .transform(({ valid }) => valid)
      .catch([])
      .optional(),
    modelForecasts: readableItems(matchModelForecastSchema)
      .transform(({ valid }) => valid)
      .catch([])
      .optional(),
  })
  .transform(({ matches, ...round }) => ({
    ...round,
    matches: matches.valid,
    ...(matches.omitted && { unavailableMatchCount: matches.omitted }),
  }));

const publishedRoundsSchema = z.object({
  season,
  competition,
  fixturesCapturedAt,
  fixturesRevision,
  rounds: z.array(publishedRoundSchema),
});

export type PublishedRounds = z.infer<typeof publishedRoundsSchema> & ServerAnswer;
export type MatchPreviewSummary = z.infer<typeof matchPreviewSummarySchema>;
export type MatchModelForecast = z.infer<typeof matchModelForecastSchema>;

export function fetchPublishedRounds(seasonCode: string, signal?: AbortSignal) {
  return fetchSeasonData(seasonCode, "betting-rounds", publishedRoundsSchema, signal);
}
