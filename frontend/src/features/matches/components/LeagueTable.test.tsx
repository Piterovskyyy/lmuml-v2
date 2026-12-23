import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { FormResult } from "../api/season-matches";
import { LeagueTable } from "./LeagueTable";

it("shows recent results from the oldest and says when the table was downloaded", () => {
  const team = { id: "team-1", name: "Liverpool", logoUrl: null };
  const totals = { played: 5, won: 4, drawn: 0, lost: 1, goalsFor: 9, goalsAgainst: 3 };
  render(
    <LeagueTable
      seasonCode="season"
      competitionLabel="Liga Mistrzów"
      table={{
        rows: [
          {
            ...totals,
            team,
            position: 1,
            points: 12,
            goalDifference: 6,
            // The provider starts with the newest match: a defeat after four wins.
            form: [FormResult.Loss, FormResult.Win, FormResult.Win, FormResult.Win, FormResult.Win],
          },
        ],
        countedMatches: 5,
        isFinal: false,
        sharedPositions: false,
        capturedAt: "2026-12-21T20:15:00Z",
      }}
    />,
  );

  const row = screen.getByRole("row", { name: /Liverpool/ });
  expect(row).toHaveTextContent("zwycięstwo, zwycięstwo, zwycięstwo, zwycięstwo, porażka");
  expect(row).toHaveTextContent("ZZZZP");
  expect(screen.getByText(/Ostatnie mecze od najstarszego/)).toHaveTextContent("Z – zwycięstwo");
  expect(screen.getByText("21.12.2026, 21:15")).toHaveAttribute("datetime", "2026-12-21T20:15:00Z");
});
