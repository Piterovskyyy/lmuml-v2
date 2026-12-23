import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PlayerSession } from "@/features/account/api/player-account";
import { MatchState } from "@/features/matches/model/match-status";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import type { RoundRecap } from "./api/round-recap";
import { HomePage } from "./HomePage";

vi.mock("./components/HomeCompetitionPreview", () => ({
  HomeCompetitionPreview: ({ onResultsRefresh }: { onResultsRefresh: () => void }) => (
    <button type="button" onClick={onResultsRefresh}>
      Odbierz aktualizację wyników
    </button>
  ),
}));

const seasonCode = "sample-2026";
const sessionPath = "/api/v1/player/session";
const gamePath = `/api/v1/seasons/${seasonCode}/prediction-statistics`;
const rankingPath = `/api/v1/player/seasons/${seasonCode}/ranking`;
const roundsPath = `/api/v1/seasons/${seasonCode}/betting-rounds`;
const recapPath = `/api/v1/seasons/${seasonCode}/round-recap`;
const player = {
  id: "50000000-0000-0000-0000-000000000001",
  displayName: "Ala",
  email: "ala@example.test",
};
const noScore = { home: null, away: null };
const rounds: PublishedRounds = {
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
  rounds: [
    {
      id: "30000000-0000-0000-0000-000000000001",
      number: 1,
      name: "Runda 1",
      publishedAt: "2026-10-01T10:00:00Z",
      awaitingFinal: false,
      matches: [
        {
          id: "40000000-0000-0000-0000-000000000001",
          tournamentRound: "League Stage - 1",
          kickoffAt: "2099-10-01T19:00:00Z",
          status: {
            state: MatchState.Scheduled,
            finishType: null,
            elapsedMinutes: null,
            extraMinutes: null,
          },
          homeTeam: {
            id: "60000000-0000-0000-0000-000000000001",
            name: "Bayern",
            logoUrl: null,
          },
          awayTeam: {
            id: "60000000-0000-0000-0000-000000000002",
            name: "Inter",
            logoUrl: null,
          },
          scores: {
            total: noScore,
            halfTime: noScore,
            regulationTime: noScore,
            extraTime: noScore,
            penalties: noScore,
          },
          homeWinner: null,
          awayWinner: null,
        },
      ],
    },
  ],
};
const publicLeader: PlayerRanking["entries"][number] = {
  position: 2,
  displayName: "Marek",
  points: 19,
  exactScores: 1,
  correctOutcomes: 2,
  settledPredictions: 4,
  isCurrentPlayer: false,
};

function gameResponse(leader = publicLeader) {
  return Response.json({
    seasonName: rounds.season.name,
    playersWithSettledPredictions: 2,
    settledPredictions: 4,
    exactScores: 1,
    correctOutcomes: 2,
    leaders: [leader],
  });
}

function rankingResponse(entries: PlayerRanking["entries"]) {
  return Response.json({ seasonName: rounds.season.name, rounds: [], roundId: null, entries });
}

function serveHome(
  session: PlayerSession,
  entries: PlayerRanking["entries"] = [publicLeader],
  recap: RoundRecap | null = null,
) {
  const fetchHome = vi.fn(async (path: string) => {
    if (path === sessionPath) return Response.json(session);
    if (path === roundsPath) return Response.json(rounds);
    if (path === gamePath) return gameResponse();
    if (path === recapPath) return Response.json({ recap });
    if (path === rankingPath) return rankingResponse(entries);
    throw new Error(`Nieobsługiwany adres w teście: ${path}`);
  });
  vi.stubGlobal("fetch", fetchHome);
  render(<HomePage seasonCode={seasonCode} reduceMotion />);
  return fetchHome;
}

afterEach(() => vi.unstubAllGlobals());

it("shows public leaders to guests without loading a personal overview", async () => {
  const fetchHome = serveHome({ authenticated: false, player: null, csrfToken: "guest-token" });

  const ranking = within(screen.getByRole("region", { name: "Ranking graczy" }));
  expect(await ranking.findByText(publicLeader.displayName)).toBeInTheDocument();
  expect(await screen.findByRole("link", { name: "Zaloguj się, by typować" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Twoja gra" })).not.toBeInTheDocument();
  const paths = fetchHome.mock.calls.map(([path]) => path);
  expect(paths.filter((path) => path === sessionPath)).toHaveLength(1);
  expect(paths).not.toContain(rankingPath);
});

const sampleRecap: RoundRecap = {
  round: { id: rounds.rounds[0].id, number: 2, name: "Runda 2" },
  winners: [{ displayName: "Marek z młyna", points: 45 }],
  biggestClimbers: [{ displayName: "Jan z trybun", placesGained: 2 }],
  personal: {
    points: 33,
    bestMatch: {
      matchId: rounds.rounds[0].matches[0].id,
      homeTeamName: "Bayern",
      awayTeamName: "Inter",
      points: 10,
    },
  },
};

it("links guests to the exact round and suppresses personal information", async () => {
  serveHome({ authenticated: false, player: null, csrfToken: "guest-token" }, [], sampleRecap);

  const recap = within(await screen.findByRole("region", { name: "Podsumowanie rundy" }));
  expect(recap.getByText("Marek z młyna")).toBeVisible();
  expect(recap.getByText("Awans o 2 miejsca")).toBeVisible();
  expect(recap.queryByText("Twoje punkty w rundzie")).not.toBeInTheDocument();
  expect(recap.getByRole("link", { name: "Zobacz ranking rundy" })).toHaveAttribute(
    "href",
    `/?season=${seasonCode}#ranking?round=${sampleRecap.round.id}`,
  );
});

it("keeps the previous recap during a live results refresh, then updates the personal highlight", async () => {
  const fetchHome = serveHome(
    { authenticated: true, player, csrfToken: "player-token" },
    [],
    sampleRecap,
  );
  const recap = within(await screen.findByRole("region", { name: "Podsumowanie rundy" }));
  expect(recap.getByRole("link", { name: /Najlepszy typ.*Bayern.*Inter.*10 pkt/ })).toHaveAttribute(
    "href",
    `/?season=${seasonCode}#mecze?match=${sampleRecap.personal?.bestMatch.matchId}`,
  );
  expect(recap.getByText("33 pkt")).toBeVisible();
  const defaultFetch = fetchHome.getMockImplementation();
  let finishRecap!: (response: Response) => void;
  const pendingRecap = new Promise<Response>((resolve) => {
    finishRecap = resolve;
  });
  fetchHome.mockImplementation(async (path) =>
    path === recapPath ? pendingRecap : defaultFetch!(path),
  );

  fireEvent.click(screen.getByRole("button", { name: "Odbierz aktualizację wyników" }));
  expect(recap.getByText("33 pkt")).toBeVisible();
  await act(async () => {
    finishRecap(
      Response.json({
        recap: { ...sampleRecap, personal: { ...sampleRecap.personal, points: 37 } },
      }),
    );
  });
  expect(recap.getByText("37 pkt")).toBeVisible();
});

it("shares the authenticated session and shows an empty personal overview before scoring", async () => {
  const fetchHome = serveHome({ authenticated: true, player, csrfToken: "player-token" });

  const personal = within(await screen.findByRole("region", { name: "Twoja gra" }));
  expect(personal.getByText(/po rozliczeniu pierwszego typu/)).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Typuj rundę" })).toBeInTheDocument();
  const paths = fetchHome.mock.calls.map(([path]) => path);
  expect(paths.filter((path) => path === sessionPath)).toHaveLength(1);
  expect(paths.filter((path) => path === rankingPath)).toHaveLength(1);
});

it("uses the authenticated player's row for the personal overview", async () => {
  serveHome({ authenticated: true, player, csrfToken: "player-token" }, [
    publicLeader,
    {
      ...publicLeader,
      position: 1,
      displayName: player.displayName,
      points: 31,
      isCurrentPlayer: true,
    },
  ]);

  const personal = within(await screen.findByRole("region", { name: "Twoja gra" }));
  expect(personal.getByText("31")).toBeInTheDocument();
  expect(personal.getByText("50%")).toBeInTheDocument();
});

it("keeps the previous scores visible while a results update refreshes both overviews", async () => {
  const personalEntry = {
    ...publicLeader,
    position: 1,
    displayName: player.displayName,
    points: 31,
    isCurrentPlayer: true,
  };
  const fetchHome = serveHome({ authenticated: true, player, csrfToken: "player-token" }, [
    personalEntry,
  ]);
  const ranking = within(screen.getByRole("region", { name: "Ranking graczy" }));
  const personal = within(await screen.findByRole("region", { name: "Twoja gra" }));
  const refresh = screen.getByRole("button", { name: "Odbierz aktualizację wyników" });
  let finishGame!: (response: Response) => void;
  let finishRanking!: (response: Response) => void;
  const pendingGame = new Promise<Response>((resolve) => {
    finishGame = resolve;
  });
  const pendingRanking = new Promise<Response>((resolve) => {
    finishRanking = resolve;
  });
  fetchHome.mockImplementation(async (path) => {
    if (path === gamePath) return pendingGame;
    if (path === rankingPath) return pendingRanking;
    if (path === roundsPath) return Response.json(rounds);
    if (path === recapPath) return Response.json({ recap: null });
    throw new Error(`Unexpected request: ${path}`);
  });

  fireEvent.click(refresh);

  expect(ranking.getByText("19 pkt")).toBeInTheDocument();
  expect(personal.getByText("31")).toBeInTheDocument();
  await act(async () => {
    finishGame(gameResponse({ ...publicLeader, points: 24 }));
    finishRanking(new Response(null, { status: 500 }));
  });

  expect(ranking.getByText("24 pkt")).toBeInTheDocument();
  expect(personal.getByText("31")).toBeInTheDocument();
  expect(screen.getByText(/Nie udało się odświeżyć Twoich statystyk/)).toBeInTheDocument();

  fetchHome.mockImplementation(async (path) => {
    if (path === gamePath) return gameResponse({ ...publicLeader, points: 24 });
    if (path === rankingPath) return rankingResponse([{ ...personalEntry, points: 35 }]);
    if (path === roundsPath) return Response.json(rounds);
    if (path === recapPath) return Response.json({ recap: null });
    throw new Error(`Unexpected request: ${path}`);
  });
  fireEvent.click(refresh);

  expect(await personal.findByText("35")).toBeInTheDocument();
  expect(screen.queryByText(/Nie udało się odświeżyć Twoich statystyk/)).not.toBeInTheDocument();
  const paths = fetchHome.mock.calls.map(([path]) => path);
  expect(paths.filter((path) => path === sessionPath)).toHaveLength(1);
  expect(paths.filter((path) => path === roundsPath)).toHaveLength(3);
});
