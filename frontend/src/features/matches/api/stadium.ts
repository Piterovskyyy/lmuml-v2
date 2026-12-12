import { z } from "zod";
import { fetchMatchResource, MatchDetailResource } from "./match-details";

const nullableText = z.string().trim().min(1).nullable();

export const stadiumSchema = z.object({
  name: nullableText,
  city: nullableText,
  capacity: z.number().int().positive().nullable(),
  imageUrl: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .catch(null),
  address: nullableText.default(null),
  country: nullableText.default(null),
  surface: nullableText.default(null),
});

export type Stadium = z.infer<typeof stadiumSchema>;

export function fetchMatchVenue(matchId: string, signal: AbortSignal) {
  return fetchMatchResource(matchId, MatchDetailResource.Venue, stadiumSchema, signal);
}
