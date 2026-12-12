import type { PredictionOutcomeCounts } from "@/components/football/PredictionOutcomeBar";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import type { MatchModelForecast } from "@/features/predictions/api/published-rounds";
import type { PlayersPredictions, SharedPrediction } from "../api/players-predictions";
import { countRevealedOutcomes, MatchOutcome, outcomeForScore } from "./outcome-counts";

const outcomes = Object.values(MatchOutcome);

function strongestOutcome(counts: PredictionOutcomeCounts): MatchOutcome | undefined {
  const max = Math.max(counts.home, counts.draw, counts.away);
  const strongest = outcomes.filter((outcome) => counts[outcome] === max);
  return strongest.length === 1 ? strongest[0] : undefined;
}

export type ModelComparisonMatch = {
  match: FootballMatch;
  counts: PredictionOutcomeCounts;
  forecast: MatchModelForecast;
  playerPrediction?: SharedPrediction;
  playersPick: MatchOutcome | undefined;
  modelPick: MatchOutcome | undefined;
  result: MatchOutcome | undefined;
};

function settledOutcome(match: FootballMatch): MatchOutcome | undefined {
  const { home, away } = match.scores.regulationTime;
  if (match.status.state === MatchState.Finished && home !== null && away !== null) {
    return outcomeForScore(home, away);
  }
}

export function buildModelComparison(
  matches: readonly FootballMatch[],
  data: PlayersPredictions,
  forecasts: readonly MatchModelForecast[],
  player?: PlayersPredictions["players"][number],
) {
  const countsByMatch = countRevealedOutcomes(
    matches,
    player ? { ...data, players: [player] } : data,
  );
  const playerPredictions =
    player && new Map(player.predictions.map((pick) => [pick.matchId, pick]));
  const forecastsByMatch = new Map(forecasts.map((forecast) => [forecast.matchId, forecast]));
  const rows: ModelComparisonMatch[] = [];
  let compared = 0;
  let playersCorrect = 0;
  let modelCorrect = 0;

  for (const match of matches) {
    const counts = countsByMatch.get(match.id);
    const forecast = forecastsByMatch.get(match.id);
    if (!counts || !forecast || !match.kickoffAt) continue;
    if (!(Date.parse(forecast.capturedAt) < Date.parse(match.kickoffAt))) continue;

    const playersPick = strongestOutcome(counts);
    const modelPick = strongestOutcome(forecast);
    const result = settledOutcome(match);
    const playerPrediction = playerPredictions?.get(match.id);
    rows.push({ match, counts, forecast, playerPrediction, playersPick, modelPick, result });

    if (result !== undefined && playersPick !== undefined && modelPick !== undefined) {
      compared += 1;
      if (playersPick === result) playersCorrect += 1;
      if (modelPick === result) modelCorrect += 1;
    }
  }

  return { rows, compared, playersCorrect, modelCorrect };
}
