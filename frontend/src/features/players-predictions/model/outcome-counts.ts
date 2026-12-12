import type { PredictionOutcomeCounts } from "@/components/football/PredictionOutcomeBar";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { canRevealPrediction } from "@/features/predictions/model/prediction-availability";
import type { PlayersPredictions } from "../api/players-predictions";

export enum MatchOutcome {
  Home = "home",
  Draw = "draw",
  Away = "away",
}

export function outcomeForScore(home: number, away: number): MatchOutcome {
  if (home > away) return MatchOutcome.Home;
  if (home < away) return MatchOutcome.Away;
  return MatchOutcome.Draw;
}

export function countRevealedOutcomes(matches: readonly FootballMatch[], data: PlayersPredictions) {
  const byMatch = new Map<string, PredictionOutcomeCounts>();
  const serverTime = Date.parse(data.serverNow);
  for (const match of matches) {
    if (canRevealPrediction(match, serverTime)) {
      byMatch.set(match.id, { home: 0, draw: 0, away: 0 });
    }
  }
  for (const player of data.players) {
    for (const prediction of player.predictions) {
      const counts = byMatch.get(prediction.matchId);
      if (counts) counts[outcomeForScore(prediction.homeGoals, prediction.awayGoals)] += 1;
    }
  }
  return byMatch;
}
