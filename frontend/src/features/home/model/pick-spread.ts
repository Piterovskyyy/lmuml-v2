import type { FootballMatch } from "@/features/matches/api/season-matches";
import { formatScore } from "@/features/matches/model/match-presentation";
import type { PlayersPredictions } from "@/features/players-predictions/api/players-predictions";

const MOST_COMMON = 4;

/** The most common picks, plus the final score and the player's own pick however rare. */
export function pickSpread(match: FootballMatch, players: PlayersPredictions["players"]) {
  const result = formatScore(match.scores.regulationTime);
  const counts = new Map<string, number>();
  let own: string | undefined;
  let total = 0;
  for (const player of players) {
    const pick = player.predictions.find(({ matchId }) => matchId === match.id);
    if (!pick) continue;
    const score = formatScore({ home: pick.homeGoals, away: pick.awayGoals });
    counts.set(score, (counts.get(score) ?? 0) + 1);
    if (player.isCurrentPlayer) own = score;
    total += 1;
  }
  const groups = [...counts]
    .map(([score, count]) => ({ score, count, isResult: score === result, isOwn: score === own }))
    .sort((a, b) => b.count - a.count || a.score.localeCompare(b.score));
  const shown = groups.filter(
    ({ isResult, isOwn }, index) => index < MOST_COMMON || isResult || isOwn,
  );
  return {
    total,
    exact: counts.get(result) ?? 0,
    highest: groups[0]?.count ?? 0,
    shown,
    others: total - shown.reduce((sum, { count }) => sum + count, 0),
  };
}
