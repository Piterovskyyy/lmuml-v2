import { z } from "zod";
import { recentTeamMatchesSchema } from "@/features/matches/api/recent-team-matches";
import {
  fetchSeasonData,
  seasonMatchesResponseSchema,
} from "@/features/matches/api/season-matches";

const { season, competition, matches, fixturesCapturedAt, fixturesRevision } =
  seasonMatchesResponseSchema.shape;
const total = z.number().int().nonnegative();
const teamPreviewSummarySchema = z.object({
  recentMatches: recentTeamMatchesSchema.catch([]).optional(),
  missing: total.nullable(),
  questionable: total.nullable(),
});
const matchPreviewSummarySchema = z.object({
  matchId: z.guid(),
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

const publishedRoundSchema = z.object({
  id: z.guid(),
  number: z.number().int().positive(),
  name: z.string().min(1),
  publishedAt: z.iso.datetime({ offset: true }),
  awaitingFinal: z.boolean(),
  matches,
  previewSummaries: z.array(matchPreviewSummarySchema).catch([]).optional(),
  modelForecasts: z.array(matchModelForecastSchema).catch([]).optional(),
});

const publishedRoundsSchema = z.object({
  season,
  competition,
  fixturesCapturedAt,
  fixturesRevision,
  rounds: z.array(publishedRoundSchema),
});

export type PublishedRounds = z.infer<typeof publishedRoundsSchema>;
export type MatchPreviewSummary = z.infer<typeof matchPreviewSummarySchema>;
export type MatchModelForecast = z.infer<typeof matchModelForecastSchema>;

export function fetchPublishedRounds(seasonCode: string, signal?: AbortSignal) {
  return fetchSeasonData(seasonCode, "betting-rounds", publishedRoundsSchema, signal);
}
