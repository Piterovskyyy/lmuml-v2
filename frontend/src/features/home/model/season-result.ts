import type { FootballMatch } from "@/features/matches/api/season-matches";
import { seasonEnded } from "@/features/matches/model/season-moment";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import { points } from "./standing";

const nameList = new Intl.ListFormat("pl-PL");

/** The matches and the ranking are read apart, so the ranking can still miss the final. */
function includesResults(ranking: PlayerRanking, capturedAt: string | null | undefined) {
  if (!capturedAt) return true;
  return (
    Boolean(ranking.fixturesCapturedAt) &&
    Date.parse(ranking.fixturesCapturedAt!) >= Date.parse(capturedAt)
  );
}

/** What Start says after the final of the season. */
export function seasonResult(
  matches: readonly FootballMatch[],
  ranking: PlayerRanking | undefined,
  capturedAt: string | null | undefined,
) {
  if (!seasonEnded(matches)) return undefined;
  const ended = "Sezon się skończył.";
  if (!ranking || !includesResults(ranking, capturedAt)) return ended;

  const winners = ranking.entries.filter(({ position }) => position === 1);
  const [first] = winners;
  if (!first) return ended;
  if (winners.length > 1) {
    const names = nameList.format(winners.map(({ displayName }) => displayName));
    return `${ended} Wygrywają ${names}, po ${points(first.points)}.`;
  }
  const winner = first.isCurrentPlayer ? "Wygrywasz" : `Wygrywa ${first.displayName}`;
  return `${ended} ${winner}, ${points(first.points)}.`;
}
