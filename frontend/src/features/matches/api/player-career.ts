import { z } from "zod";
import { careerTrophiesSchema } from "./career-trophies";
import { ApiError, ApiErrorKind, fetchSeasonData } from "./season-matches";

const capturedAt = z.iso.datetime({ offset: true });
const profileText = z.string().trim().min(1).nullable();
const playerProfileSchema = z.object({
  firstName: profileText,
  lastName: profileText,
  birthDate: z.iso.date().nullable(),
  birthPlace: profileText,
  birthCountry: profileText,
  heightCm: z.number().int().positive().nullable(),
  weightKg: z.number().int().positive().nullable(),
  capturedAt,
});

const careerTeamSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  logoUrl: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .catch(null),
});

const careerAbsenceSchema = z.object({
  reason: z.string().trim().min(1),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable(),
});

const count = z.number().int().nonnegative().nullable();
const careerSeasonPerformanceSchema = z.object({
  competitionName: z.string().trim().min(1),
  items: z.array(
    z.object({
      year: z.number().int().min(1000).max(9999),
      team: careerTeamSchema,
      appearances: count,
      goals: count,
      assists: count,
      minutes: count,
    }),
  ),
});

const playerCareerSchema = z.object({
  playerId: z.number().int().positive(),
  profile: playerProfileSchema.nullable().default(null),
  trophies: careerTrophiesSchema.nullable().default(null),
  seasonPerformance: careerSeasonPerformanceSchema.nullable().default(null),
  absences: z
    .object({ capturedAt, items: z.array(careerAbsenceSchema) })
    .nullable()
    .default(null),
  teams: z
    .object({
      capturedAt,
      items: z.array(
        careerTeamSchema.extend({ seasons: z.array(z.number().int().min(1000).max(9999)) }),
      ),
    })
    .nullable(),
  transfers: z
    .object({
      capturedAt,
      items: z.array(
        z.object({
          date: z.iso.date(),
          type: z.string().nullable(),
          from: careerTeamSchema.nullable(),
          to: careerTeamSchema.nullable(),
        }),
      ),
    })
    .nullable(),
});

export type PlayerCareer = z.infer<typeof playerCareerSchema>;
export type CareerAbsence = z.infer<typeof careerAbsenceSchema>;
export type CareerSeasonPerformance = z.infer<typeof careerSeasonPerformanceSchema>;

export async function fetchPlayerCareer(
  seasonCode: string,
  teamId: string,
  playerId: number,
  signal: AbortSignal,
) {
  const data = await fetchSeasonData(
    seasonCode,
    `teams/${encodeURIComponent(teamId)}/players/${playerId}/career`,
    playerCareerSchema,
    signal,
  );
  if (data.playerId !== playerId) throw new ApiError(null, ApiErrorKind.InvalidResponse);
  return data;
}
