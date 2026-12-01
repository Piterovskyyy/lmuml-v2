import { act, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockWebSocket } from "@/test/mock-web-socket";
import { StatisticsPage } from "./StatisticsPage";

const seasonCode = "demo-2026";
const gamePath = `/api/v1/seasons/${seasonCode}/prediction-statistics`;
const playerPath = `/api/v1/player/seasons/${seasonCode}/statistics`;
const sessionPath = "/api/v1/player/session";
const matchesPath = `/api/v1/seasons/${seasonCode}/matches`;
const game = {
  seasonName: "Sezon demonstracyjny",
  playersWithSettledPredictions: 17,
  settledPredictions: 182,
  exactScores: 23,
  correctOutcomes: 75,
};
const playerSession = {
  authenticated: true,
  csrfToken: "player-token",
  player: {
    id: "50000000-0000-0000-0000-000000000001",
    displayName: "Ala",
    email: "ala@test",
  },
};
const playerTotals = { points: 2, settledPredictions: 6, exactScores: 2, correctOutcomes: 3 };

afterEach(() => vi.unstubAllGlobals());

it("shows season totals to guests without requesting personal results", async () => {
  const fetchStatistics = vi.fn(async (path: string) => {
    if (path === gamePath) return Response.json(game);
    if (path === sessionPath) {
      return Response.json({ authenticated: false, player: null, csrfToken: "guest-token" });
    }
    return new Response(null, { status: 401 });
  });
  vi.stubGlobal("fetch", fetchStatistics);

  render(<StatisticsPage seasonCode={seasonCode} />);

  expect(await screen.findByRole("link", { name: "Zaloguj się" })).toHaveAttribute(
    "href",
    "#konto",
  );
  expect(
    await within(screen.getByRole("region", { name: "Gra w liczbach" })).findByText("182"),
  ).toBeInTheDocument();
  expect(fetchStatistics).not.toHaveBeenCalledWith(playerPath, expect.anything());
});

it("shows signed points by round and accuracy from settled predictions", async () => {
  const fetchStatistics = vi.fn(async (path: string) => {
    if (path === gamePath) return Response.json(game);
    if (path === sessionPath) {
      return Response.json(playerSession);
    }
    if (path === playerPath) {
      return Response.json({
        seasonName: game.seasonName,
        totals: playerTotals,
        rounds: [4, 0, -2].map((points, index) => ({
          id: `60000000-0000-0000-0000-00000000000${index + 1}`,
          number: index + 1,
          name: `Runda ${index + 1}`,
          points,
          settledPredictions: 2,
          exactScores: points > 0 ? 2 : 0,
          correctOutcomes: points > 0 ? 2 : points === 0 ? 1 : 0,
        })),
      });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchStatistics);

  render(<StatisticsPage seasonCode={seasonCode} />);

  const personal = within(screen.getByRole("region", { name: "Moje statystyki" }));
  const rounds = await personal.findAllByRole("listitem");
  expect(within(rounds[0]).getByText("4 pkt")).toBeInTheDocument();
  expect(within(rounds[1]).getByText("0 pkt")).toBeInTheDocument();
  expect(within(rounds[2]).getByText("-2 pkt")).toBeInTheDocument();
  expect(personal.getByText("33,3% skuteczności")).toBeInTheDocument();
  expect(personal.getByText("50% skuteczności")).toBeInTheDocument();
  expect(fetchStatistics).toHaveBeenCalledWith(playerPath, expect.anything());
});

it("updates both statistics from one season subscription and preserves data during refresh", async () => {
  const sockets = mockWebSocket();
  const initialFixtures = "2026-10-25T00:35:00Z";
  const newStandings = "2026-10-25T00:36:00Z";
  const newFixtures = "2026-10-25T00:37:00Z";
  const finalFixtures = "2026-10-25T00:38:00Z";
  let fixturesCapturedAt = initialFixtures;
  let standingsCapturedAt: string | null = null;
  const fetchMatches = vi.fn(() =>
    Response.json({
      season: {
        id: "40000000-0000-0000-0000-000000000001",
        code: seasonCode,
        name: game.seasonName,
        startYear: 2026,
      },
      competition: {
        id: "50000000-0000-0000-0000-000000000001",
        code: "demo-cup",
        name: "Puchar demonstracyjny",
        logoUrl: null,
      },
      matches: [],
      standings: standingsCapturedAt ? { capturedAt: standingsCapturedAt, rows: [] } : null,
      fixturesCapturedAt,
    }),
  );
  let finishRefresh!: () => void;
  const refresh = new Promise<void>((resolve) => {
    finishRefresh = resolve;
  });
  const playerStats = { seasonName: game.seasonName, totals: playerTotals, rounds: [] };
  const fetchGame = vi
    .fn()
    .mockResolvedValueOnce(Response.json(game))
    .mockImplementationOnce(async () => {
      await refresh;
      return Response.json({ ...game, settledPredictions: 183 });
    })
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const fetchPlayer = vi
    .fn()
    .mockResolvedValueOnce(Response.json(playerStats))
    .mockImplementationOnce(async () => {
      await refresh;
      return Response.json({ ...playerStats, totals: { ...playerTotals, settledPredictions: 7 } });
    })
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath) return Response.json(playerSession);
    if (path === matchesPath) return fetchMatches();
    if (path === gamePath) return fetchGame();
    if (path === playerPath) return fetchPlayer();
    return new Response(null, { status: 404 });
  });

  render(<StatisticsPage seasonCode={seasonCode} />);

  const publicStats = within(screen.getByRole("region", { name: "Gra w liczbach" }));
  const personal = within(screen.getByRole("region", { name: "Moje statystyki" }));
  expect(await publicStats.findByText("182")).toBeInTheDocument();
  expect(await personal.findByText("6")).toBeInTheDocument();
  await waitFor(() => expect(sockets).toHaveLength(1));
  act(() => {
    sockets[0].open();
    sockets[0].fixtures(initialFixtures, null);
  });
  expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: "subscribe", seasonCode }));
  expect(fetchMatches).toHaveBeenCalledOnce();

  standingsCapturedAt = newStandings;
  await act(async () => sockets[0].fixtures(initialFixtures, newStandings));
  expect(fetchMatches).toHaveBeenCalledTimes(2);
  expect(fetchGame).toHaveBeenCalledOnce();
  expect(fetchPlayer).toHaveBeenCalledOnce();

  fixturesCapturedAt = newFixtures;
  act(() => {
    sockets[0].fixtures(newFixtures, newStandings);
    sockets[0].fixtures(newFixtures, newStandings);
  });
  expect(fetchGame).toHaveBeenCalledTimes(2);
  expect(fetchPlayer).toHaveBeenCalledTimes(2);
  expect(publicStats.getByText("182")).toBeInTheDocument();
  expect(personal.getByText("6")).toBeInTheDocument();

  finishRefresh();
  expect(await publicStats.findByText("183")).toBeInTheDocument();
  expect(await personal.findByText("7")).toBeInTheDocument();
  expect(sockets).toHaveLength(1);

  fixturesCapturedAt = finalFixtures;
  act(() => sockets[0].fixtures(finalFixtures, newStandings));
  expect(await publicStats.findByRole("alert")).toHaveTextContent("Pokazujemy poprzednie dane.");
  expect(publicStats.getByText("183")).toBeInTheDocument();
  expect(await personal.findByRole("link", { name: "Zaloguj się" })).toBeInTheDocument();
  expect(personal.queryByText("7")).toBeNull();
});
