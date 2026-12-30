import { TeamRankings } from "./TeamRankings";
import { seasonMatchesResponseSchema } from "@/features/matches/api/season-matches";
import { chooseOption } from "@/test/choose-option";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import { TeamLeagueProgress } from "./TeamLeagueProgress";

vi.mock("chart.js", () => ({
  Chart: class {
    static register() {}
    destroy() {}
    update() {}
  },
}));

const seasonCode = "api-football-2-2024";
const firstTeam = { id: "20000000-0000-0000-0000-000000000001", name: "FC Północ", logoUrl: null };
const secondTeam = {
  id: "20000000-0000-0000-0000-000000000002",
  name: "KS Południe",
  logoUrl: null,
};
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

  render(<TeamLeagueProgress data={seasonMatchesResponseSchema.parse(catalog)} />);
  const official = await screen.findByRole("button", { name: "Oficjalne miejsce" });
  expect(fetchData).not.toHaveBeenCalled();

  fireEvent.click(official);
  const timeline = await screen.findByRole("list", {
    name: "Oficjalne miejsca według daty odczytu",
  });
  const point = within(timeline).getByRole("listitem");
  expect(point.querySelector("time")).toHaveAttribute("datetime", capturedAt);
  expect(within(point).getByText("4. miejsce")).toBeInTheDocument();

  chooseOption(screen.getByLabelText("Wybierz drużynę"), secondTeam.name);
  expect(await screen.findByText(/Brakuje zapisanej historii tej drużyny/)).toBeInTheDocument();
  expect(screen.queryByText("4. miejsce")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Miejsce z wyników" }));
  expect(screen.getByText("Brakuje pełnych wyników od pierwszej kolejki.")).toBeInTheDocument();
});

it("filters by name without renumbering teams and shows the selected team's results", () => {
  const fixture = catalog.matches[0];
  const score = { home: 1, away: 2 };
  const data = seasonMatchesResponseSchema.parse({
    ...catalog,
    matches: [
      {
        ...fixture,
        status: { ...fixture.status, state: MatchState.Finished },
        scores: {
          ...fixture.scores,
          regulationTime: score,
          total: score,
          halfTime: { home: 0, away: 1 },
        },
      },
    ],
  });
  render(<TeamRankings data={data} />);
  fireEvent.click(screen.getByText("Gole, wyniki i statystyki połów"));
  expect(
    screen.getByRole("table", { name: "Wynik do przerwy a wynik po 90 minutach" }),
  ).toHaveTextContent("100%");
  fireEvent.click(screen.getByRole("button", { name: "II połowa" }));
  expect(screen.getByText("1 : 1")).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox", { name: "Szukaj drużyny" }), {
    target: { value: "polnoc" },
  });
  const row = screen.getByRole("button", { name: /^2\. FC Północ/ });
  expect(row).toHaveTextContent("1,00");
  fireEvent.click(row);
  const modal = within(screen.getByRole("dialog", { name: "Porównanie drużyn" }));
  expect(modal.getByRole("combobox", { name: "Pierwsza drużyna" })).toHaveTextContent(
    firstTeam.name,
  );
  expect(modal.getByRole("button", { name: /K1, KS Południe, 1 : 2, u siebie/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(modal.getByRole("button", { name: /K1, FC Północ, 2 : 1, na wyjeździe/ })).toBeVisible();
});

it("keeps the race filters across views and opens the opponent for a result using only the catalog", async () => {
  const fetchData = vi.fn();
  vi.stubGlobal("fetch", fetchData);
  const base = seasonMatchesResponseSchema.parse(catalog);
  const match = base.matches[0];
  const matches = Array.from({ length: 18 }, (_, i) => ({
    ...match,
    id: String(i),
    homeTeam: { ...firstTeam, id: "h" + i, name: firstTeam.name + " " + i },
    awayTeam: { ...secondTeam, id: "a" + i, name: secondTeam.name + " " + i },
    status: { ...match.status, state: MatchState.Finished },
    scores: { ...match.scores, regulationTime: { home: 2, away: 1 } },
  }));
  render(<TeamLeagueProgress data={{ ...base, matches }} reduceMotion />);
  fireEvent.click(screen.getByText("Słupki"));
  chooseOption(screen.getByLabelText("Miara na wykresie"), "Punkty");
  fireEvent.click(screen.getByText("Tylko wybrane"));
  const shown = () =>
    within(screen.getByRole("list", { name: "Punkty po kolejce 1" })).getAllByRole("listitem");
  expect(shown()).toHaveLength(3);
  fireEvent.click(screen.getByText("Forma"));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "polnoc 16" } });
  fireEvent.click(screen.getByRole("button", { name: /Kolejka 1 · FC Północ 16/ }));
  expect(await screen.findByRole("dialog", { name: "Wynik meczu" })).toHaveTextContent(
    "KS Południe 16",
  );
  fireEvent.keyDown(document, { key: "Escape" });
  fireEvent.click(screen.getByText("Rekordy"));
  expect(screen.getByText("Seria zwycięstw")).toBeVisible();
  expect(screen.queryByText("Odrobione straty")).toBeNull();
  fireEvent.click(screen.getByText("Wyścig drużyn"));
  expect(shown()).toHaveLength(3);

  // A removed button must leave the focus next to its place.
  const pins = () => screen.queryAllByRole("button", { name: /^Usuń wyróżnienie/ });
  const [, middle, last] = pins();
  fireEvent.click(middle);
  expect(last).toHaveFocus();
  fireEvent.click(last);
  expect(pins()).toHaveLength(1);
  expect(pins()[0]).toHaveFocus();
  fireEvent.click(pins()[0]);
  expect(screen.getByRole("combobox", { name: /Dodaj drużynę/ })).toHaveFocus();
  expect(fetchData).not.toHaveBeenCalled();
});
