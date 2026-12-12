import { z } from "zod";
import { FormResult } from "./season-matches";

const total = z.number().int().nonnegative();

export const recentTeamMatchesSchema = z
  .array(
    z.object({
      fixtureId: z.number().int().positive(),
      opponentName: z.string().min(1),
      opponentLogoUrl: z
        .url({ protocol: /^https?$/ })
        .nullable()
        .catch(null),
      competition: z.string().min(1),
      kickoffAt: z.iso.datetime({ offset: true }),
      goalsFor: total,
      goalsAgainst: total,
      result: z.enum(FormResult),
      penaltyGoalsFor: total.nullish(),
      penaltyGoalsAgainst: total.nullish(),
    }),
  )
  .max(5);

export type RecentTeamMatch = z.infer<typeof recentTeamMatchesSchema>[number];
