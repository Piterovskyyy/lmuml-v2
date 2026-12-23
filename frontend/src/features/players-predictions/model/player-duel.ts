import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import {
  canRevealPrediction,
  isExcludedFromScoring,
} from "@/features/predictions/model/prediction-availability";
import type { PlayersPredictions, SharedPrediction } from "../api/players-predictions";

export type DuelPlayer = PlayersPredictions["players"][number];
export type DuelPlayerIdentity = Pick<DuelPlayer, "id" | "displayName" | "isCurrentPlayer">;

export type PlayerDuelPick = {
  player: DuelPlayerIdentity;
  prediction: SharedPrediction | undefined;
  provisionalPoints: number | undefined;
};

export type PlayerDuelRow = {
  match: FootballMatch;
  picks: PlayerDuelPick[];
  settledSpread: number | undefined;
};

export type PlayerDuelTotals = {
  settledPoints: number;
  settledCount: number;
  livePoints: number;
  liveCount: number;
};

export type PlayerDuelScore = PlayerDuelTotals & { player: DuelPlayerIdentity };

export type PlayerDuel = {
  rows: PlayerDuelRow[];
  scores: PlayerDuelScore[];
  biggestSwing: PlayerDuelRow | undefined;
};

export function buildPlayerDuel(
  matches: readonly FootballMatch[],
  { serverNow }: Pick<PlayersPredictions, "serverNow">,
  players: readonly DuelPlayer[],
): PlayerDuel {
  const participants = players.map(({ predictions, ...player }) => ({
    predictions: new Map(predictions.map((pick) => [pick.matchId, pick])),
    score: { player, settledPoints: 0, settledCount: 0, livePoints: 0, liveCount: 0 },
  }));
  const revealTime = Date.parse(serverNow);
  const rows: PlayerDuelRow[] = [];

  for (const match of matches) {
    if (isExcludedFromScoring(match) || !canRevealPrediction(match, revealTime)) continue;

    const live = match.status.state === MatchState.Live || match.status.state === MatchState.Break;
    const picks = participants.map(({ predictions, score }) => {
      const prediction = predictions.get(match.id);
      const provisionalPoints =
        live && prediction?.points === null ? prediction.provisionalPoints : undefined;
      addPoints(score, prediction?.points, provisionalPoints);
      return { player: score.player, prediction, provisionalPoints };
    });
    if (!picks.some(({ prediction }) => prediction)) continue;
    rows.push({ match, picks, settledSpread: settledSpread(picks) });
  }

  rows.sort(
    (a, b) =>
      Date.parse(a.match.kickoffAt ?? "") - Date.parse(b.match.kickoffAt ?? "") ||
      a.match.id.localeCompare(b.match.id),
  );
  let biggestSwing: PlayerDuelRow | undefined;
  for (const row of rows) {
    if ((row.settledSpread ?? 0) > (biggestSwing?.settledSpread ?? 0)) {
      biggestSwing = row;
    }
  }

  return { rows, scores: participants.map(({ score }) => score), biggestSwing };
}

function settledSpread(picks: readonly PlayerDuelPick[]): number | undefined {
  if (picks.some(({ prediction }) => prediction?.points === null)) return undefined;
  // A missing pick contributes zero, including when another player has negative points.
  const points = picks.map(({ prediction }) => prediction?.points ?? 0);
  return Math.max(...points) - Math.min(...points);
}

function addPoints(
  totals: PlayerDuelTotals,
  settled: number | null | undefined,
  provisional: number | undefined,
) {
  if (typeof settled === "number") {
    totals.settledPoints += settled;
    totals.settledCount += 1;
  }
  if (provisional !== undefined) {
    totals.livePoints += provisional;
    totals.liveCount += 1;
  }
}
