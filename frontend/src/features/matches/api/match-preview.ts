import { z } from "zod";
import { fetchMatchDetails, MatchDetailResource } from "./match-details";
import { matchPlayerPhotoUrlSchema } from "./match-player";
import { FormResult } from "./season-matches";

const dateTime = z.iso.datetime({ offset: true });
const total = z.number().int().nonnegative();
const formResultsSchema = z.array(z.enum(FormResult));
export const recentFormSchema = z
  .string()
  .transform((value) => formResultsSchema.safeParse([...value.slice(-5)]).data ?? [])
  .nullable();
const teamFormSchema = z.object({
  capturedAt: dateTime,
  recentForm: recentFormSchema,
  played: total.nullable(),
  won: total.nullable(),
  drawn: total.nullable(),
  lost: total.nullable(),
  goalsFor: total.nullable(),
  goalsAgainst: total.nullable(),
  cleanSheets: total.nullable(),
});

export enum AbsenceStatus {
  Missing = "MISSING",
  Questionable = "QUESTIONABLE",
  Unknown = "UNKNOWN",
}

export enum PreviewSide {
  Home = "HOME",
  Away = "AWAY",
}

const matchPreviewSchema = z.object({
  matchId: z.guid(),
  headToHead: z
    .object({
      capturedAt: dateTime,
      items: z
        .array(
          z.object({
            kickoffAt: dateTime,
            competition: z.string().min(1),
            homeTeam: z.string().min(1),
            awayTeam: z.string().min(1),
            homeGoals: total,
            awayGoals: total,
          }),
        )
        .max(5),
    })
    .nullable(),
  homeForm: teamFormSchema.nullable(),
  awayForm: teamFormSchema.nullable(),
  absences: z
    .object({
      capturedAt: dateTime,
      items: z.array(
        z.object({
          side: z.enum(PreviewSide),
          playerName: z.string().min(1),
          photoUrl: matchPlayerPhotoUrlSchema,
          status: z.enum(AbsenceStatus),
          reason: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
});

export type MatchPreview = z.infer<typeof matchPreviewSchema>;
export type PreviewTeamForm = z.infer<typeof teamFormSchema>;

export function fetchMatchPreview(
  matchId: string,
  signal: AbortSignal,
): Promise<MatchPreview | null> {
  return fetchMatchDetails(matchId, MatchDetailResource.Preview, matchPreviewSchema, signal);
}
