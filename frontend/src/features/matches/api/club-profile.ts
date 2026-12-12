import { z } from "zod";
import { MatchPlayerPosition } from "../model/match-player-position";
import { careerTrophiesSchema } from "./career-trophies";
import { recentTeamMatchesSchema } from "./recent-team-matches";
import { ApiError, ApiErrorKind, fetchSeasonData } from "./season-matches";
import { stadiumSchema } from "./stadium";

const time = z.iso.datetime({ offset: true });
const optionalText = z.string().min(1).nullable();
const imageUrl = z
  .url({ protocol: /^https?$/ })
  .nullable()
  .catch(null);

const playerCount = z.number().int().nonnegative().nullable();
const clubPlayerSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  photoUrl: imageUrl,
  position: z.enum(MatchPlayerPosition).nullable().catch(null),
});
const clubSeasonPlayerSchema = clubPlayerSchema.extend({
  nationality: optionalText,
  appearances: playerCount,
  starts: playerCount,
  minutes: playerCount,
  goals: playerCount,
  assists: playerCount,
  yellowCards: playerCount,
  redCards: playerCount,
  averageRating: z.number().min(0).max(10).nullable(),
});
const clubSeasonPlayersSchema = z.object({
  capturedAt: time,
  items: z.array(clubSeasonPlayerSchema),
});
const clubSquadSchema = z.object({
  capturedAt: time,
  items: z.array(clubPlayerSchema.extend({ number: playerCount, age: playerCount })),
});

const clubCoachSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  photoUrl: imageUrl,
  nationality: optionalText,
  startedOn: z.iso.date().nullable(),
  endedOn: z.iso.date().nullable(),
  trophies: careerTrophiesSchema.nullable(),
});

const clubProfileSchema = z.object({
  seasonCode: z.string().min(1),
  team: z.object({ id: z.guid(), name: z.string().min(1), logoUrl: imageUrl }),
  profile: z
    .object({
      code: optionalText,
      country: optionalText,
      founded: z.number().int().positive().nullable(),
      stadium: stadiumSchema.nullable(),
      capturedAt: time,
    })
    .nullable(),
  recentMatches: recentTeamMatchesSchema,
  recentMatchesCapturedAt: time.nullable(),
  players: clubSeasonPlayersSchema.nullable().default(null),
  squad: clubSquadSchema.nullable().default(null),
  coaches: z.array(clubCoachSchema).default([]),
});

export type ClubProfileResponse = z.infer<typeof clubProfileSchema>;
export type ClubSeasonPlayers = z.infer<typeof clubSeasonPlayersSchema>;
export type ClubSquad = z.infer<typeof clubSquadSchema>;
export type ClubCoach = z.infer<typeof clubCoachSchema>;

export async function fetchClubProfile(seasonCode: string, teamId: string, signal: AbortSignal) {
  const data = await fetchSeasonData(
    seasonCode,
    `teams/${encodeURIComponent(teamId)}/profile`,
    clubProfileSchema,
    signal,
  );
  if (data.seasonCode !== seasonCode || data.team.id !== teamId) {
    throw new ApiError(null, ApiErrorKind.InvalidResponse);
  }
  return data;
}
