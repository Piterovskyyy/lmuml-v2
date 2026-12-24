import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FootballMatch, SeasonMatchesResponse } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import { HomeCompetitionPreview } from "./HomeCompetitionPreview";

const seasonCode = "sample-2026";
const noScore = { home: null, away: null };

function fixture(index: number, kickoff: number, state = MatchState.Scheduled): FootballMatch {
  const total = state === MatchState.Live ? { home: 0, away: 0 } : noScore;
  return {
    id: `30000000-0000-0000-0000-00000000000${index}`,
    tournamentRound: "League Stage - 1",
    kickoffAt: new Date(kickoff).toISOString(),
    status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
    homeTeam: {
      id: `50000000-0000-0000-0000-00000000000${index}`,
      name: `FC Północ ${index}`,
      logoUrl: null,
    },
    awayTeam: {
      id: `60000000-0000-0000-0000-00000000000${index}`,
      name: `Goście ${index}`,
      logoUrl: null,
    },
    scores: {
      total,
      halfTime: noScore,
      regulationTime: noScore,
      extraTime: noScore,
      penalties: noScore,
    },
    homeWinner: null,
    awayWinner: null,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("keeps the open match after kickoff and drops it from the closest fixtures once closed", async () => {
  let now = Date.now();
  const kickoff = now + 30_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path !== `/api/v1/seasons/${seasonCode}/matches`) {
        return new Response(null, { status: 404 });
      }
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
        matches: [
          fixture(
            1,
            kickoff,
            now < kickoff
              ? MatchState.Scheduled
              : now < kickoff + 7200000
                ? MatchState.Live
                : MatchState.Finished,
          ),
          ...[2, 3, 4].map((index) => fixture(index, kickoff + index * 86_400_000)),
        ],
      } satisfies SeasonMatchesResponse);
    }),
  );
  const { container } = render(
    <div id="main-content">
      <main tabIndex={-1}>
        <HomeCompetitionPreview seasonCode={seasonCode} onResultsRefresh={vi.fn()} />
      </main>
    </div>,
  );

  fireEvent.click(await screen.findByRole("button", { name: /FC Północ 1/ }));
  const dialog = await screen.findByRole("dialog", { name: "FC Północ 1 — Goście 1" });
  expect(dialog).toHaveTextContent("Zaplanowany");
  expect(screen.queryByText("FC Północ 4")).not.toBeInTheDocument();

  now += 90_000;
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(dialog).toHaveTextContent("Na żywo"));
  expect(container.querySelector(".home-fixture-row")).toHaveTextContent("Na żywo");
  now += 86_400_000;
  fireEvent(document, new Event("visibilitychange"));
  expect(await screen.findByText("FC Północ 4")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(dialog).toHaveTextContent("Zakończony");

  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(window.history.state?.matchDialog).toBeUndefined());
  expect(screen.queryByText("FC Północ 1")).not.toBeInTheDocument();
  await waitFor(() => expect(container.querySelector("main")).toHaveFocus());
});
