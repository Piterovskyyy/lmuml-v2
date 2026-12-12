import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import { TeamLeagueProgress } from "./TeamLeagueProgress";

vi.mock("chart.js", () => ({
  Chart: class {
    static register() {}
    destroy() {}
  },
}));

const seasonCode = "api-football-2-2024";
const firstTeam = { id: "20000000-0000-0000-0000-000000000001", name: "FC Północ", logoUrl: null };
const secondTeam = {
  id: "20000000-0000-0000-0000-000000000002",
  name: "KS Południe",
  logoUrl: null,
};
const matchesPath = `/api/v1/seasons/${seasonCode}/matches`;
const historyPath = `/api/v1/seasons/${seasonCode}/standings-history?teamId=`;
const capturedAt = "2024-10-25T10:00:00Z";
const emptyScore = { home: null, away: null };

const catalog = {
  season: {
    id: "10000000-0000-0000-0000-000000000001",
    code: seasonCode,
    name: "Liga Mistrzów 2024/25",
    startYear: 2024,
  },
  competition: {
    id: "40000000-0000-0000-0000-000000000001",
    code: "api-football-2",
    name: "Liga Mistrzów",
    logoUrl: null,
  },
  matches: [
    {
      id: "30000000-0000-0000-0000-000000000001",
      tournamentRound: "League Stage - 1",
      kickoffAt: null,
      status: {
        state: MatchState.Scheduled,
        finishType: null,
        elapsedMinutes: null,
        extraMinutes: null,
      },
      homeTeam: firstTeam,
      awayTeam: secondTeam,
      scores: {
        total: emptyScore,
        halfTime: emptyScore,
        regulationTime: emptyScore,
        extraTime: emptyScore,
        penalties: emptyScore,
      },
      homeWinner: null,
      awayWinner: null,
    },
  ],
};

afterEach(() => vi.unstubAllGlobals());

it("loads official observations for the selected club on demand and keeps the separate results mode", async () => {
  const fetchData = vi.fn(async (path: string) => {
    if (path === matchesPath) return Response.json(catalog);
    if (path === historyPath + firstTeam.id) {
      return Response.json({
        seasonCode,
        teamId: firstTeam.id,
        observations: [{ capturedAt, position: 4, played: 2, points: 6 }],
      });
    }
    if (path === historyPath + secondTeam.id) {
      return Response.json({ seasonCode, teamId: secondTeam.id, observations: [] });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchData);

  render(<TeamLeagueProgress seasonCode={seasonCode} onResultsRefresh={vi.fn()} />);
  const official = await screen.findByRole("button", { name: "Oficjalne miejsce" });
  expect(fetchData.mock.calls).toEqual([[matchesPath, expect.anything()]]);

  fireEvent.click(official);
  const timeline = await screen.findByRole("list", {
    name: "Oficjalne miejsca według daty odczytu",
  });
  const point = within(timeline).getByRole("listitem");
  expect(point.querySelector("time")).toHaveAttribute("datetime", capturedAt);
  expect(within(point).getByText("4. miejsce")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Wybierz drużynę"), { target: { value: secondTeam.id } });
  expect(await screen.findByText(/Brakuje zapisanej historii tej drużyny/)).toBeInTheDocument();
  expect(screen.queryByText("4. miejsce")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Miejsce z wyników" }));
  expect(screen.getByText("Brakuje pełnych wyników od pierwszej kolejki.")).toBeInTheDocument();
});
