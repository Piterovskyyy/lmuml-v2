import type { ReactElement } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import { PredictionHistoryDialog } from "@/features/predictions/components/PredictionHistoryDialog";
import { RankingScoringGuide } from "@/features/ranking/components/RankingScoringGuide";
import { PerformanceLeaders } from "@/features/statistics/components/PerformanceLeaders";
import { TeamComparison } from "@/features/statistics/components/TeamComparison";
import { StageFilter, teamRecords, Venue } from "@/features/statistics/model/team-statistics";
import { homeMatch, homeSeason } from "@/test/home-server";

const { teams } = teamRecords(
  ["Arsenal", "Bayern", "Celtic"].map((name, index) => {
    const match = homeMatch(index + 1, name, "2026-10-21T19:00:00Z", MatchState.Finished, [2, 1]);
    const scores = { ...match.scores, halfTime: { home: 1, away: 0 } };
    return { ...match, scores, tournamentRound: "League Stage - 1" };
  }),
  StageFilter.League,
);

beforeEach(() => {
  vi.stubGlobal("fetch", async () => Response.json([]));
  window.history.replaceState(null, "", "/#start");
  window.history.pushState(null, "", "/#ranking");
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const dialogs: { trigger: RegExp; view: ReactElement }[] = [
  { trigger: /Jak liczymy punkty/, view: <RankingScoringGuide /> },
  {
    trigger: /Historia typów/,
    view: (
      <PredictionHistoryDialog
        refreshSession={() => {}}
        playerId="gracz"
        roundId="runda"
        roundName="Runda 1"
      />
    ),
  },
  {
    trigger: /Porównaj/,
    view: (
      <TeamComparison teams={teams} initial={teams[0]} seasonCode={homeSeason} scope="Faza ligowa">
        <button type="button">Porównaj</button>
      </TeamComparison>
    ),
  },
  {
    trigger: /Pokaż ranking/,
    view: <PerformanceLeaders clubs={teams} stage="Faza ligowa" venue={Venue.All} games={3} />,
  },
];

it.each(dialogs)("Back closes the dialog opened with $trigger, not the page", async (dialog) => {
  render(dialog.view);
  fireEvent.click(screen.getByRole("button", { name: dialog.trigger }));
  expect(await screen.findByRole("dialog")).toBeVisible();

  await act(async () => {
    const arrived = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    window.history.back();
    await arrived;
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(window.location.hash).toBe("#ranking");
});
