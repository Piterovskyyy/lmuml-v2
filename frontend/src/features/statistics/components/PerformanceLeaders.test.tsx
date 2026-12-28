import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { MatchStatistics } from "@/features/matches/api/match-statistics";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import { chooseOption } from "@/test/choose-option";
import { StageFilter, teamRecords, Venue } from "../model/team-statistics";
import { PerformanceLeaders } from "./PerformanceLeaders";

const noScore = { home: null, away: null };
const match: FootballMatch = {
  id: "1",
  homeTeam: { id: "a", name: "FC Północ", logoUrl: null },
  awayTeam: { id: "b", name: "AC Wschód", logoUrl: null },
  kickoffAt: null,
  tournamentRound: "League Stage - 1",
  status: {
    state: MatchState.Finished,
    finishType: FinishType.RegulationTime,
    elapsedMinutes: 90,
    extraMinutes: null,
  },
  scores: {
    halfTime: { home: 0, away: 1 },
    regulationTime: { home: 3, away: 1 },
    total: { home: 3, away: 1 },
    extraTime: noScore,
    penalties: noScore,
  },
  homeWinner: true,
  awayWinner: false,
};
const team = {
  shotsTotal: 10,
  shotsOnTarget: 5,
  possessionPercent: 60,
  corners: 4,
  fouls: 8,
  saves: null,
};
const statistics: MatchStatistics = {
  matchId: "1",
  capturedAt: "2026-11-01T00:00:00Z",
  home: team,
  away: { ...team, shotsTotal: 6, possessionPercent: 40 },
  periods: [],
};

it("shows one ranking and changes its category, skipping categories without data", async () => {
  const { teams, fixtures } = teamRecords([match], StageFilter.League);
  const leaders = (snapshots?: Map<string, MatchStatistics>) => (
    <PerformanceLeaders
      clubs={teams}
      snapshots={snapshots}
      stage="Faza ligowa"
      venue={Venue.All}
      games={fixtures.length}
    />
  );
  const { rerender } = render(leaders());
  const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");
  expect(rows()[0]).toHaveTextContent("AC Wschód1 M3,00");
  expect(screen.getByText(/Wygrana daje 3 punkty/)).toBeInTheDocument();

  rerender(leaders(new Map([["1", statistics]])));
  const category = screen.getByLabelText("Statystyka liderów");
  chooseOption(category, "Strzały");
  expect(rows().map((row) => row.textContent)).toEqual(["1FC Północ1 M10,00", "2AC Wschód1 M6,00"]);
  expect(screen.getByText(/spotkań\. Pomijamy mecze z dogrywką/)).toHaveTextContent("1 z 1");
  expect(() => chooseOption(category, "Obrony bramkarza")).toThrow();
});
