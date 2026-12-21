import { afterEach, expect, it, vi } from "vitest";
import { fetchMatchEvents, MatchEventKind } from "./match-events";

afterEach(() => vi.unstubAllGlobals());

it("accepts cards before kickoff without accepting negative scoring times", async () => {
  const matchId = "30000000-0000-4000-8000-000000000001";
  const read = (kind: MatchEventKind) => {
    const event = {
      minute: -5,
      addedTime: null,
      side: "AWAY",
      kind,
      playerName: "Pau Víctor",
      playerPhotoUrl: null,
      relatedPlayerName: null,
      relatedPlayerPhotoUrl: null,
    };
    vi.stubGlobal("fetch", async () =>
      Response.json({ matchId, capturedAt: "2025-05-06T22:00:00Z", events: [event] }),
    );
    return fetchMatchEvents(matchId, new AbortController().signal);
  };
  expect((await read(MatchEventKind.YellowCard))?.events[0].minute).toBe(-5);
  await expect(read(MatchEventKind.Goal)).rejects.toThrow();
});
