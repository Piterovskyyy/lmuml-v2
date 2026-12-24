import { RankingSort, type PlayerRanking } from "../api/player-ranking";
import { rankingModes } from "./ranking-columns";

// Use the complete, unfiltered scope. Equal primary and secondary scores share a place.
export function playerPlaces(entries: PlayerRanking["entries"]) {
  const player = entries.find((entry) => entry.isCurrentPlayer);
  if (!player) return [];
  return Object.values(RankingSort).map((sort) => {
    const { metric, tiebreak, label } = rankingModes[sort];
    const ahead = entries.filter(
      (entry) =>
        entry[metric] > player[metric] ||
        (entry[metric] === player[metric] && entry[tiebreak] > player[tiebreak]),
    );
    return { sort, label, position: ahead.length + 1, value: player[metric] };
  });
}
