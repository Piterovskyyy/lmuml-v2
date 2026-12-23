import { expect, it } from "vitest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import type { SharedPrediction } from "../api/players-predictions";
import { buildPlayerDuel } from "./player-duel";

const serverNow = "2030-01-10T20:00:00Z";
const emptyScore = { home: null, away: null };

function fixture(
  id: string,
  state = MatchState.Finished,
  kickoffAt = "2030-01-10T18:00:00Z",
): FootballMatch {
  return {
    id,
    tournamentRound: null,
    kickoffAt,
    status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
    homeTeam: { id: "home", name: "Ajax", logoUrl: null },
    awayTeam: { id: "away", name: "Celtic", logoUrl: null },
    scores: {
      total: emptyScore,
      regulationTime: emptyScore,
      halfTime: emptyScore,
      extraTime: emptyScore,
      penalties: emptyScore,
    },
    homeWinner: null,
    awayWinner: null,
  };
}

function pick(
  matchId: string,
  points: number | null,
  provisionalPoints?: number,
): SharedPrediction {
  return { matchId, homeGoals: 2, awayGoals: 1, points, provisionalPoints };
}

function duel(matches: FootballMatch[], ...predictionsByPlayer: SharedPrediction[][]) {
  const players = predictionsByPlayer.map((predictions, index) => ({
    id: `player-${index + 1}`,
    displayName: "Alex",
    isCurrentPlayer: index === 0,
    predictions,
  }));
  return buildPlayerDuel(matches, { serverNow }, players);
}

it("compares only revealed round picks for the selected players", () => {
  const matches = [
    fixture("future", MatchState.Scheduled, "2030-01-10T20:01:00Z"),
    fixture("postponed", MatchState.Postponed),
    fixture("walkover", MatchState.Awarded),
    fixture("without-picks"),
    fixture("revealed", MatchState.Scheduled, serverNow),
  ];
  const result = duel(
    matches,
    [pick("future", 9), pick("postponed", 9), pick("outside-round", 9), pick("revealed", null)],
    [pick("revealed", null), pick("walkover", null)],
  );

  expect(result.rows.map(({ match }) => match.id)).toEqual(["revealed"]);
  expect(result.scores[0]).toMatchObject({
    player: { id: "player-1" },
    settledPoints: 0,
    settledCount: 0,
    livePoints: 0,
    liveCount: 0,
  });
  expect(result.rows[0]?.settledSpread).toBeUndefined();
  expect(result.biggestSwing).toBeUndefined();
});

it("retains zero and negative points, then picks the first biggest swing by actual kickoff", () => {
  const later = fixture("later", MatchState.Finished, "2030-01-10T18:00:00Z");
  const earlier = fixture("earlier", MatchState.Finished, "2030-01-10T19:00:00+02:00");
  const result = duel(
    [later, earlier, fixture("tie")],
    [pick("earlier", 3), pick("later", -3), pick("tie", 0)],
    [pick("tie", 0)],
  );

  expect(result.rows.map(({ match, settledSpread }) => [match.id, settledSpread])).toEqual([
    ["earlier", 3],
    ["later", 3],
    ["tie", 0],
  ]);
  expect(result.rows[0]?.picks[1]?.prediction).toBeUndefined();
  expect(result.scores).toMatchObject([
    { player: { id: "player-1" }, settledPoints: 0, settledCount: 3, livePoints: 0, liveCount: 0 },
    { player: { id: "player-2" }, settledPoints: 0, settledCount: 1, livePoints: 0, liveCount: 0 },
  ]);
  expect(result.biggestSwing?.match.id).toBe("earlier");
});

it("keeps live estimates separate from settled points and ignores stale live estimates", () => {
  const result = duel(
    [
      fixture("live", MatchState.Live),
      fixture("break", MatchState.Break),
      fixture("pending"),
      fixture("suspended", MatchState.Suspended),
    ],
    [pick("live", null, 0), pick("break", null, -2), pick("pending", null, 12)],
    [pick("live", null, 20), pick("pending", 3, 18), pick("suspended", null, 8)],
  );

  expect(result.scores).toMatchObject([
    { player: { id: "player-1" }, settledPoints: 0, settledCount: 0, livePoints: -2, liveCount: 2 },
    { player: { id: "player-2" }, settledPoints: 3, settledCount: 1, livePoints: 20, liveCount: 1 },
  ]);
  expect(result.rows.map((row) => row.settledSpread)).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(result.rows.find(({ match }) => match.id === "live")?.picks[0]?.provisionalPoints).toBe(0);
  expect(
    result.rows.find(({ match }) => match.id === "suspended")?.picks[1]?.provisionalPoints,
  ).toBeUndefined();
  expect(result.biggestSwing).toBeUndefined();
});

it("keeps all selected players in order and includes tied scores, missing picks and penalties", () => {
  const result = duel(
    [fixture("settled"), fixture("pending")],
    [pick("settled", 7), pick("pending", null)],
    [pick("settled", -4)],
    [],
    [pick("settled", 7)],
  );

  expect(
    result.scores.map(({ player, settledPoints, settledCount }) => [
      player.id,
      settledPoints,
      settledCount,
    ]),
  ).toEqual([
    ["player-1", 7, 1],
    ["player-2", -4, 1],
    ["player-3", 0, 0],
    ["player-4", 7, 1],
  ]);
  expect(result.rows.map(({ match, settledSpread }) => [match.id, settledSpread])).toEqual([
    ["pending", undefined],
    ["settled", 11],
  ]);
  expect(
    result.biggestSwing?.picks.map(({ player, prediction }) => [player.id, prediction?.points]),
  ).toEqual([
    ["player-1", 7],
    ["player-2", -4],
    ["player-3", undefined],
    ["player-4", 7],
  ]);
});
