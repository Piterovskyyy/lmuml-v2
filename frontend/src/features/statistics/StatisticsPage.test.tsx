import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockWebSocket } from "@/test/mock-web-socket";
import { StatisticsPage } from "./StatisticsPage";
import { PlayerLeaderboardCategory } from "./api/player-leaderboards";
import { Consensus, fetchPlayerStatistics } from "./api/prediction-statistics";

const seasonCode = "demo-2026";
const gamePath = `/api/v1/seasons/${seasonCode}/prediction-statistics`;
const playerPath = `/api/v1/player/seasons/${seasonCode}/statistics`;
const sessionPath = "/api/v1/player/session";
const matchesPath = `/api/v1/seasons/${seasonCode}/matches`;
const playerLeaderboardsPath = `/api/v1/seasons/${seasonCode}/player-leaderboards`;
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
const guestSession = { authenticated: false, player: null, csrfToken: "guest-token" };

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("shows season totals to guests without requesting personal results", async () => {
  const fetchStatistics = vi.fn(async (path: string) => {
    if (path === gamePath) return Response.json(game);
    if (path === sessionPath) {
      return Response.json(guestSession);
    }
    return new Response(null, { status: 401 });
  });
  vi.stubGlobal("fetch", fetchStatistics);

  render(<StatisticsPage seasonCode={seasonCode} />);
  fireEvent.click(screen.getByRole("button", { name: "Typowanie" }));

  expect(await screen.findByRole("link", { name: "Zaloguj się" })).toHaveAttribute(
    "href",
    "#konto",
  );
  expect(
    await within(screen.getByRole("region", { name: "Gra w liczbach" })).findByText("182"),
  ).toBeInTheDocument();
  expect(fetchStatistics).not.toHaveBeenCalledWith(playerPath, expect.anything());
});

it("keeps personal points when the consensus label is newer than the client", async () => {
  const pick = {
    matchId: playerSession.player.id,
    round: 1,
    home: 2,
    away: 1,
    points: 2,
    exactScore: false,
    correctOutcome: true,
    consensus: "NEW_LABEL",
  };
  vi.stubGlobal("fetch", async () =>
    Response.json({
      seasonName: game.seasonName,
      totals: playerTotals,
      rounds: [],
      history: { standings: [], picks: [pick] },
    }),
  );
  const stats = await fetchPlayerStatistics(seasonCode, new AbortController().signal);
  expect(stats.history?.picks).toEqual([{ ...pick, consensus: Consensus.Unknown }]);
});

it("shows provider season leaderboards to guests and switches categories without refetching", async () => {
  const capturedAt = "2026-11-25T13:40:00Z";
  const row = {
    rank: 1,
    playerId: 7,
    playerName: "Jan Kowalski",
    playerPhotoUrl: null,
    teamId: 25,
    teamName: "Przykładowy klub",
    teamLogoUrl: null,
    appearances: 7,
    minutes: 603,
    value: 9,
  };
  const fetchLeaderboards = vi.fn(() =>
    Response.json({
      categories: [
        { category: PlayerLeaderboardCategory.Goals, capturedAt, rows: [row] },
        { category: PlayerLeaderboardCategory.Assists, capturedAt, rows: [{ ...row, value: 5 }] },
        { category: PlayerLeaderboardCategory.RedCards, capturedAt, rows: [] },
        { category: "NEW_CATEGORY", capturedAt, rows: [row] },
        {
          category: PlayerLeaderboardCategory.YellowCards,
          capturedAt,
          rows: [row, { ...row, rank: -1 }],
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === gamePath) return Response.json(game);
    if (path === sessionPath) return Response.json(guestSession);
    if (path === playerLeaderboardsPath) return fetchLeaderboards();
    return new Response(null, { status: 404 });
  });

  render(<StatisticsPage seasonCode={seasonCode} />);
  fireEvent.click(screen.getByRole("button", { name: "Piłkarze" }));

  const panel = within(screen.getByRole("region", { name: "Klasyfikacje piłkarzy" }));
  const goalsTable = within(await panel.findByRole("table", { name: "Strzelcy" }));
  expect(panel.getByText(/Nie udało się wyświetlić części klasyfikacji/)).toBeVisible();
  expect(panel.queryByText(/Pełne kolejki/)).not.toBeInTheDocument();
  expect(goalsTable.getByRole("rowheader")).toHaveTextContent(row.playerName);
  expect(goalsTable.getByRole("rowheader")).toHaveTextContent(row.teamName);
  expect(goalsTable.getByRole("cell", { name: "9" })).toBeVisible();
  expect(panel.getByText("25 lis 2026, 14:40")).toHaveAttribute("datetime", capturedAt);

  fireEvent.mouseDown(panel.getByRole("tab", { name: "Asysty" }), { button: 0 });
  const assistsTable = within(panel.getByRole("table", { name: "Asysty" }));
  expect(assistsTable.getByRole("cell", { name: "5" })).toBeVisible();

  fireEvent.keyDown(panel.getByRole("tab", { name: "Żółte kartki" }), { key: "Enter" });
  expect(panel.getByText("Klasyfikacja w tej kategorii jest niedostępna.")).toBeVisible();
  expect(panel.queryByRole("table")).not.toBeInTheDocument();

  fireEvent.keyDown(panel.getByRole("tab", { name: "Czerwone kartki" }), { key: "Enter" });
  expect(panel.getByText("Brak wyników w tej kategorii.")).toBeVisible();
  expect(fetchLeaderboards).toHaveBeenCalledOnce();
});

it("labels only the specific rounds included in a match-based leaderboard", async () => {
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === gamePath) return Response.json(game);
    if (path === sessionPath) return Response.json(guestSession);
    if (path === playerLeaderboardsPath)
      return Response.json({
        leagueRounds: [1, 3],
        categories: [
          {
            category: PlayerLeaderboardCategory.Goals,
            capturedAt: "2026-11-25T13:40:00Z",
            rows: [],
          },
        ],
      });
    return new Response(null, { status: 404 });
  });
  render(<StatisticsPage seasonCode={seasonCode} />);
  fireEvent.click(screen.getByRole("button", { name: "Piłkarze" }));
  expect(await screen.findByText("Faza ligowa · Pełne kolejki 1, 3")).toBeVisible();
});

it("retries a failed leaderboard read and renders the empty-season state", async () => {
  const fetchLeaderboards = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ categories: [] }));
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === gamePath) return Response.json(game);
    if (path === sessionPath) return Response.json(guestSession);
    if (path === playerLeaderboardsPath) return fetchLeaderboards();
    return new Response(null, { status: 404 });
  });

  render(<StatisticsPage seasonCode={seasonCode} />);
  fireEvent.click(screen.getByRole("button", { name: "Piłkarze" }));

  const panel = within(screen.getByRole("region", { name: "Klasyfikacje piłkarzy" }));
  expect(await panel.findByRole("alert")).toHaveTextContent(
    "Nie udało się wczytać klasyfikacji piłkarzy.",
  );
  fireEvent.click(panel.getByRole("button"));
  expect(
    await panel.findByText("Brak zapisanych klasyfikacji piłkarzy w tym sezonie."),
  ).toBeVisible();
  expect(panel.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetchLeaderboards).toHaveBeenCalledTimes(2);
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
  fireEvent.click(screen.getByRole("button", { name: "Typowanie" }));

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
  fireEvent.click(screen.getByRole("button", { name: "Typowanie" }));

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

it("switches the breakdown between player and group without requesting other players' predictions", async () => {
  const analysis = {
    choices: [
      { outcome: "HOME", homeWins: 2, draws: 0, awayWins: 1 },
      { outcome: "DRAW", homeWins: 1, draws: 1, awayWins: 1 },
      { outcome: "AWAY", homeWins: 0, draws: 0, awayWins: 0 },
    ],
    predictedGoals: 13,
    actualGoals: 11,
    oneGoalOff: 1,
    twoGoalsOff: 1,
  };
  const fetchData = vi.fn(async (path: string) => {
    if (path === sessionPath) return Response.json(playerSession);
    if (path === playerPath)
      return Response.json({
        seasonName: game.seasonName,
        totals: playerTotals,
        rounds: [],
        analysis,
      });
    if (path === gamePath)
      return Response.json({
        ...game,
        ...playerTotals,
        correctOutcomes: 4,
        analysis: {
          ...analysis,
          choices: [
            { ...analysis.choices[0], homeWins: 3, awayWins: 0 },
            ...analysis.choices.slice(1),
          ],
        },
      });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchData);
  window.history.replaceState(null, "", "#statystyki?view=predictions");
  render(<StatisticsPage seasonCode={seasonCode} />);
  const panel = within(screen.getByRole("region", { name: "Gra w liczbach" }));
  const toggle = await panel.findByRole("button", { name: "Moje typy" });
  expect(panel.getByText("3 z 3")).toBeVisible();
  const before = fetchData.mock.calls.length;
  fireEvent.click(toggle);
  expect(panel.getByText("2 z 3")).toBeVisible();
  fireEvent.click(panel.getByRole("button", { name: "Typ a wynik" }));
  const matrix = panel.getByRole("table", { name: "Typowane i rzeczywiste rozstrzygnięcia" });
  expect(within(matrix).getAllByText("—")).toHaveLength(3);
  expect(fetchData.mock.calls).toHaveLength(before);
});
