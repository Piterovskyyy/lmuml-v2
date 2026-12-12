import { expect, it } from "vitest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import type { MatchModelForecast } from "@/features/predictions/api/published-rounds";
import type { PlayersPredictions, SharedPrediction } from "../api/players-predictions";
import { buildModelComparison } from "./model-comparison";
import { MatchOutcome } from "./outcome-counts";

const serverNow = "2030-01-10T20:00:00Z";
const kickoffAt = "2030-01-10T18:00:00Z";
const emptyScore = { home: null, away: null };
const homeWin = { home: 2, away: 1 };
const draw = { home: 1, away: 1 };
const modelHome = { home: 60, draw: 25, away: 15 };
const modelAway = { home: 18, draw: 32, away: 50 };
const modelDraw = { home: 20, draw: 60, away: 20 };

function fixture(
  id: string,
  state = MatchState.Finished,
  regulation = homeWin,
  time = kickoffAt,
): FootballMatch {
  return {
    id,
    tournamentRound: null,
    kickoffAt: time,
    status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
    homeTeam: { id: "home", name: "Ajax", logoUrl: null },
    awayTeam: { id: "away", name: "Celtic", logoUrl: null },
    scores: {
      total: homeWin,
      regulationTime: regulation,
      halfTime: emptyScore,
      extraTime: emptyScore,
      penalties: emptyScore,
    },
    homeWinner: null,
    awayWinner: null,
  };
}

function forecast(
  matchId: string,
  percentages = modelHome,
  capturedAt = "2030-01-10T17:00:00Z",
): MatchModelForecast {
  return { matchId, capturedAt, ...percentages };
}

function pick(matchId: string, homeGoals: number, awayGoals: number): SharedPrediction {
  return { matchId, homeGoals, awayGoals, points: null };
}

function predictions(...picksByPlayer: SharedPrediction[][]): PlayersPredictions {
  return {
    roundId: "round",
    serverNow,
    players: picksByPlayer.map((picks, index) => ({
      id: `player-${index + 1}`,
      displayName: "Alex",
      isCurrentPlayer: false,
      predictions: picks,
    })),
  };
}

it("scores the same settled games for both sides using the regulation result and plurality of picks", () => {
  const result = buildModelComparison(
    [fixture("home"), fixture("draw", MatchState.Finished, draw)],
    predictions(
      [pick("home", 2, 0), pick("draw", 0, 1)],
      [pick("home", 1, 0), pick("draw", 0, 0)],
      [pick("home", 0, 0), pick("draw", 1, 2)],
      [pick("home", 0, 2), pick("draw", 3, 0)],
    ),
    [forecast("home", modelAway), forecast("draw", modelDraw)],
  );
  expect(result).toMatchObject({
    compared: 2,
    playersCorrect: 1,
    modelCorrect: 1,
    rows: [
      { playersPick: MatchOutcome.Home, modelPick: MatchOutcome.Away, result: MatchOutcome.Home },
      { playersPick: MatchOutcome.Away, modelPick: MatchOutcome.Draw, result: MatchOutcome.Draw },
    ],
  });
});

it("compares the selected player's own picks and excludes a match they did not predict from both totals", () => {
  const ownDraw = pick("draw", 2, 2);
  const matches = [
    fixture("draw", MatchState.Finished, draw),
    fixture("community-only"),
    fixture("future", MatchState.Scheduled, homeWin, "2030-01-10T21:00:00Z"),
  ];
  const data = predictions(
    [ownDraw, pick("future", 2, 0)],
    [pick("draw", 0, 2), pick("community-only", 3, 0)],
    [pick("draw", 0, 1)],
  );
  const forecasts = [forecast("draw", modelAway), forecast("community-only"), forecast("future")];

  const community = buildModelComparison(matches, data, forecasts);
  expect(community).toMatchObject({ compared: 2, playersCorrect: 1, modelCorrect: 1 });
  expect(community.rows[0].playersPick).toBe(MatchOutcome.Away);

  const personal = buildModelComparison(matches, data, forecasts, data.players[0]);
  expect(personal).toMatchObject({
    compared: 1,
    playersCorrect: 1,
    modelCorrect: 0,
    rows: [
      { playerPrediction: ownDraw, playersPick: MatchOutcome.Draw, result: MatchOutcome.Draw },
      { playerPrediction: undefined, playersPick: undefined, modelPick: MatchOutcome.Home },
    ],
  });
});

it("keeps live or inconclusive fixtures readable and out of the accuracy denominator", () => {
  const missingRegulation = {
    ...fixture("missing-regulation"),
    scores: {
      ...fixture("missing-regulation").scores,
      regulationTime: emptyScore,
    },
  };
  const matches = [
    fixture("players-tie"),
    fixture("model-tie"),
    fixture("no-votes"),
    fixture("live", MatchState.Live),
    fixture("awarded", MatchState.Awarded),
    missingRegulation,
  ];
  const result = buildModelComparison(
    matches,
    predictions(
      matches.filter(({ id }) => id !== "no-votes").map(({ id }) => pick(id, 2, 0)),
      [pick("players-tie", 0, 0)],
    ),
    matches.map(({ id }) =>
      forecast(id, id === "model-tie" ? { home: 42, draw: 42, away: 16 } : modelHome),
    ),
  );
  expect(result.rows).toHaveLength(matches.length);
  expect(result.rows[0].playersPick).toBeUndefined();
  expect(result.rows[1].modelPick).toBeUndefined();
  expect(result.rows[2].playersPick).toBeUndefined();
  expect(result.rows.slice(3).every(({ result: outcome }) => outcome === undefined)).toBe(true);
  expect(result).toMatchObject({ compared: 0, playersCorrect: 0, modelCorrect: 0 });
});

it("omits unrevealed, late, and unrelated forecasts", () => {
  const result = buildModelComparison(
    [
      fixture("eligible"),
      fixture("future", MatchState.Scheduled, homeWin, "2030-01-10T21:00:00Z"),
      fixture("postponed", MatchState.Postponed),
      fixture("commissioned-at-kickoff"),
      fixture("commissioned-after-kickoff"),
      fixture("without-forecast"),
    ],
    predictions([pick("eligible", 2, 0), pick("future", 2, 0)]),
    [
      forecast("eligible"),
      forecast("future"),
      forecast("postponed"),
      forecast("commissioned-at-kickoff", modelHome, kickoffAt),
      forecast("commissioned-after-kickoff", modelHome, "2030-01-10T18:05:00Z"),
      forecast("unrelated"),
    ],
  );
  expect(result.rows.map(({ match }) => match.id)).toEqual(["eligible"]);
  expect(result.compared).toBe(1);
});
