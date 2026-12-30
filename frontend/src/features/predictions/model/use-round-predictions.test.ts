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

const revision = (number: number) => `80000000-0000-0000-0000-00000000000${number}`;
const pick = (homeGoals: number, awayGoals: number, expectedRevision: string | null) => ({
  matchId: match.id,
  homeGoals,
  awayGoals,
  expectedRevision,
  ...predictionParticipants(match),
});
const stored = (homeGoals: number, awayGoals: number, number: number) => ({
  matchId: match.id,
  homeGoals,
  awayGoals,
  points: null,
  revision: revision(number),
  ...predictionParticipants(match),
});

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
  expect(second.result.current.entry(match).needsReview).toBe(false);
  expect(second.result.current.entry(match).expectedRevision).toBe(saved.revision);
  expect(fetchMock.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
});

it("does not adopt a newer pick from another device when the player keeps editing", async () => {
  let predictions = [stored(1, 0, 1)];
  vi.stubGlobal("fetch", async () => Response.json({ predictions, serverNow }));
  const { result, rerender } = renderHook(
    ({ list }) => useRoundPredictions(playerId, roundId, list, true, "csrf", noAction, noAction),
    { initialProps: { list: matches } },
  );
  await waitFor(() => expect(result.current.editor.loading).toBe(false));
  act(() => result.current.updateDraft(match, { home: "2", away: "0" }));

  predictions = [stored(3, 3, 2)];
  rerender({ list: [match] });
  await waitFor(() => expect(result.current.entry(match).needsReview).toBe(true));
  act(() => result.current.updateDraft(match, { home: "2", away: "1" }));
  expect(result.current.entry(match).needsReview).toBe(true);
  expect(result.current.entry(match).expectedRevision).toBe(revision(1));
});

it("ignores a read that started before a save and answers after it", async () => {
  // Plain promises settle within act(), unlike the streamed body of a real response.
  const answer = (body: Promise<unknown>) => ({ ok: true, json: () => body });
  const now = Promise.resolve();
  let finishSave!: () => void;
  let finishRead!: () => void;
  let reads = 0;
  vi.stubGlobal("fetch", async (_: string, options: RequestInit) => {
    if (options.method === "POST") {
      const saving = new Promise<void>((resolve) => (finishSave = resolve));
      return answer(saving.then(() => ({ saved: [stored(2, 0, 2)], rejected: [], serverNow })));
    }
    const reading = ++reads === 2 ? new Promise<void>((resolve) => (finishRead = resolve)) : now;
    return answer(reading.then(() => ({ predictions: [stored(1, 0, 1)], serverNow })));
  });
  const { result, rerender } = renderHook(
    ({ list }) => useRoundPredictions(playerId, roundId, list, true, "csrf", noAction, noAction),
    { initialProps: { list: matches } },
  );
  await waitFor(() => expect(result.current.editor.loading).toBe(false));
  let saving!: Promise<void>;
  await act(async () => {
    saving = result.current.save([pick(2, 0, revision(1))]);
  });
  rerender({ list: [match] });
  await waitFor(() => expect(reads).toBe(2));
  await act(async () => {
    finishSave();
    await saving;
  });
  expect(result.current.entry(match).saved?.home).toBe(2);

  await act(async () => finishRead());
  expect(result.current.entry(match).saved?.home).toBe(2);
});

it("still asks about a newer pick that another tab continued from during a save", async () => {
  let finishSave!: () => void;
  const saving = new Promise<void>((resolve) => (finishSave = resolve));
  vi.stubGlobal("fetch", async (_: string, options: RequestInit) => {
    if (options.method !== "POST") {
      return Response.json({ predictions: [stored(1, 0, 1)], serverNow });
    }
    await saving;
    return Response.json({ saved: [stored(2, 0, 2)], rejected: [], serverNow });
  });
  const { result } = renderEditor();
  await waitFor(() => expect(result.current.editor.loading).toBe(false));
  act(() => result.current.updateDraft(match, { home: "2", away: "0" }));
  const key = localStorage.key(0)!;
  let saved!: Promise<void>;
  act(() => {
    saved = result.current.save([pick(2, 0, revision(1))]);
  });

  const draft = { home: "7", away: "7" };
  const fromOtherTab = {
    score: draft,
    ...predictionParticipants(match),
    expectedRevision: revision(3),
  };
  localStorage.setItem(key, JSON.stringify({ [match.id]: fromOtherTab }));
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
  await act(async () => {
    finishSave();
    await saved;
  });
  expect(result.current.entry(match)).toMatchObject({
    draft,
    saved: { home: 2, away: 0 },
    expectedRevision: revision(3),
    needsReview: true,
  });
});

/** Answers writes in order. The session has a new token, as after a server restart. */
function serveAfterRestart(
  writes: (() => Response)[],
  session: () => Response = () => signedIn(playerId),
) {
  const sent: { method?: string; path: string; body: unknown; token: string | null }[] = [];
  const state = { sent, sessions: 0, predictions: [stored(1, 0, 1)] };
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    if (path === "/api/v1/player/session") {
      state.sessions += 1;
      return session();
    }
    if (!options.method) return Response.json({ predictions: state.predictions, serverNow });
    const token = new Headers(options.headers).get("X-CSRF-TOKEN");
    sent.push({ method: options.method, path, body: options.body, token });
    return writes[sent.length - 1]();
  });
  return state;
}

const signedIn = (id: string) =>
  Response.json({
    authenticated: true,
    player: { id, displayName: "Kibic", email: "kibic@example.test" },
    csrfToken: "renewed",
  });
const refused = () => new Response(null, { status: 403 });
const accepted = (homeGoals: number, number: number) => () =>
  Response.json({ saved: [stored(homeGoals, 0, number)], rejected: [], serverNow });

async function openEditor() {
  const refreshSession = vi.fn();
  const { result } = renderHook(() =>
    useRoundPredictions(playerId, roundId, matches, true, "csrf", refreshSession, noAction),
  );
  await waitFor(() => expect(result.current.editor.loading).toBe(false));
  act(() => result.current.updateDraft(match, { home: "2", away: "0" }));
  return { result, refreshSession };
}

it("repeats a save that a restarted server refused, with the same picks and a new token", async () => {
  const server = serveAfterRestart([refused, accepted(2, 2), accepted(3, 3)]);
  const { result, refreshSession } = await openEditor();
  await act(() => result.current.save([pick(2, 0, revision(1))]));

  expect(server.sent.map(({ token }) => token)).toEqual(["csrf", "renewed"]);
  expect(server.sent[1].body).toBe(server.sent[0].body);
  expect(result.current.editor.feedback).toMatchObject({ kind: "saved", saved: 1 });
  expect(refreshSession).not.toHaveBeenCalled();

  // The page still holds the old token, but the next save must not be refused again.
  await act(() => result.current.save([pick(3, 0, revision(2))]));
  expect(server.sent.map(({ token }) => token)).toEqual(["csrf", "renewed", "renewed"]);
  expect(server.sessions).toBe(1);
});

it("still asks about a pick from another device when the save is repeated", async () => {
  const server = serveAfterRestart([
    refused,
    () => {
      server.predictions = [stored(4, 4, 2)];
      const rejected = [{ matchId: match.id, reason: "PREDICTION_CHANGED" }];
      return Response.json({ saved: [], rejected, serverNow });
    },
  ]);
  const { result } = await openEditor();
  await act(() => result.current.save([pick(2, 0, revision(1))]));
  await waitFor(() => expect(result.current.entry(match).saved?.home).toBe(4));
  expect(result.current.entry(match)).toMatchObject({
    draft: { home: "2", away: "0" },
    expectedRevision: revision(1),
    needsReview: true,
  });
  expect(server.sent).toHaveLength(2);
});

it.each([
  {
    session: "has ended",
    answer: () => Response.json({ authenticated: false, player: null, csrfToken: "guest" }),
  },
  { session: "belongs to another player", answer: () => signedIn(secondPlayerId) },
  { session: "cannot be read", answer: () => new Response(null, { status: 503 }) },
])("does not repeat a refused save when the session $session", async ({ answer }) => {
  const server = serveAfterRestart([refused], answer);
  const { result, refreshSession } = await openEditor();
  await act(() => result.current.save([pick(2, 0, revision(1))]));
  expect(server.sent).toHaveLength(1);
  expect(result.current.editor.feedback).toEqual({ kind: "session-refresh" });
  expect(result.current.entry(match).draft).toEqual({ home: "2", away: "0" });
  expect(refreshSession).toHaveBeenCalledOnce();
});

it("repeats a refused save only once", async () => {
  const server = serveAfterRestart([refused, refused]);
  const { result, refreshSession } = await openEditor();
  await act(() => result.current.save([pick(2, 0, revision(1))]));
  expect(server.sent).toHaveLength(2);
  expect(server.sessions).toBe(1);
  expect(result.current.editor.feedback).toEqual({ kind: "session-refresh" });
  expect(result.current.entry(match).draft).toEqual({ home: "2", away: "0" });
  expect(refreshSession).toHaveBeenCalledOnce();
});

const lostWrites = [
  {
    failure: "a lost connection",
    fail: () => {
      throw new TypeError("Connection lost");
    },
  },
  {
    failure: "a time limit",
    fail: () => {
      throw new DOMException("Request timed out", "TimeoutError");
    },
  },
  { failure: "a server error", fail: () => new Response(null, { status: 500 }) },
  { failure: "an unavailable server", fail: () => new Response(null, { status: 503 }) },
];

it.each(lostWrites)(
  "checks the stored picks instead of repeating a save after $failure",
  async ({ fail }) => {
    const server = serveAfterRestart([fail]);
    const { result } = await openEditor();
    await act(() => result.current.save([pick(2, 0, revision(1))]));
    expect(server.sent).toHaveLength(1);
    expect(server.sessions).toBe(0);
    expect(result.current.editor.pendingSave).toEqual([pick(2, 0, revision(1))]);
  },
);

it("checks the stored picks when the repeated save loses its answer", async () => {
  const server = serveAfterRestart([refused, lostWrites[0].fail]);
  const { result } = await openEditor();
  await act(() => result.current.save([pick(2, 0, revision(1))]));
  expect(server.sent).toHaveLength(2);
  expect(result.current.editor.feedback).toBeUndefined();
  expect(result.current.editor.pendingSave).toEqual([pick(2, 0, revision(1))]);
});

it.each(["withdraw", "withdrawMany"] as const)(
  "repeats %s with the same version after a restart, and only when nothing was withdrawn",
  async (action) => {
    const withdrawn = { matchId: match.id, status: "WITHDRAWN" };
    const server = serveAfterRestart([
      refused,
      () => Response.json({ ...withdrawn, results: [withdrawn], serverNow }),
      lostWrites[0].fail,
    ]);
    const { result } = await openEditor();
    const withdrawal = [{ matchId: match.id, expectedRevision: revision(1) }];
    await act(() => result.current[action](withdrawal));
    expect(server.sent.map(({ token }) => token)).toEqual(["csrf", "renewed"]);
    expect({ ...server.sent[1], token: null }).toEqual({ ...server.sent[0], token: null });
    expect(result.current.entry(match).saved).toBeNull();
    expect(result.current.entry(match).draft).toEqual({ home: "2", away: "0" });

    await act(() => result.current[action](withdrawal));
    expect(server.sent).toHaveLength(3);
    expect(result.current.editor.feedback).toMatchObject({ kind: "write-unconfirmed" });
  },
);
