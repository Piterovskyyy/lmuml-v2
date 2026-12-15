import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import { predictionParticipants, useRoundPredictions } from "./use-round-predictions";

const playerId = "60000000-0000-0000-0000-000000000001";
const secondPlayerId = "60000000-0000-0000-0000-000000000002";
const roundId = "40000000-0000-0000-0000-000000000001";
const secondRoundId = "40000000-0000-0000-0000-000000000002";
const serverNow = "2026-03-03T19:00:00Z";
const emptyScore = { home: null, away: null };
const match: FootballMatch = {
  id: "30000000-0000-0000-0000-000000000001",
  tournamentRound: null,
  kickoffAt: "2026-03-04T20:00:00Z",
  status: {
    state: MatchState.Scheduled,
    finishType: null,
    elapsedMinutes: null,
    extraMinutes: null,
  },
  homeTeam: { id: "50000000-0000-0000-0000-000000000001", name: "Arsenal", logoUrl: null },
  awayTeam: { id: "50000000-0000-0000-0000-000000000002", name: "Inter", logoUrl: null },
  scores: {
    total: emptyScore,
    halfTime: emptyScore,
    regulationTime: emptyScore,
    extraTime: emptyScore,
    penalties: emptyScore,
  },
  homeWinner: null,
  awayWinner: null,
};
const matches = [match];
const noAction = () => {};

function renderEditor(player = playerId, round = roundId) {
  return renderHook(() =>
    useRoundPredictions(player, round, matches, true, "csrf", noAction, noAction),
  );
}

afterEach(() => vi.unstubAllGlobals());

it("shares an incomplete draft across editors and retains it on remount for the same player and round", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ predictions: [], serverNow })));
  const first = renderEditor();
  await waitFor(() => expect(first.result.current.editor.loading).toBe(false));
  act(() => first.result.current.updateDraft(match, { home: "2", away: "" }));
  expect(localStorage.length).toBe(1);
  const second = renderEditor();
  await waitFor(() => expect(second.result.current.editor.loading).toBe(false));
  expect(second.result.current.entry(match).draft).toEqual({ home: "2", away: "" });

  const otherPlayer = renderEditor(secondPlayerId);
  const otherRound = renderEditor(playerId, secondRoundId);
  await waitFor(() => {
    expect(otherPlayer.result.current.editor.loading).toBe(false);
    expect(otherRound.result.current.editor.loading).toBe(false);
  });
  expect(otherPlayer.result.current.entry(match).draft).toEqual({ home: "", away: "" });
  expect(otherRound.result.current.entry(match).draft).toEqual({ home: "", away: "" });

  act(() => second.result.current.resetDrafts());
  expect(first.result.current.entry(match).draft).toEqual({ home: "", away: "" });
  expect(localStorage.length).toBe(0);
});

it("refreshes another editor after an in-flight save and keeps an edit made during the request", async () => {
  const submission = {
    matchId: match.id,
    homeGoals: 2,
    awayGoals: 1,
    expectedRevision: null,
    ...predictionParticipants(match),
  };
  let releaseSave!: () => void;
  const saving = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  let committed = false;
  const saved = { ...submission, revision: "80000000-0000-0000-0000-000000000001" };
  const fetchMock = vi.fn(async (_: string, options: RequestInit) => {
    if (options.method === "POST") {
      await saving;
      committed = true;
      return Response.json({ saved: [saved], rejected: [], serverNow });
    }
    return Response.json({
      predictions: committed ? [{ ...saved, points: null }] : [],
      serverNow,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  const first = renderEditor();
  await waitFor(() => expect(first.result.current.editor.loading).toBe(false));
  act(() => first.result.current.updateDraft(match, { home: "2", away: "1" }));
  let result!: Promise<void>;
  act(() => {
    result = first.result.current.save([submission]);
  });
  first.unmount();

  const second = renderEditor();
  expect(second.result.current.editor.saving).toBe(true);
  act(() => second.result.current.updateDraft(match, { home: "3", away: "1" }));
  await act(async () => {
    releaseSave();
    await result;
  });
  await waitFor(() => expect(second.result.current.entry(match).saved?.home).toBe(2));
  expect(second.result.current.entry(match).draft).toEqual({ home: "3", away: "1" });
  expect(second.result.current.entry(match).needsReview).toBe(true);
  expect(fetchMock.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
});
