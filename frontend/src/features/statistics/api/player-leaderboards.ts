import { z } from "zod";

export enum PlayerLeaderboardCategory {
  Goals = "GOALS",
  Assists = "ASSISTS",
  YellowCards = "YELLOW_CARDS",
  RedCards = "RED_CARDS",
}

const imageUrl = z.url({ protocol: /^https?$/ }).nullable();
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
const leaderboardsSchema = z.object({
  leagueRounds: z.array(z.int().min(1).max(8)).optional(),
  categories: z.array(
    z.object({
      category: z.enum(PlayerLeaderboardCategory),
      capturedAt: z.iso.datetime({ offset: true }),
      rows: z.array(rowSchema),
    }),
  ),
});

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
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    },
  );
  if (!response.ok) throw new Error(`Player leaderboards returned HTTP ${response.status}.`);
  return leaderboardsSchema.parse(await response.json());
}
