import { z } from "zod";
import { readableItems } from "@/lib/readable-items";
import { requestSignal } from "@/lib/request-signal";

export enum PlayerLeaderboardCategory {
  Goals = "GOALS",
  Assists = "ASSISTS",
  YellowCards = "YELLOW_CARDS",
  RedCards = "RED_CARDS",
}

const imageUrl = z
  .url({ protocol: /^https?$/ })
  .nullable()
  .catch(null);
const count = z.number().int().nonnegative();
const rowSchema = z.object({
  rank: z.number().int().positive(),
  playerId: z.number().int().positive(),
  playerName: z.string().min(1),
  playerPhotoUrl: imageUrl,
  teamId: z.number().int().positive(),
  teamName: z.string().min(1),
  teamLogoUrl: imageUrl,
  appearances: count.nullable(),
  minutes: count.nullable(),
  value: count,
});
const leaderboardsSchema = z
  .object({
    leagueRounds: z.array(z.int().min(1).max(8)).optional(),
    categories: readableItems(
      z.object({
        category: z.enum(PlayerLeaderboardCategory),
        capturedAt: z.iso.datetime({ offset: true }),
        rows: z.array(rowSchema),
      }),
    ),
  })
  .transform(({ categories, ...season }) => ({
    ...season,
    categories: categories.valid,
    ...(categories.omitted && { unavailableCategories: categories.omitted }),
  }));

export type PlayerLeaderboards = z.infer<typeof leaderboardsSchema>;

export async function fetchPlayerLeaderboards(
  seasonCode: string,
  signal: AbortSignal,
): Promise<PlayerLeaderboards> {
  const response = await fetch(
    `/api/v1/seasons/${encodeURIComponent(seasonCode)}/player-leaderboards`,
    {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: requestSignal(signal),
    },
  );
  if (!response.ok) throw new Error(`Player leaderboards returned HTTP ${response.status}.`);
  return leaderboardsSchema.parse(await response.json());
}
