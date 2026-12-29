import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchStatisticsPeriod } from "../api/match-statistics";
import type { FootballMatch } from "../api/season-matches";
import { MatchState } from "../model/match-status";
import { MatchDetailsDialog } from "./MatchDetailsDialog";

const matchId = "30000000-0000-4000-8000-000000000001";
const statisticsUrl = `/api/v1/matches/${matchId}/statistics`;
const eventsUrl = `/api/v1/matches/${matchId}/events`;
const lineupsUrl = `/api/v1/matches/${matchId}/lineups`;
const previewUrl = `/api/v1/matches/${matchId}/preview`;
const playerStatisticsUrl = `/api/v1/matches/${matchId}/player-statistics`;
const igorPhoto = "https://media.api-sports.io/football/players/123.png";
const michalPhoto = "https://media.api-sports.io/football/players/124.png";
const piotrPhoto = "https://media.api-sports.io/football/players/125.png";
const coachPhoto = "https://media.api-sports.io/football/coachs/501.png";
const stats = {
  matchId,
  capturedAt: "2026-10-21T21:00:00Z",
  home: {
    shotsTotal: 12,
    shotsOnTarget: 0,
    possessionPercent: 57.5,
    corners: 2,
    fouls: 9,
    saves: null,
  },
  away: {
    shotsTotal: 7,
    shotsOnTarget: null,
    possessionPercent: 42.5,
    corners: 3,
    fouls: 8,
    saves: null,
  },
};
const matchEvents = {
  matchId,
  capturedAt: "2026-10-21T21:00:00Z",
  events: [
    {
      minute: 45,
      addedTime: 2,
      side: "HOME",
      kind: "GOAL",
      playerName: "Igor Bartoś",
      playerPhotoUrl: igorPhoto,
      relatedPlayerName: "Michał Czajka",
      relatedPlayerPhotoUrl: michalPhoto,
    },
    {
      minute: 45,
      addedTime: 2,
      side: "AWAY",
      kind: "YELLOW_CARD",
      playerName: null,
      relatedPlayerName: null,
    },
    {
      minute: 68,
      addedTime: null,
      side: "AWAY",
      kind: "SUBSTITUTION",
      playerName: "Andrzej Żak",
      relatedPlayerName: "Piotr Zięba",
      relatedPlayerPhotoUrl: piotrPhoto,
    },
    {
      minute: 72,
      addedTime: null,
      side: null,
      kind: "VIDEO_REVIEW_FUTURE",
      playerName: null,
      relatedPlayerName: null,
    },
  ],
};
const matchLineups = {
  matchId,
  capturedAt: "2026-10-21T20:00:00Z",
  home: {
    formation: "4-3-3",
    coachName: "Roman Ostoja",
    coachPhotoUrl: coachPhoto,
    starters: [
      { name: "Igor Bartoś", number: 11, position: "FORWARD", gridRow: null, gridColumn: null },
    ],
    substitutes: [
      {
        name: "Michał Czajka",
        number: null,
        position: "MIDFIELDER",
        gridRow: null,
        gridColumn: null,
      },
    ],
  },
  away: {
    formation: "3-5-2",
    coachName: "Tomasz Polak",
    starters: [
      { name: "Piotr Zięba", number: 1, position: "GOALKEEPER", gridRow: 1, gridColumn: 1 },
    ],
    substitutes: [
      { name: "Andrzej Żak", number: 4, position: "DEFENDER", gridRow: null, gridColumn: null },
    ],
  },
};
const matchPreview = {
  matchId,
  homeForm: {
    capturedAt: "2026-10-19T13:00:00Z",
    recentForm: "WWLWD",
    played: 5,
    won: 3,
    drawn: 1,
    lost: 1,
    goalsFor: 9,
    goalsAgainst: 4,
    cleanSheets: 0,
  },
  awayForm: null,
  headToHead: {
    capturedAt: "2026-10-19T13:00:00Z",
    items: [
      {
        kickoffAt: "2025-11-24T20:00:00Z",
        competition: "Puchar Europy",
        homeTeam: "Goście",
        awayTeam: "FC Północ",
        homeGoals: 1,
        awayGoals: 2,
      },
    ],
  },
  absences: {
    capturedAt: "2026-10-20T13:00:00Z",
    items: [
      { side: "HOME", playerName: "Tomasz Mazur", status: "MISSING", reason: "Zawieszenie" },
      { side: "AWAY", playerName: "Paweł Adamczyk", status: "QUESTIONABLE", reason: null },
    ],
  },
};
const matchPlayerStats = {
  matchId,
  capturedAt: "2026-10-21T21:00:00Z",
  home: [
    {
      name: "Igor Bartoś",
      number: 11,
      position: "FORWARD",
      photoUrl: igorPhoto,
      minutes: 90,
      rating: 8.5,
      goals: 2,
      assists: 0,
      shotsTotal: 4,
      shotsOnTarget: 3,
      passesTotal: 38,
      keyPasses: 5,
      tackles: 0,
      saves: null,
    },
    {
      name: "Michał Czajka",
      number: null,
      position: "MIDFIELDER",
      photoUrl: "not a URL",
      minutes: 55,
      rating: 6.9,
      goals: 0,
      assists: 1,
      shotsTotal: 0,
      shotsOnTarget: 0,
      passesTotal: 25,
      keyPasses: 2,
      tackles: 3,
      saves: null,
    },
    {
      name: "Witold Wrona",
      number: 20,
      position: "MIDFIELDER",
      minutes: null,
      rating: null,
      goals: null,
      assists: null,
      shotsTotal: null,
      shotsOnTarget: null,
      passesTotal: null,
      keyPasses: null,
      tackles: null,
      saves: null,
    },
  ],
  away: [
    {
      name: "Piotr Zięba",
      number: 1,
      position: "GOALKEEPER",
      minutes: 90,
      rating: null,
      goals: null,
      assists: null,
      shotsTotal: null,
      shotsOnTarget: null,
      passesTotal: 15,
      keyPasses: 0,
      tackles: 0,
      saves: 3,
    },
    {
      name: "Łukasz Pawlak",
      number: 10,
      position: "FORWARD",
      minutes: 0,
      rating: null,
      goals: null,
      assists: null,
      shotsTotal: null,
      shotsOnTarget: null,
      passesTotal: null,
      keyPasses: null,
      tackles: null,
      saves: null,
    },
  ],
};

function createMatch(state = MatchState.Finished) {
  const empty = { home: null, away: null };
  const match: FootballMatch = {
    id: matchId,
    tournamentRound: "League Stage - 2",
    kickoffAt: "2026-10-21T19:00:00Z",
    status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
    homeTeam: { id: "10000000-0000-4000-8000-000000000001", name: "FC Północ", logoUrl: null },
    awayTeam: { id: "20000000-0000-4000-8000-000000000001", name: "Goście", logoUrl: null },
    scores: {
      total: { home: 1, away: 0 },
      regulationTime: { home: 1, away: 0 },
      halfTime: { home: 0, away: 0 },
      extraTime: empty,
      penalties: empty,
    },
    homeWinner: null,
    awayWinner: null,
  };
  return match;
}

function showMatch(state = MatchState.Finished) {
  const match = createMatch(state);
  render(
    <MatchDetailsDialog match={match}>
      <button type="button">Szczegóły meczu</button>
    </MatchDetailsDialog>,
  );
  return screen.getByRole("button", { name: "Szczegóły meczu" });
}

afterEach(() => vi.unstubAllGlobals());

it("explains the latest change to the regulation score", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  const match = createMatch();
  match.scoreCorrection = { previous: { home: 1, away: 1 }, correctedAt: "2026-10-22T13:02:00Z" };
  render(
    <MatchDetailsDialog match={match}>
      <button>Otwórz</button>
    </MatchDetailsDialog>,
  );
  fireEvent.click(screen.getByText("Otwórz"));
  expect(await screen.findByText(/Korekta wyniku po 90 minutach/)).toHaveTextContent(
    "1 : 1 → 1 : 0",
  );
});

it("announces a goal while the details are open, because the page behind them is silent", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  const match = createMatch(MatchState.Live);
  const details = (shown: FootballMatch) => (
    <MatchDetailsDialog match={shown}>
      <button>Otwórz</button>
    </MatchDetailsDialog>
  );
  const view = render(details(match));
  fireEvent.click(screen.getByText("Otwórz"));
  await screen.findByRole("tab", { name: "Przebieg" });
  const announcement = document.querySelector("[data-score-announcement]");
  expect(announcement).toBeEmptyDOMElement();

  const scores = { ...match.scores, total: { home: 1, away: 1 } };
  view.rerender(details({ ...match, scores }));
  expect(announcement).toHaveTextContent("FC Północ 1 : 1 Goście");
});

it("shows the score that counts while extra time is on", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  const match = createMatch(MatchState.Live);
  match.status.elapsedMinutes = 105;
  match.scores.total = { home: 2, away: 0 };
  render(
    <MatchDetailsDialog match={match}>
      <button>Otwórz</button>
    </MatchDetailsDialog>,
  );
  fireEvent.click(screen.getByText("Otwórz"));
  expect((await screen.findByText("Po 90 minutach")).nextSibling).toHaveTextContent("1 : 0");
  expect(screen.getByText(/Punkty w grze liczymy za wynik po 90 minutach/)).toBeVisible();
});

async function selectStatistics() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Statystyki" }), { button: 0 });
}

async function selectLineups() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Składy" }), { button: 0 });
}

it("puts Close before the tabs, because Shift+Tab leaves them only for an earlier control", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  fireEvent.click(showMatch());
  const tabs = await screen.findByRole("tablist");
  const close = screen.getByRole("button", { name: "Zamknij" });
  expect(tabs.compareDocumentPosition(close)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
});

it("loads the venue only after opening its section", async () => {
  const venueUrl = `/api/v1/matches/${matchId}/venue`;
  const fetchMock = vi.fn(async (url: string) =>
    url === venueUrl
      ? Response.json({
          name: "Allianz Arena",
          city: "München",
          address: "Werner-Heisenberg-Allee 25",
          country: "Germany",
          capacity: 75024,
          surface: "grass",
          imageUrl: null,
        })
      : new Response(null, { status: 404 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  fireEvent.click(showMatch());
  expect(fetchMock).not.toHaveBeenCalledWith(venueUrl, expect.anything());

  fireEvent.click(await screen.findByText("Stadion", { selector: "summary" }));

  expect(await screen.findByRole("heading", { name: "Allianz Arena" })).toBeVisible();
  expect(screen.getByText("Trawa naturalna")).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(venueUrl, expect.anything());
});

describe("Match details statistics", () => {
  it("loads statistics on tab activation and shows zero, missing values and percentages separately", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === statisticsUrl ? Response.json(stats) : new Response(null, { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const trigger = showMatch();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    await screen.findByRole("tab", { name: "Przebieg" });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(eventsUrl, expect.anything());
    const dialog = within(screen.getByRole("dialog"));
    const scrollArea = dialog.getByRole("region", { name: "Dane meczu" });
    expect(dialog.getByText("Do przerwy")).toBeVisible();
    scrollArea.scrollTop = 320;
    await selectStatistics();

    expect(scrollArea.scrollTop).toBe(0);
    expect(dialog.queryByText("Do przerwy")).not.toBeInTheDocument();
    const selectedPanel = within(dialog.getByRole("tabpanel", { name: "Statystyki" }));
    const comparison = within(
      await selectedPanel.findByRole("region", { name: "Statystyki meczu" }),
    );
    expect(await comparison.findByText("57,5%")).toBeInTheDocument();
    expect(comparison.getByText("42,5%")).toBeInTheDocument();
    const onTarget = comparison.getByText("Strzały celne").nextElementSibling;
    expect(onTarget).toHaveTextContent("FC Północ: 0");
    expect(onTarget).toHaveTextContent("Goście: brak danych");
    expect(comparison.queryByText("Obrony bramkarza")).not.toBeInTheDocument();
    expect(comparison.queryByRole("group", { name: "Okres meczu" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(2, statisticsUrl, expect.anything());
  });

  it("switches between available periods with the same statistics request and row layout", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === statisticsUrl
        ? Response.json({
            ...stats,
            periods: [
              {
                period: MatchStatisticsPeriod.FirstHalf,
                capturedAt: stats.capturedAt,
                home: { ...stats.home, possessionPercent: 64, saves: 1 },
                away: { ...stats.away, possessionPercent: 36, saves: 2 },
              },
              {
                period: MatchStatisticsPeriod.SecondHalf,
                capturedAt: stats.capturedAt,
                home: { ...stats.home, possessionPercent: 51 },
                away: { ...stats.away, possessionPercent: 49 },
              },
            ],
          })
        : new Response(null, { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(showMatch());
    await selectStatistics();

    const comparison = within(await screen.findByRole("region", { name: "Statystyki meczu" }));
    const period = within(await comparison.findByRole("group", { name: "Okres meczu" }));
    const fullMatch = period.getByRole("radio", { name: "Cały mecz" });
    const firstHalf = period.getByRole("radio", { name: "1. połowa" });
    const secondHalf = period.getByRole("radio", { name: "2. połowa" });
    expect(fullMatch).toBeChecked();
    expect(comparison.getByText("57,5%")).toBeVisible();
    expect(comparison.getByText("Obrony bramkarza").nextElementSibling).toHaveTextContent(
      "brak danych",
    );

    fireEvent.click(firstHalf);
    expect(firstHalf).toBeChecked();
    expect(comparison.getByText("64%")).toBeVisible();
    expect(comparison.getByText("Obrony bramkarza").nextElementSibling).toHaveTextContent(
      "FC Północ: 1",
    );

    fireEvent.click(secondHalf);
    expect(secondHalf).toBeChecked();
    expect(comparison.getByText("51%")).toBeVisible();
    expect(comparison.getByText("Obrony bramkarza").nextElementSibling).toHaveTextContent(
      "brak danych",
    );
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([eventsUrl, statisticsUrl]);
  });

  it("keeps the score visible when statistics are unavailable and restores the breakdown in the timeline", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    fireEvent.click(showMatch());
    await selectStatistics();

    const dialog = within(screen.getByRole("dialog"));
    expect(await dialog.findByText("Brak zapisanych statystyk do tego meczu.")).toBeInTheDocument();
    expect(dialog.getByRole("group", { name: "Wynik meczu" })).toHaveTextContent("1 : 0");
    fireEvent.mouseDown(dialog.getByRole("tab", { name: "Przebieg" }), { button: 0 });
    expect(dialog.getByText("Po 90 min")).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "Spróbuj ponownie" })).not.toBeInTheDocument();
  });

  it("retries a temporary error and aborts the pending read on close", async () => {
    const fetchMock = vi
      .fn<(url: string, options: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(showMatch());
    await selectStatistics();

    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("button", { name: "Spróbuj ponownie" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const signal = fetchMock.mock.calls[2]?.[1].signal;
    expect(signal?.aborted).toBe(false);
    fireEvent.click(dialog.getByRole("button", { name: "Zamknij" }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it("keeps unavailable preview separate from lineups and skips in-play sections before a match", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(showMatch(MatchState.Scheduled));

    const dialog = within(screen.getByRole("dialog"));
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(await dialog.findByText("Składy tego meczu są niedostępne.")).toBeInTheDocument();
    expect(await dialog.findByText("Dane zapowiedzi są jeszcze niedostępne.")).toBeInTheDocument();
    expect(dialog.queryByText("Po 90 minutach")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(previewUrl, expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(lineupsUrl, expect.anything());
  });

  it("loads the preview on open and shows form, history and availability without hiding lineups", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === previewUrl ? Response.json(matchPreview) : Response.json(matchLineups),
    );
    vi.stubGlobal("fetch", fetchMock);
    const trigger = showMatch(MatchState.Scheduled);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(trigger);

    const preview = within(await screen.findByRole("region", { name: "Przed meczem" }));
    expect(await preview.findByText("Forma w rozgrywkach")).toBeInTheDocument();
    expect(preview.getByText("Brak danych o formie drużyny.")).toBeInTheDocument();
    const form = within(
      preview.getByRole("list", { name: "Ostatnie wyniki w rozgrywkach" }),
    ).getAllByRole("listitem");
    expect(form.map((result) => result.getAttribute("title"))).toEqual([
      "Zwycięstwo",
      "Zwycięstwo",
      "Porażka",
      "Zwycięstwo",
      "Remis",
    ]);

    const history = within(preview.getByRole("region", { name: "Bezpośrednie spotkania" }));
    expect(history.getByText("1 : 2")).toBeInTheDocument();
    expect(history.getByText("Puchar Europy")).toBeInTheDocument();
    expect(history.getByText("Puchar Europy").previousElementSibling).toHaveAttribute(
      "datetime",
      "2025-11-24T20:00:00Z",
    );
    const absences = within(
      preview.getByRole("region", { name: "Nieobecności i wątpliwe występy" }),
    );
    expect(absences.getByText("Tomasz Mazur").closest("li")).toHaveTextContent("Nie zagra");
    expect(absences.getByText("Paweł Adamczyk").closest("li")).toHaveTextContent("Występ niepewny");
    expect(await screen.findByRole("region", { name: "Składy meczowe" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("distinguishes an empty availability report from missing preview sections", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === previewUrl
          ? Response.json({
              matchId,
              homeForm: null,
              awayForm: null,
              headToHead: null,
              absences: { ...matchPreview.absences, items: [] },
            })
          : new Response(null, { status: 404 }),
      ),
    );
    fireEvent.click(showMatch(MatchState.Scheduled));
    const preview = within(await screen.findByRole("region", { name: "Przed meczem" }));
    expect(await preview.findByText("Nie zgłoszono nieobecności w tym meczu.")).toBeInTheDocument();
    expect(
      preview.getByText("Brak danych o formie drużyn i bezpośrednich spotkaniach."),
    ).toBeInTheDocument();
    expect(
      preview.queryByRole("heading", { name: "Bezpośrednie spotkania" }),
    ).not.toBeInTheDocument();
  });
});

describe("Match lineups", () => {
  it.each([404, 500])(
    "removes the previous club's lineup after a correction even on %i",
    async (status) => {
      let calls = 0;
      vi.stubGlobal("fetch", async (url: string) => {
        if (url === lineupsUrl && ++calls === 1) return Response.json(matchLineups);
        return new Response(null, { status });
      });
      const match = createMatch();
      const dialog = (current: FootballMatch) => (
        <MatchDetailsDialog match={current} onClose={() => {}} restoreFocus={() => {}} />
      );
      const { rerender } = render(dialog(match));
      await selectLineups();
      await screen.findAllByText("Igor Bartoś");
      rerender(
        dialog({
          ...match,
          homeTeam: {
            ...match.homeTeam,
            id: "40000000-0000-4000-8000-000000000001",
            name: "Nowy klub",
          },
        }),
      );
      await screen.findByText("Nowy klub — Goście");
      await selectLineups();
      await waitFor(() => expect(calls).toBe(2));
      expect(screen.queryAllByText("Igor Bartoś")).toHaveLength(0);
    },
  );

  function startingEleven(teamName: string, sizes: readonly number[]) {
    return sizes.flatMap((size, row) =>
      Array.from({ length: size }, (_, column) => ({
        name: `${teamName} ${row + 1}-${column + 1}`,
        number: null,
        position: "UNKNOWN",
        gridRow: row + 1,
        gridColumn: column + 1,
      })),
    );
  }

  it("loads on tab activation and shows both team summaries, starters and benches", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url === lineupsUrl ? Response.json(matchLineups) : new Response(null, { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const trigger = showMatch();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    await screen.findByRole("tab", { name: "Przebieg" });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(eventsUrl, expect.anything());
    await selectLineups();

    const panel = within(await screen.findByRole("region", { name: "Składy meczowe" }));
    const home = within(await panel.findByRole("region", { name: "FC Północ" }));
    const away = within(panel.getByRole("region", { name: "Goście" }));
    expect(home.getByRole("heading", { name: "FC Północ" })).toBeInTheDocument();
    expect(home.getByText("4-3-3")).toBeInTheDocument();
    const homeCoach = home.getByText("Roman Ostoja").closest("dd");
    const portrait = homeCoach?.querySelector("img");
    expect(portrait).toHaveAttribute("src", coachPhoto);
    fireEvent.error(portrait!);
    expect(homeCoach?.querySelector(".lineup-player-photo > svg")).toBeInTheDocument();
    expect(away.getByRole("heading", { name: "Goście" })).toBeInTheDocument();
    expect(away.getByText("3-5-2")).toBeInTheDocument();
    const awayCoach = away.getByText("Tomasz Polak").closest("dd");
    expect(awayCoach?.querySelector(".lineup-player-photo > svg")).toBeInTheDocument();

    const homeStarters = within(panel.getByRole("region", { name: "Pierwszy skład · FC Północ" }));
    const awayStarters = within(panel.getByRole("region", { name: "Pierwszy skład · Goście" }));
    expect(homeStarters.getByRole("listitem")).toHaveTextContent("Igor Bartoś");
    expect(homeStarters.getByText("Napastnik")).toBeInTheDocument();
    expect(awayStarters.getByRole("listitem")).toHaveTextContent("Piotr Zięba");
    expect(awayStarters.getByText("Bramkarz")).toBeInTheDocument();

    const benchSummaries = panel.getAllByText("Rezerwowi (1)");
    expect(benchSummaries).toHaveLength(2);
    for (const summary of benchSummaries) {
      expect(summary.closest("details")).not.toHaveAttribute("open");
      fireEvent.click(summary);
    }
    expect(panel.getByText("Michał Czajka").closest("details")).toHaveAttribute("open");
    expect(panel.getByText("Andrzej Żak").closest("details")).toHaveAttribute("open");
    expect(fetchMock).toHaveBeenNthCalledWith(2, lineupsUrl, expect.anything());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("orders both elevens by grid position on one pitch and shows player highlights", async () => {
    const homeStarters = startingEleven("Gospodarz", [1, 4, 3, 3]).map((player, index) =>
      index === 10
        ? {
            ...player,
            photoUrl: igorPhoto,
            rating: 8.5,
            goals: 2,
            assists: 1,
            substitutedOn: null,
            substitutedOff: { minute: 90, addedTime: 2 },
          }
        : player,
    );
    const awayStarters = startingEleven("Gość", [1, 3, 5, 2]).map((player, index) => ({
      ...player,
      number: index + 1,
    }));
    const substitutes = matchLineups.home.substitutes.map((player) => ({
      ...player,
      photoUrl: michalPhoto,
      rating: null,
      goals: 0,
      assists: null,
      substitutedOn: { minute: 90, addedTime: 2 },
      substitutedOff: null,
    }));
    const data = {
      ...matchLineups,
      home: { ...matchLineups.home, starters: homeStarters.slice().reverse(), substitutes },
      away: { ...matchLineups.away, starters: awayStarters.slice().reverse() },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === lineupsUrl ? Response.json(data) : new Response(null, { status: 404 }),
      ),
    );
    fireEvent.click(showMatch(MatchState.Scheduled));

    const pitch = within(await screen.findByRole("region", { name: "Ustawienie na boisku" }));
    const homePlayers = within(
      pitch.getByRole("list", { name: "FC Północ na boisku" }),
    ).getAllByRole("listitem");
    const awayPlayers = within(pitch.getByRole("list", { name: "Goście na boisku" })).getAllByRole(
      "listitem",
    );
    expect(homePlayers).toHaveLength(11);
    expect(awayPlayers).toHaveLength(11);
    homePlayers.forEach((row, index) => {
      expect(row).toHaveTextContent(homeStarters[index].name);
    });
    awayPlayers.forEach((row, index) => {
      expect(row).toHaveTextContent(awayStarters[index].name);
    });
    const highlightedPlayer = within(homePlayers[10]);
    expect(homePlayers[10].querySelector("img")).toHaveAttribute("src", igorPhoto);
    expect(awayPlayers[0].querySelector(".lineup-player-photo > svg")).toBeInTheDocument();
    expect(awayPlayers[0]).toHaveTextContent("Numer 1");
    expect(highlightedPlayer.getByTitle("Ocena: 8,5")).toBeInTheDocument();
    expect(highlightedPlayer.getByTitle("Bramki: 2")).toBeInTheDocument();
    expect(highlightedPlayer.getByTitle("Asysty: 1")).toBeInTheDocument();
    expect(highlightedPlayer.getByTitle("Schodzi: 90+2′")).toBeInTheDocument();
    const legend = within(screen.getByRole("list", { name: "Oznaczenia na boisku" }));
    expect(legend.getAllByRole("listitem").map((item) => item.textContent?.trim())).toEqual([
      "Ocena",
      "Bramki",
      "Asysty",
      "Schodzi",
    ]);

    fireEvent.click(screen.getAllByText("Rezerwowi (1)")[0]);
    const substitute = screen.getByText("Michał Czajka").closest("li")!;
    expect(substitute.querySelector("img")).toHaveAttribute("src", michalPhoto);
    expect(substitute).toHaveTextContent("Wchodzi 90+2′");
    expect(within(substitute).queryByText("Bramki")).not.toBeInTheDocument();
  });

  it("shows both starting lists when one team has a duplicate grid slot", async () => {
    const homeStarters = startingEleven("Gospodarz", [1, 4, 3, 3]);
    const awayStarters = startingEleven("Gość", [1, 3, 5, 2]).map((player, index) =>
      index === 1 ? { ...player, name: "Duplikat pola", gridRow: 1, gridColumn: 1 } : player,
    );
    const data = {
      ...matchLineups,
      home: { ...matchLineups.home, starters: homeStarters },
      away: { ...matchLineups.away, starters: awayStarters },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === lineupsUrl ? Response.json(data) : new Response(null, { status: 404 }),
      ),
    );
    fireEvent.click(showMatch(MatchState.Scheduled));

    expect(
      await screen.findByText("Brak danych do wyświetlenia ustawienia na boisku."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Ustawienie na boisku" })).not.toBeInTheDocument();
    const home = within(screen.getByRole("region", { name: "Pierwszy skład · FC Północ" }));
    const away = within(screen.getByRole("region", { name: "Pierwszy skład · Goście" }));
    expect(home.getAllByRole("listitem")).toHaveLength(11);
    expect(away.getAllByRole("listitem")).toHaveLength(11);
    expect(home.getByText("Gospodarz 1-1")).toBeInTheDocument();
    expect(away.getByText("Duplikat pola")).toBeInTheDocument();
  });
});

describe("Match player statistics", () => {
  it("loads separately from team comparison and shows searchable team rosters with expandable metrics", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === statisticsUrl) return Response.json(stats);
      if (url === playerStatisticsUrl) return Response.json(matchPlayerStats);
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(showMatch());
    await selectStatistics();
    expect(await screen.findByText("57,5%")).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([eventsUrl, statisticsUrl]);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Zawodnicy" }), { key: "Enter" });
    const panel = within(await screen.findByRole("region", { name: "Statystyki zawodników" }));
    const search = await panel.findByRole("searchbox", { name: "Szukaj zawodnika" });
    const list = within(panel.getByRole("list"));
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    const playerWithInvalidPhoto = list.getByText("Michał Czajka").closest("li");
    expect(
      playerWithInvalidPhoto?.querySelector(".match-detail-player-photo > svg"),
    ).toBeInTheDocument();
    expect(panel.queryByText("Witold Wrona")).not.toBeInTheDocument();
    expect(panel.getByText("Oceny w skali od 0 do 10.")).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "bartos" } });
    const player = list.getByRole("listitem");
    expect(player).toHaveTextContent("Igor Bartoś");
    const portrait = player.querySelector("img")!;
    expect(portrait).toHaveAttribute("src", igorPhoto);
    fireEvent.error(portrait);
    expect(player.querySelector(".match-detail-player-photo > svg")).toBeInTheDocument();
    expect(player.querySelector("summary")).toHaveTextContent("90 min");
    expect(player.querySelector("summary")).toHaveTextContent("Ocena 8,5");
    expect(player.querySelector("details")).not.toHaveAttribute("open");
    fireEvent.click(list.getByText("Igor Bartoś"));
    expect(player.querySelector("details")).toHaveAttribute("open");
    expect(within(player).getByText("Bramki").nextElementSibling).toHaveTextContent("2");
    expect(within(player).getByText("Asysty").nextElementSibling).toHaveTextContent("0");
    expect(within(player).getByText("Obrony bramkarza").nextElementSibling).toHaveTextContent(
      "brak danych",
    );

    fireEvent.change(search, { target: { value: "Nieistniejący" } });
    expect(
      panel.getByText("Nie znaleziono zawodnika ze statystykami w tej drużynie."),
    ).toBeInTheDocument();
    fireEvent.click(panel.getByRole("button", { name: "Goście (goście)" }));
    expect(panel.getByRole("searchbox")).toHaveValue("");
    expect(panel.getByText("Piotr Zięba")).toBeInTheDocument();
    expect(panel.getByText("Łukasz Pawlak").closest("summary")).toHaveTextContent("0 min");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      eventsUrl,
      statisticsUrl,
      playerStatisticsUrl,
    ]);
  });

  it("retries a failed request and keeps the team statistics and match score available", async () => {
    const fetchMock = vi
      .fn<(url: string, options: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(stats))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(stats));
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(showMatch());
    await selectStatistics();
    expect(await screen.findByText("57,5%")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Zawodnicy" }), { button: 0 });
    const playerPanel = within(screen.getByRole("region", { name: "Statystyki zawodników" }));
    fireEvent.click(await playerPanel.findByRole("button", { name: "Spróbuj ponownie" }));
    expect(
      await playerPanel.findByText("Brak zapisanych statystyk zawodników do tego meczu."),
    ).toBeInTheDocument();
    expect(playerPanel.queryByRole("button", { name: "Spróbuj ponownie" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Wynik meczu" })).toHaveTextContent("1 : 0");

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Drużyny" }), { button: 0 });
    expect(await screen.findByText("57,5%")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(3, playerStatisticsUrl, expect.anything());
    expect(fetchMock).toHaveBeenNthCalledWith(4, playerStatisticsUrl, expect.anything());
  });
});

describe("Match details timeline", () => {
  it("reuses the timeline only while the same dialog is open", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      Response.json(url === eventsUrl ? matchEvents : stats),
    );
    vi.stubGlobal("fetch", fetchMock);
    const trigger = showMatch();
    fireEvent.click(trigger);
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
    await selectStatistics();
    await screen.findByText("57,5%");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Przebieg" }), { button: 0 });
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([eventsUrl, statisticsUrl]);
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(trigger);
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([eventsUrl, statisticsUrl, eventsUrl]);
  });

  it("keeps the previous timeline visible during a refresh after a minute away", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const request = vi
        .fn()
        .mockResolvedValueOnce(Response.json(matchEvents))
        .mockResolvedValueOnce(Response.json(stats))
        .mockImplementationOnce(() => new Promise<Response>(() => {}));
      vi.stubGlobal("fetch", request);
      fireEvent.click(showMatch());
      expect(await screen.findAllByRole("listitem")).toHaveLength(4);
      await selectStatistics();
      await screen.findByText("57,5%");
      clock.mockReturnValue(now + 61_000);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Przebieg" }), { button: 0 });
      expect(request.mock.calls.map(([url]) => url)).toEqual([eventsUrl, statisticsUrl, eventsUrl]);
      expect(screen.getAllByRole("listitem")).toHaveLength(4);
    } finally {
      clock.mockRestore();
    }
  });

  it("closes a retained page's dialog on history navigation and focuses the new main", async () => {
    const original = window.location.href;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(matchEvents)),
    );
    window.history.replaceState(null, "", "#mecze");
    try {
      const { container } = render(
        <div id="main-content">
          <main tabIndex={-1} />
        </div>,
      );
      fireEvent.click(showMatch());
      await screen.findByRole("dialog");
      window.history.replaceState(null, "", "#start");
      fireEvent(window, new HashChangeEvent("hashchange"));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(container.querySelector("main")).toHaveFocus());
    } finally {
      window.history.replaceState(null, "", original);
    }
  });

  it("loads on opening and preserves event order, added minutes and player roles", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(matchEvents));
    vi.stubGlobal("fetch", fetchMock);
    const trigger = showMatch();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(trigger);

    const rows = await screen.findAllByRole("listitem");
    await screen.findByRole("tab", { name: "Przebieg" });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(eventsUrl, expect.anything());
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("45+2′");
    expect(rows[0]).toHaveTextContent("Asysta · Michał Czajka");
    expect(rows[0]).toHaveTextContent("FC Północ");
    expect(rows[0].querySelector(".match-event-player img")).toHaveAttribute("src", igorPhoto);
    expect(rows[0].querySelector(".match-event-assist img")).toHaveAttribute("src", michalPhoto);
    expect(rows[1]).toHaveTextContent("45+2′");
    expect(rows[1]).toHaveTextContent("Żółta kartka");
    expect(rows[1]).toHaveTextContent("Brak danych o zawodniku");
    expect(rows[1].querySelector(".match-detail-player-photo")).not.toBeInTheDocument();
    expect(rows[2]).toHaveTextContent("SchodziAndrzej Żak");
    expect(rows[2]).toHaveTextContent("WchodziPiotr Zięba");
    const substitutionPlayers = rows[2].querySelectorAll(".match-event-player");
    expect(
      substitutionPlayers[0].querySelector(".match-detail-player-photo > svg"),
    ).toBeInTheDocument();
    expect(substitutionPlayers[1].querySelector("img")).toHaveAttribute("src", piotrPhoto);
    expect(rows[2]).toHaveTextContent("Goście");
    expect(rows[3]).toHaveTextContent("Inne zdarzenie");
  });

  it("distinguishes an empty snapshot and a missing snapshot without hiding the score", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ ...matchEvents, events: [] }))
        .mockResolvedValueOnce(new Response(null, { status: 404 })),
    );
    const trigger = showMatch();
    fireEvent.click(trigger);

    const dialog = within(screen.getByRole("dialog"));
    expect(await dialog.findByText("Brak zdarzeń w zapisanych danych.")).toBeInTheDocument();
    expect(dialog.getByText("Po 90 min")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "Zamknij" }));
    fireEvent.click(trigger);

    expect(await screen.findByText("Dane o przebiegu meczu są niedostępne.")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Po 90 min")).toBeInTheDocument();
  });

  it("retries timeline failures and cancels pending reads when switching tabs with the keyboard", async () => {
    const fetchMock = vi
      .fn<(url: string, options: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(Response.json(stats));
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(showMatch());

    const retry = await screen.findByRole("button", { name: "Spróbuj ponownie" });
    fireEvent.click(retry);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const signal = fetchMock.mock.calls[1]?.[1].signal;
    expect(signal?.aborted).toBe(false);

    const eventsTab = screen.getByRole("tab", { name: "Przebieg" });
    const statisticsTab = screen.getByRole("tab", { name: "Statystyki" });
    eventsTab.focus();
    fireEvent.keyDown(eventsTab, { key: "ArrowRight" });
    await waitFor(() => expect(statisticsTab).toHaveFocus());
    expect(statisticsTab).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(statisticsTab, { key: "Enter" });
    await waitFor(() => expect(signal?.aborted).toBe(true));
    expect(await screen.findByText("57,5%")).toBeInTheDocument();
  });
});
