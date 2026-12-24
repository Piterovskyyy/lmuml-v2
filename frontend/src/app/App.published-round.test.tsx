import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import { mockWebSocket } from "@/test/mock-web-socket";
import { App } from "./App";

const seasonCode = "sample-2026";
const roundsPath = `/api/v1/seasons/${seasonCode}/betting-rounds`;
const playedRoundId = "40000000-0000-0000-0000-000000000001";
const newRoundId = "40000000-0000-0000-0000-000000000002";
const capturedAt = "2026-10-25T00:35:00Z";
const now = "2026-10-25T12:00:00Z";
const empty = { home: null, away: null };

function round(id: string, number: number, home: string, kickoffAt: string, state: MatchState) {
  const team = (index: number, name: string) => ({
    id: `50000000-0000-0000-0000-00000000000${index}`,
    name,
    logoUrl: null,
  });
  return {
    id,
    number,
    name: `Runda ${number}`,
    publishedAt: "2026-10-01T10:00:00Z",
    awaitingFinal: false,
    matches: [
      {
        id: `30000000-0000-0000-0000-00000000000${number}`,
        tournamentRound: "League Stage - 1",
        kickoffAt,
        status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
        homeTeam: team(number, home),
        awayTeam: team(9, "Inter"),
        scores: {
          total: empty,
          halfTime: empty,
          regulationTime: empty,
          extraTime: empty,
          penalties: empty,
        },
        homeWinner: null,
        awayWinner: null,
      },
    ],
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  mockWebSocket();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function openPage(hash: string) {
  await act(async () => {
    window.history.replaceState(null, "", hash);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
}

it("opens a newly published round from Start after an earlier visit to My Picks", async () => {
  const rounds = [round(playedRoundId, 3, "Arsenal", "2026-10-21T19:00:00Z", MatchState.Finished)];
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/v1/player/session")
      return Response.json({
        authenticated: true,
        csrfToken: "token",
        player: {
          id: "60000000-0000-0000-0000-000000000001",
          displayName: "Kibic",
          email: "kibic@example.test",
        },
      });
    if (path === roundsPath)
      return Response.json({
        season: {
          id: "10000000-0000-0000-0000-000000000001",
          code: seasonCode,
          name: "Sezon testowy",
          startYear: 2026,
        },
        competition: {
          id: "20000000-0000-0000-0000-000000000001",
          code: "sample",
          name: "Liga Mistrzów",
          logoUrl: null,
        },
        rounds,
        // Publishing a round leaves the fixture version unchanged.
        fixturesCapturedAt: capturedAt,
        fixturesRevision: 1,
      });
    if (path.startsWith("/api/v1/player/betting-rounds/"))
      return Response.json({ predictions: [], serverNow: now });
    return new Response(null, { status: 503 });
  });
  window.history.replaceState(null, "", `/?season=${seasonCode}#typy`);
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Runda 3" })).toBeVisible();

  rounds.push(round(newRoundId, 4, "Bayern", "2026-10-28T19:00:00Z", MatchState.Scheduled));
  await openPage("#start");
  const summary = within(await screen.findByRole("region", { name: "Najbliższa runda" }));
  expect(await summary.findByText("Runda 4")).toBeVisible();
  const link = summary.getByRole("link", { name: /Moje typy/ });
  expect(link).toHaveAttribute("href", `#typy?round=${newRoundId}`);

  await openPage(link.getAttribute("href")!);
  expect(await screen.findByRole("heading", { name: "Runda 4" })).toBeVisible();
  expect(screen.queryByText(/Runda z linku/)).toBeNull();
  const goals = await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  fireEvent.change(goals, { target: { value: "2" } });
  expect(goals).toHaveValue("2");
});
