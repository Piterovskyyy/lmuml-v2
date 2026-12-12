import { z } from "zod";

const careerTrophySchema = z.object({
  competition: z.string().min(1),
  country: z.string().min(1).nullable(),
  season: z.string().min(1),
});

export const careerTrophiesSchema = z.object({
  capturedAt: z.iso.datetime({ offset: true }),
  items: z.array(careerTrophySchema),
});

export type CareerTrophy = z.infer<typeof careerTrophySchema>;
