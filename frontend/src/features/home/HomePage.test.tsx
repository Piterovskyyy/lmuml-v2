import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PlayerSession } from "@/features/account/api/player-account";
import { MatchState } from "@/features/matches/model/match-status";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import { HomePage } from "./HomePage";

vi.mock("./components/HomeCompetitionPreview", () => ({
  HomeCompetitionPreview: () => null,
}));

const seasonCode = "sample-2026";
const sessionPath = "/api/v1/player/session";
const gamePath = `/api/v1/seasons/${seasonCode}/prediction-statistics`;
const rankingPath = `/api/v1/player/seasons/${seasonCode}/ranking`;
const roundsPath = `/api/v1/seasons/${seasonCode}/betting-rounds`;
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

function serveHome(session: PlayerSession, entries: PlayerRanking["entries"] = [publicLeader]) {
  const fetchHome = vi.fn(async (path: string) => {
    if (path === sessionPath) return Response.json(session);
    if (path === roundsPath) return Response.json(rounds);
    if (path === gamePath) {
      return Response.json({
        seasonName: rounds.season.name,
        playersWithSettledPredictions: 2,
        settledPredictions: 4,
        exactScores: 1,
        correctOutcomes: 2,
        leaders: [publicLeader],
      });
    }
    if (path === rankingPath) {
      return Response.json({ seasonName: rounds.season.name, rounds: [], roundId: null, entries });
    }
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
