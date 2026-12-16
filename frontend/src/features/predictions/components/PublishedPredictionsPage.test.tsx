import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FormResult, type FootballMatch } from "@/features/matches/api/season-matches";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import type { PublishedRounds } from "../api/published-rounds";
import { PublishedPredictionsPage } from "./PublishedPredictionsPage";

// Radix scrolls the selected option into view when the listbox opens.
Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
  configurable: true,
  value: vi.fn(),
});

const season = {
  id: "10000000-0000-0000-0000-000000000001",
  code: "sample-2024",
  name: "Liga Mistrzów 2024/25",
  startYear: 2024,
};
const competition = {
  id: "20000000-0000-0000-0000-000000000001",
  code: "sample",
  name: "Liga Mistrzów",
  logoUrl: null,
};
const olderId = "40000000-0000-0000-0000-000000000001";
const newerId = "40000000-0000-0000-0000-000000000002";
const apiPath = "/api/v1/seasons/sample-2024/betting-rounds";
const sessionPath = "/api/v1/player/session";
const predictionsPath = `/api/v1/player/betting-rounds/${newerId}/predictions`;
const olderPredictionsPath = `/api/v1/player/betting-rounds/${olderId}/predictions`;
const player = {
  id: "60000000-0000-0000-0000-000000000001",
  displayName: "Kibic",
  email: "kibic@example.test",
};
const serverNow = "2025-04-29T18:00:00Z";
const originalRevision = "80000000-0000-0000-0000-000000000001";
const newRevision = "80000000-0000-0000-0000-000000000002";

function withdrawalPath(matchId: string, revision = originalRevision) {
  return `${predictionsPath}/${matchId}?expectedRevision=${revision}`;
}

function fixture(index: number, kickoffAt: string, name: string): FootballMatch {
  const empty = { home: null, away: null };
  const score = { home: 2, away: 1 };
  return {
    id: `30000000-0000-0000-0000-00000000000${index}`,
    tournamentRound: "Semi-finals",
    kickoffAt,
    status: {
      state: MatchState.Finished,
      finishType: FinishType.RegulationTime,
      elapsedMinutes: 90,
      extraMinutes: null,
    },
    homeTeam: {
      id: `50000000-0000-0000-0000-00000000000${index}`,
      name,
      logoUrl: null,
    },
    awayTeam: {
      id: "50000000-0000-0000-0000-000000000004",
      name: "Inter",
      logoUrl: null,
    },
    scores: {
      total: score,
      halfTime: empty,
      regulationTime: score,
      extraTime: empty,
      penalties: empty,
    },
    homeWinner: true,
    awayWinner: false,
  };
}

function publishedRounds(): PublishedRounds {
  return {
    season,
    competition,
    rounds: [
      {
        id: olderId,
        number: 3,
        name: "Runda 3",
        publishedAt: "2025-04-01T10:00:00Z",
        awaitingFinal: false,
        matches: [fixture(1, "2025-04-08T19:00:00Z", "Arsenal")],
      },
      {
        id: newerId,
        number: 4,
        name: "Runda 4",
        publishedAt: "2025-04-27T10:00:00Z",
        awaitingFinal: true,
        matches: [
          fixture(2, "2025-04-29T19:00:00Z", "Bayern"),
          fixture(3, "2025-04-29T22:15:00Z", "Barcelona"),
        ],
      },
    ],
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("opens the latest round by number and keeps fixtures grouped by their Polish dates", async () => {
  const fetchMock = vi.fn(async (path: string) =>
    path === sessionPath
      ? Response.json({ authenticated: false, player: null, csrfToken: "guest-csrf" })
      : Response.json(publishedRounds()),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const selector = await screen.findByRole("combobox", { name: "Wybierz rundę" });
  expect(selector).toHaveValue(newerId);
  expect(within(selector).getByRole("option", { name: "Runda 4" })).toHaveValue(newerId);
  expect(fetchMock).toHaveBeenCalledWith(apiPath, expect.any(Object));
  const firstDay = screen.getByRole("region", { name: /29 kwietnia 2025/ });
  const secondDay = screen.getByRole("region", { name: /30 kwietnia 2025/ });
  expect(within(firstDay).getByRole("article", { name: "Bayern — Inter" })).toBeInTheDocument();
  expect(within(secondDay).getByRole("article", { name: "Barcelona — Inter" })).toBeInTheDocument();
  expect(screen.getByText(/Mecz finałowy pojawi się/)).toBeInTheDocument();
  expect(await screen.findByRole("link", { name: "Zaloguj się" })).toHaveAttribute(
    "href",
    `#konto?round=${newerId}`,
  );

  fireEvent.change(selector, { target: { value: olderId } });
  expect(screen.getByRole("heading", { name: "Runda 3" })).toBeInTheDocument();
  expect(screen.getByRole("article", { name: "Arsenal — Inter" })).toBeInTheDocument();
  expect(screen.queryByText(/Mecz finałowy pojawi się/)).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("opens a shared older round and provides a manual share link when clipboard access fails", async () => {
  const href = `/?season=${season.code}#typy?round=${olderId}`;
  window.history.replaceState(null, "", href);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath)
        return Response.json({ authenticated: false, player: null, csrfToken: "guest-csrf" });
      return Response.json(publishedRounds());
    }),
  );

  render(<PublishedPredictionsPage seasonCode={season.code} />);

  expect(await screen.findByRole("combobox", { name: "Wybierz rundę" })).toHaveValue(olderId);
  expect(await screen.findByRole("link", { name: "Zaloguj się" })).toHaveAttribute(
    "href",
    `#konto?round=${olderId}`,
  );
  fireEvent.click(screen.getByRole("button", { name: "Kopiuj link do rundy" }));
  expect(await screen.findByRole("textbox", { name: "Skopiuj link ręcznie" })).toHaveValue(
    new URL(href, window.location.origin).href,
  );
});

it("links a signed-in player to model comparison for the selected round with forecasts", async () => {
  const rounds = publishedRounds();
  rounds.rounds[1].modelForecasts = [
    {
      matchId: rounds.rounds[1].matches[0].id,
      capturedAt: "2025-04-29T10:00:00Z",
      home: 60,
      draw: 25,
      away: 15,
    },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === apiPath) return Response.json(rounds);
      return Response.json({ predictions: [], serverNow });
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const link = await screen.findByRole("link", { name: "Porównaj z modelem" });
  expect(link).toHaveAttribute(
    "href",
    `#typy-graczy?round=${newerId}&view=model-comparison&scope=mine`,
  );

  fireEvent.change(screen.getByRole("combobox", { name: "Wybierz rundę" }), {
    target: { value: olderId },
  });
  expect(screen.queryByRole("link", { name: "Porównaj z modelem" })).not.toBeInTheDocument();
});

function editableRounds() {
  const published = publishedRounds();
  const matches = published.rounds[1].matches;
  const scheduled = (match: FootballMatch): FootballMatch => ({
    ...match,
    status: {
      state: MatchState.Scheduled,
      finishType: null,
      elapsedMinutes: null,
      extraMinutes: null,
    },
  });
  published.rounds[1].matches = matches.map(scheduled);
  published.rounds[1].matches.push(scheduled(fixture(4, "2025-04-30T19:00:00Z", "Milan")));
  return published;
}

it.each([
  { closed: 0, saved: 0, missing: 3, missed: 0 },
  { closed: 2, saved: 1, missing: 1, missed: 1 },
  { closed: 3, saved: 1, missing: 0, missed: 2 },
])(
  "separates missed deadlines from remaining picks with $closed closed matches",
  async ({ closed, saved, missing, missed }) => {
    const rounds = editableRounds();
    const round = rounds.rounds[1];
    for (const match of round.matches.slice(0, closed)) match.kickoffAt = serverNow;
    const predictions = round.matches.slice(0, saved).map(({ id }) => ({
      matchId: id,
      homeGoals: 2,
      awayGoals: 1,
      points: null,
      revision: originalRevision,
    }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path === sessionPath)
          return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
        if (path === apiPath) return Response.json({ ...rounds, rounds: [round] });
        return Response.json({ predictions, serverNow });
      }),
    );
    render(<PublishedPredictionsPage seasonCode={season.code} />);
    expect(await screen.findByText("Zapisane typy")).toHaveTextContent(
      `Zapisane typy ${saved} z 3`,
    );
    const missedLabel = screen.queryByText("Zamknięte bez typu");
    if (missed) expect(missedLabel).toHaveTextContent(`Zamknięte bez typu ${missed}`);
    else expect(missedLabel).toBeNull();
    if (closed === 3) expect(screen.queryByRole("button", { name: /Do uzupełnienia/ })).toBeNull();
    else
      expect(
        screen.getByRole("button", { name: `Do uzupełnienia (${missing})` }),
      ).toBeInTheDocument();
  },
);

it("shows round preview summaries on editable cards without loading a preview for every match", async () => {
  const rounds = editableRounds();
  const [bayern, barcelona, milan] = rounds.rounds[1].matches;
  milan.kickoffAt = serverNow;
  const recentMatches = ["Bochum", "Augsburg", "Dortmund", "Heidenheim", "Hamburg"].map(
    (opponentName, index) => ({
      fixtureId: index + 10,
      opponentName,
      opponentLogoUrl: null,
      competition: index === 4 ? "DFB Pokal" : "Bundesliga",
      kickoffAt: `2025-04-${20 + index}T19:00:00Z`,
      goalsFor: 2,
      goalsAgainst: index === 4 ? 2 : 1,
      result: FormResult.Win,
      penaltyGoalsFor: index === 4 ? 5 : null,
      penaltyGoalsAgainst: index === 4 ? 4 : null,
    }),
  );
  const summary = {
    home: { recentMatches, missing: 2, questionable: 1 },
    away: { recentMatches: recentMatches.slice(2), missing: 0, questionable: null },
  };
  const response = {
    ...rounds,
    rounds: [
      rounds.rounds[0],
      {
        ...rounds.rounds[1],
        previewSummaries: [
          { matchId: bayern.id, ...summary },
          {
            matchId: barcelona.id,
            home: { form: "WDLWW", missing: 0, questionable: 0 },
            away: { form: null, missing: null, questionable: null },
          },
          { matchId: milan.id, ...summary },
        ],
      },
    ],
  };
  const fetchMock = vi.fn(async (path: string) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === apiPath) return Response.json(response);
    return Response.json({
      predictions: [
        {
          matchId: bayern.id,
          homeGoals: 2,
          awayGoals: 1,
          points: null,
          revision: originalRevision,
        },
      ],
      serverNow,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const home = await screen.findByRole("button", { name: "Ostatnie mecze: Bayern" });
  const context = within(screen.getByRole("article", { name: "Bayern — Inter" }));
  const away = context.getByRole("button", { name: "Ostatnie mecze: Inter" });
  expect(home.querySelectorAll("[data-result]")).toHaveLength(5);
  expect(away.querySelectorAll("[data-result]")).toHaveLength(3);
  expect(within(home).getByTitle("Bochum · 2 : 1 · Bundesliga")).toBeInTheDocument();
  expect(within(home).getByTitle("Hamburg · 2 : 2 (karne 5 : 4) · DFB Pokal")).toBeInTheDocument();
  expect(context.getByText("2 nieobecnych")).toBeInTheDocument();
  expect(context.getByText("1 niepewny występ")).toBeInTheDocument();
  expect(context.queryByText(/^0 /)).not.toBeInTheDocument();
  const legend = "Ostatnie mecze · Z – zwycięstwo · R – remis · P – porażka";
  expect(screen.getAllByText(legend)).toHaveLength(1);

  fireEvent.click(home);
  const recent = within(await screen.findByRole("dialog", { name: "Ostatnie mecze: Bayern" }));
  const games = recent.getAllByRole("listitem");
  expect(games).toHaveLength(5);
  expect(games[0]).toHaveTextContent("Bochum");
  expect(games[4]).toHaveTextContent("Hamburg");
  expect(games[4]).toHaveTextContent("24 kwi 2025 · DFB Pokal");
  expect(games[4]).toHaveTextContent("2 : 2 (karne 5 : 4)");
  fireEvent.click(recent.getByRole("button", { name: "Zamknij ostatnie mecze" }));
  expect(home).toHaveAttribute("aria-expanded", "false");

  for (const team of ["Bayern", "Milan"]) {
    const card = within(screen.getByRole("article", { name: `${team} — Inter` }));
    expect(
      card.getByRole("button", { name: `Szczegóły meczu: ${team} — Inter` }),
    ).toHaveTextContent("Szczegóły meczu");
  }
  for (const team of ["Barcelona", "Milan"]) {
    const card = within(screen.getByRole("article", { name: `${team} — Inter` }));
    expect(card.queryByRole("button", { name: /Ostatnie mecze/i })).not.toBeInTheDocument();
  }
  expect(fetchMock.mock.calls.map(([path]) => path)).not.toContain(
    `/api/v1/matches/${bayern.id}/preview`,
  );

  fireEvent.click(screen.getByRole("button", { name: "Do uzupełnienia (1)" }));
  expect(screen.queryByText(legend)).not.toBeInTheDocument();
});

it("starts on all days when switching between previously loaded rounds that share a date", async () => {
  const rounds = editableRounds();
  rounds.rounds[0].matches = [
    fixture(1, "2025-04-29T19:00:00Z", "Arsenal"),
    fixture(5, "2025-04-30T19:00:00Z", "Monaco"),
  ];
  const fetchMock = vi.fn(async (path: string) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === apiPath) return Response.json(rounds);
    return Response.json({ predictions: [], serverNow });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const selector = await screen.findByRole("combobox", { name: "Wybierz rundę" });
  await screen.findByRole("form", { name: "Typy w kolejce" });
  fireEvent.change(selector, { target: { value: olderId } });
  await screen.findByRole("form", { name: "Typy w kolejce" });
  fireEvent.change(selector, { target: { value: newerId } });

  const days = await screen.findByRole("combobox", { name: "Dzień meczowy" });
  fireEvent.keyDown(days, { key: "ArrowDown" });
  const day = await screen.findByRole("option", { name: /29 kwietnia 2025/ });
  fireEvent.click(day);
  expect(days).toHaveTextContent(/29 kwietnia 2025/);
  expect(screen.queryByRole("article", { name: "Barcelona — Inter" })).not.toBeInTheDocument();

  fireEvent.change(selector, { target: { value: olderId } });
  expect(await screen.findByRole("article", { name: "Monaco — Inter" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Dzień meczowy" })).toHaveTextContent(
    "Wszystkie dni",
  );
});

it("moves to the next missing score across match days and focuses its first empty field", async () => {
  const rounds = editableRounds();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath)
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      if (path === apiPath) return Response.json(rounds);
      return Response.json({ predictions: [], serverNow });
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const form = await screen.findByRole("form", { name: "Typy w kolejce" });
  const days = within(form).getByRole("combobox", { name: "Dzień meczowy" });
  fireEvent.keyDown(days, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: /29 kwietnia 2025/ }));

  const next = await screen.findByRole("button", { name: "Następny typ" });
  const bayern = screen.getByRole("textbox", { name: /^Gole: Bayern/ });
  fireEvent.change(bayern, { target: { value: "2" } });
  fireEvent.click(next);
  const inter = screen.getByRole("textbox", { name: /^Gole: Inter, mecz Bayern/ });
  expect(inter).toHaveFocus();
  fireEvent.change(inter, { target: { value: "1" } });
  fireEvent.click(next);
  expect(screen.getByRole("textbox", { name: /^Gole: Barcelona/ })).toHaveFocus();
  expect(days).toHaveTextContent(/30 kwietnia 2025/);
});

it("shows the round's revealed outcome counts without fetching data for each card", async () => {
  const rounds = editableRounds();
  const [bayern, barcelona, milan] = rounds.rounds[1].matches;
  bayern.kickoffAt = "2025-04-29T17:00:00Z";
  bayern.status.state = MatchState.Live;
  milan.kickoffAt = "2025-04-29T16:00:00Z";
  milan.status.state = MatchState.Postponed;
  const fetchMock = vi.fn(async (path: string) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === predictionsPath) {
      return Response.json({
        predictions: [],
        outcomeCounts: [bayern, barcelona, milan].map(({ id }) => ({
          matchId: id,
          home: 2,
          draw: 1,
          away: 1,
        })),
        serverNow,
      });
    }
    return Response.json(rounds);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const chart = await screen.findByRole("region", { name: "Jak typowali gracze" });
  expect(within(chart).getByText("4 typy łącznie")).toBeInTheDocument();
  expect(within(chart).getByText("50%")).toBeInTheDocument();
  expect(within(chart).getAllByText("25%")).toHaveLength(2);
  for (const match of ["Barcelona — Inter", "Milan — Inter"]) {
    const card = within(screen.getByRole("article", { name: match }));
    expect(card.queryByRole("region", { name: "Jak typowali gracze" })).not.toBeInTheDocument();
  }
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    apiPath,
    sessionPath,
    predictionsPath,
  ]);
});

it("shows next-goal scenarios for a live pick with a matching score snapshot", async () => {
  const rounds = editableRounds();
  const [live, finished, updated] = rounds.rounds[1].matches;
  for (const match of [live, finished, updated]) {
    match.kickoffAt = "2025-04-29T17:00:00Z";
  }
  live.status.state = MatchState.Live;
  finished.status.state = MatchState.Finished;
  updated.status.state = MatchState.Break;
  updated.scores.total = { home: 3, away: 1 };
  const fetchMock = vi.fn(async (path: string) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === predictionsPath) {
      return Response.json({
        serverNow,
        predictions: [live, finished, updated].map(({ id }) => ({
          matchId: id,
          homeGoals: 2,
          awayGoals: 1,
          points: null,
          revision: originalRevision,
          provisionalPoints: 10,
          nextGoal: { homeGoals: 2, awayGoals: 1, homePoints: 9, awayPoints: 4 },
        })),
      });
    }
    return Response.json(rounds);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const preview = await screen.findByText("Co da następny gol?");
  const card = within(screen.getByRole("article", { name: "Bayern — Inter" }));
  expect(card.getByText("10 pkt na żywo")).toBeVisible();
  expect(preview).toBe(card.getByText("Co da następny gol?"));
  fireEvent.click(preview);

  const [home, away] = card.getAllByRole("listitem");
  expect(home).toHaveTextContent("Strzela Bayern");
  expect(within(home).getByText("3 : 1")).toBeVisible();
  expect(within(home).getByText("9 pkt")).toBeVisible();
  expect(within(home).getByText("-1 pkt")).toBeVisible();
  expect(away).toHaveTextContent("Strzela Inter");
  expect(within(away).getByText("2 : 2")).toBeVisible();
  expect(within(away).getByText("4 pkt")).toBeVisible();
  expect(within(away).getByText("-6 pkt")).toBeVisible();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    apiPath,
    sessionPath,
    predictionsPath,
  ]);
});

it("refreshes after kickoff once a pending save finishes and preserves a newer draft", async () => {
  vi.useFakeTimers();
  const rounds = editableRounds();
  const [bayern, barcelona] = rounds.rounds[1].matches;
  const beforeKickoff = "2025-04-29T18:59:59Z";
  const afterKickoff = "2025-04-29T19:00:00Z";
  let predictionReads = 0;
  let finishSave!: (response: Response) => void;
  const pendingSave = new Promise<Response>((resolve) => {
    finishSave = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options?: RequestInit) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === predictionsPath) {
        if (options?.method === "POST") return pendingSave;
        const first = ++predictionReads === 1;
        return Response.json({
          predictions: [
            {
              matchId: barcelona.id,
              homeGoals: first ? 1 : 2,
              awayGoals: 0,
              points: null,
              revision: originalRevision,
            },
          ],
          outcomeCounts: first ? [] : [{ matchId: bayern.id, home: 1, draw: 0, away: 0 }],
          serverNow: first ? beforeKickoff : afterKickoff,
        });
      }
      return Response.json(rounds);
    }),
  );
  await act(async () => render(<PublishedPredictionsPage seasonCode={season.code} />));

  const barcelonaGoals = screen.getByRole("textbox", { name: /Gole: Barcelona/ });
  fireEvent.change(barcelonaGoals, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  fireEvent.change(barcelonaGoals, { target: { value: "3" } });
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(predictionReads).toBe(1);
  expect(screen.queryByRole("region", { name: "Jak typowali gracze" })).not.toBeInTheDocument();

  await act(async () => {
    finishSave(
      Response.json({
        saved: [{ matchId: barcelona.id, homeGoals: 2, awayGoals: 0, revision: newRevision }],
        rejected: [],
        serverNow: afterKickoff,
      }),
    );
  });
  const chart = screen.getByRole("region", { name: "Jak typowali gracze" });
  expect(within(chart).getByText("100%")).toBeInTheDocument();
  expect(barcelonaGoals).toHaveValue("3");
  expect(predictionReads).toBe(2);
});

it("cancels the pending kickoff refresh when the player switches rounds", async () => {
  vi.useFakeTimers();
  const rounds = editableRounds();
  const [bayern] = rounds.rounds[1].matches;
  const [arsenal] = rounds.rounds[0].matches;
  const beforeKickoff = "2025-04-29T18:59:59Z";
  const afterKickoff = "2025-04-29T19:00:00Z";
  let predictionReads = 0;
  let refreshSignal: AbortSignal | null | undefined;
  let finishRefresh!: (response: Response) => void;
  const pendingRefresh = new Promise<Response>((resolve) => {
    finishRefresh = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options?: RequestInit) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === predictionsPath) {
        if (++predictionReads === 1) {
          return Response.json({ predictions: [], serverNow: beforeKickoff });
        }
        refreshSignal = options?.signal;
        return pendingRefresh;
      }
      if (path === olderPredictionsPath) {
        return Response.json({
          predictions: [],
          outcomeCounts: [{ matchId: arsenal.id, home: 0, draw: 2, away: 0 }],
          serverNow: afterKickoff,
        });
      }
      return Response.json(rounds);
    }),
  );
  await act(async () => render(<PublishedPredictionsPage seasonCode={season.code} />));

  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(predictionReads).toBe(2);
  expect(refreshSignal?.aborted).toBe(false);

  await act(async () => {
    fireEvent.change(screen.getByRole("combobox", { name: "Wybierz rundę" }), {
      target: { value: olderId },
    });
  });
  expect(refreshSignal?.aborted).toBe(true);
  await act(async () => {
    finishRefresh(
      Response.json({
        predictions: [],
        outcomeCounts: [{ matchId: bayern.id, home: 3, draw: 0, away: 0 }],
        serverNow: afterKickoff,
      }),
    );
  });

  const card = screen.getByRole("article", { name: "Arsenal — Inter" });
  const chart = within(card).getByRole("region", { name: "Jak typowali gracze" });
  expect(within(chart).getByText("2 typy łącznie")).toBeInTheDocument();
  expect(screen.queryByRole("article", { name: "Bayern — Inter" })).not.toBeInTheDocument();
});

it("overwrites ready changes in one request and preserves a newer draft and the previous locked score", async () => {
  const [bayern, barcelona] = editableRounds().rounds[1].matches;
  const previous = [
    { matchId: bayern.id, homeGoals: 2, awayGoals: 1, points: null, revision: originalRevision },
    { matchId: barcelona.id, homeGoals: 1, awayGoals: 0, points: null, revision: originalRevision },
  ];
  let completeSave!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    completeSave = resolve;
  });
  const fetchMock = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === predictionsPath) {
      return options?.method === "POST"
        ? response
        : Response.json({ predictions: previous, serverNow });
    }
    return Response.json(editableRounds());
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const bayernGoals = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  const barcelonaGoals = screen.getByRole("textbox", { name: /Gole: Barcelona/ });
  expect(bayernGoals).toHaveValue("2");
  expect(barcelonaGoals).toHaveValue("1");
  expect(screen.queryByText("Oczekuje na punkty")).not.toBeInTheDocument();
  fireEvent.change(bayernGoals, { target: { value: "3" } });
  fireEvent.change(barcelonaGoals, { target: { value: "2" } });
  const incomplete = screen.getByRole("textbox", { name: /Gole: Milan/ });
  fireEvent.change(incomplete, { target: { value: "1" } });
  expect(screen.getAllByRole("button", { name: /^Zapisz typy/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (2)" }));
  expect(fetchMock).toHaveBeenCalledWith(
    predictionsPath,
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "X-CSRF-TOKEN": "player-csrf" }),
      body: JSON.stringify({
        predictions: [
          {
            matchId: bayern.id,
            homeGoals: 3,
            awayGoals: 1,
            expectedRevision: originalRevision,
            homeTeamId: bayern.homeTeam.id,
            awayTeamId: bayern.awayTeam.id,
          },
          {
            matchId: barcelona.id,
            homeGoals: 2,
            awayGoals: 0,
            expectedRevision: originalRevision,
            homeTeamId: barcelona.homeTeam.id,
            awayTeamId: barcelona.awayTeam.id,
          },
        ],
      }),
    }),
  );
  fireEvent.change(bayernGoals, { target: { value: "4" } });
  completeSave(
    Response.json({
      saved: [{ matchId: bayern.id, homeGoals: 3, awayGoals: 1, revision: newRevision }],
      rejected: [{ matchId: barcelona.id, reason: "LOCKED" }],
      serverNow,
    }),
  );
  expect(await screen.findByText(/Zapisane typy: 1\. Odrzucone typy: 1\./)).toBeInTheDocument();
  expect(bayernGoals).toHaveValue("4");
  expect(incomplete).toHaveValue("1");
  const locked = within(screen.getByRole("article", { name: "Barcelona — Inter" }));
  expect(locked.queryByRole("textbox")).not.toBeInTheDocument();
  expect(locked.getByText("1 : 0")).toBeInTheDocument();
  expect(locked.getByText("Mecz został zamknięty przed zapisaniem zmian.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Potwierdź swój szkic" }));
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toBeEnabled();
});

it("refreshes a corrected matchup, keeps the old pick visible and requires a newly entered score", async () => {
  const original = editableRounds();
  const corrected = editableRounds();
  const [bayern] = original.rounds[1].matches;
  const [newMatch] = corrected.rounds[1].matches;
  newMatch.homeTeam = {
    ...newMatch.homeTeam,
    id: "50000000-0000-0000-0000-000000000009",
    name: "Dortmund",
  };
  const stored = {
    matchId: bayern.id,
    homeGoals: 2,
    awayGoals: 1,
    points: null,
    revision: originalRevision,
    homeTeamId: bayern.homeTeam.id,
    awayTeamId: bayern.awayTeam.id,
  };
  let changed = false;
  const fetchMock = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path === apiPath) return Response.json(changed ? corrected : original);
    if (options?.method === "POST") {
      if (changed)
        return Response.json({
          saved: [{ matchId: bayern.id, homeGoals: 2, awayGoals: 1, revision: newRevision }],
          rejected: [],
          serverNow,
        });
      changed = true;
      return Response.json({
        saved: [],
        rejected: [{ matchId: bayern.id, reason: "PARTICIPANTS_CHANGED" }],
        serverNow,
      });
    }
    return Response.json({
      predictions: [{ ...stored, requiresConfirmation: changed }],
      serverNow,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const previous = await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  expect(previous).toHaveValue("2");
  fireEvent.change(previous, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));

  const revised = await screen.findByRole("article", { name: "Dortmund — Inter" });
  const home = within(revised).getByRole("textbox", { name: /^Gole: Dortmund/ });
  const away = within(revised).getByRole("textbox", { name: /^Gole: Inter/ });
  expect(home).toHaveValue("");
  expect(away).toHaveValue("");
  expect(
    await within(revised).findByText(/Poprzedni typ dla wcześniejszych drużyn to 2 : 1/),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled();

  fireEvent.change(home, { target: { value: "2" } });
  fireEvent.change(away, { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));

  expect(await within(revised).findByText("Typ zapisany")).toBeVisible();
  expect(fetchMock).toHaveBeenLastCalledWith(
    predictionsPath,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        predictions: [
          {
            matchId: newMatch.id,
            homeGoals: 2,
            awayGoals: 1,
            expectedRevision: originalRevision,
            homeTeamId: newMatch.homeTeam.id,
            awayTeamId: newMatch.awayTeam.id,
          },
        ],
      }),
    }),
  );
});

it("reloads the stored scores after a lost save response and keeps a newer edit", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  let storedGoals = 2;
  let loseSaveResponse!: () => void;
  const fetchMock = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === predictionsPath) {
      if (options?.method === "POST") {
        storedGoals = 3;
        return new Promise<Response>((_, reject) => {
          loseSaveResponse = () => reject(new TypeError("Connection lost"));
        });
      }
      return Response.json({
        predictions: [
          {
            matchId: bayern.id,
            homeGoals: storedGoals,
            awayGoals: 1,
            points: null,
            revision: storedGoals === 2 ? originalRevision : newRevision,
          },
        ],
        serverNow,
      });
    }
    return Response.json(editableRounds());
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const goals = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  fireEvent.change(goals, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  fireEvent.change(goals, { target: { value: "2" } });
  loseSaveResponse();

  expect(await screen.findByText(/Aktualny zapis: 3 : 1/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled();
  expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue("2");
  expect(
    fetchMock.mock.calls.filter(([path, options]) => path === predictionsPath && !options?.method),
  ).toHaveLength(2);
});

it("confirms withdrawal before deleting a saved score and preserves another match's draft", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  const withdrawPath = withdrawalPath(bayern.id);
  let finishWithdrawal!: (response: Response) => void;
  const withdrawal = new Promise<Response>((resolve) => {
    finishWithdrawal = resolve;
  });
  const fetchMock = vi.fn(async (path: string) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path === predictionsPath) {
      return Response.json({
        predictions: [
          {
            matchId: bayern.id,
            homeGoals: 2,
            awayGoals: 1,
            points: null,
            revision: originalRevision,
          },
        ],
        serverNow,
      });
    }
    return path === withdrawPath ? withdrawal : Response.json(editableRounds());
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const goals = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  const otherHome = screen.getByRole("textbox", { name: /Gole: Barcelona/ });
  const otherAway = screen.getByRole("textbox", { name: /Gole: Inter, mecz Barcelona/ });
  const trigger = screen.getByRole("button", { name: "Wycofaj typ" });
  fireEvent.change(otherHome, { target: { value: "1" } });
  fireEvent.change(otherAway, { target: { value: "0" } });

  fireEvent.click(trigger);
  const confirmation = within(screen.getByRole("dialog", { name: "Wycofać typ?" }));
  expect(confirmation.getByText(/Bayern — Inter.*2 : 1/)).toBeInTheDocument();
  expect(confirmation.getByRole("button", { name: "Anuluj" })).toHaveFocus();
  fireEvent.click(confirmation.getByRole("button", { name: "Anuluj" }));
  expect(fetchMock.mock.calls.some(([path]) => path === withdrawPath)).toBe(false);
  expect(goals).toHaveValue("2");

  fireEvent.click(trigger);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wycofaj typ" }));
  expect(fetchMock).toHaveBeenCalledWith(
    withdrawPath,
    expect.objectContaining({
      method: "DELETE",
      headers: expect.objectContaining({ "X-CSRF-TOKEN": "player-csrf" }),
    }),
  );
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toBeDisabled();
  expect(goals).toHaveValue("2");

  finishWithdrawal(Response.json({ status: "WITHDRAWN", serverNow }));
  expect(await screen.findByText("Typ wycofany.")).toBeInTheDocument();
  expect(goals).toHaveValue("");
  expect(otherHome).toHaveValue("1");
  expect(otherAway).toHaveValue("0");
  expect(screen.queryByRole("button", { name: "Wycofaj typ" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toBeEnabled();
  await waitFor(() => expect(goals).toHaveFocus());
});

it("keeps a conflicted draft until the player reviews the new stored score", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  let firstWrite = true;
  const fetchMock = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path !== predictionsPath) return Response.json(editableRounds());
    if (options?.method !== "POST") {
      return Response.json({
        predictions: [
          {
            matchId: bayern.id,
            homeGoals: firstWrite ? 2 : 4,
            awayGoals: 1,
            points: null,
            revision: firstWrite ? originalRevision : newRevision,
          },
        ],
        serverNow,
      });
    }
    if (firstWrite) {
      firstWrite = false;
      return Response.json({
        saved: [],
        rejected: [{ matchId: bayern.id, reason: "PREDICTION_CHANGED" }],
        serverNow,
      });
    }
    return Response.json({
      saved: [{ matchId: bayern.id, homeGoals: 3, awayGoals: 1, revision: crypto.randomUUID() }],
      rejected: [],
      serverNow,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const goals = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  fireEvent.change(goals, { target: { value: "3" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(await screen.findByText(/Aktualny zapis: 4 : 1/)).toBeInTheDocument();
  expect(goals).toHaveValue("3");
  expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Potwierdź swój szkic" }));
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(await screen.findByText("Zapisane typy: 1.")).toBeInTheDocument();
  const writes = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(
    writes.map(([, options]) => JSON.parse(String(options?.body)).predictions[0].expectedRevision),
  ).toEqual([originalRevision, newRevision]);
});

it("refreshes the saved score when withdrawal conflicts with another session", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  let conflicted = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === withdrawalPath(bayern.id)) {
        conflicted = true;
        return Response.json({ status: "PREDICTION_CHANGED", serverNow });
      }
      if (path === predictionsPath) {
        return Response.json({
          predictions: [
            {
              matchId: bayern.id,
              homeGoals: conflicted ? 4 : 2,
              awayGoals: 1,
              points: null,
              revision: conflicted ? newRevision : originalRevision,
            },
          ],
          serverNow,
        });
      }
      return Response.json(editableRounds());
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  fireEvent.click(await screen.findByRole("button", { name: "Wycofaj typ" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wycofaj typ" }));
  expect(await screen.findByText(/Sprawdź aktualny zapis przed wycofaniem/)).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue("4");
  expect(screen.getByRole("button", { name: "Wycofaj typ" })).toBeEnabled();
});

it("keeps the saved score when the server closes a match before withdrawal", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === predictionsPath) {
        return Response.json({
          predictions: [
            {
              matchId: bayern.id,
              homeGoals: 2,
              awayGoals: 1,
              points: null,
              revision: originalRevision,
            },
          ],
          serverNow,
        });
      }
      return path === withdrawalPath(bayern.id)
        ? Response.json({ status: "LOCKED", serverNow: bayern.kickoffAt })
        : Response.json(editableRounds());
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  fireEvent.click(await screen.findByRole("button", { name: "Wycofaj typ" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wycofaj typ" }));
  expect(await screen.findByText(/Zapisany typ obowiązuje/)).toBeInTheDocument();
  const card = within(screen.getByRole("article", { name: "Bayern — Inter" }));
  expect(card.getByText("2 : 1")).toBeInTheDocument();
  expect(card.getByText("Typowanie zamknięte")).toBeInTheDocument();
  expect(card.queryByRole("button", { name: "Wycofaj typ" })).not.toBeInTheDocument();
});

it("re-reads the saved score after a lost withdrawal response and keeps a draft on the same match", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  let stored = true;
  let reads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === predictionsPath) {
        reads += 1;
        return Response.json({
          predictions: stored
            ? [
                {
                  matchId: bayern.id,
                  homeGoals: 2,
                  awayGoals: 1,
                  points: null,
                  revision: originalRevision,
                },
              ]
            : [],
          serverNow,
        });
      }
      if (path === withdrawalPath(bayern.id)) {
        stored = false;
        throw new TypeError("Connection lost");
      }
      return Response.json(editableRounds());
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  fireEvent.change(await screen.findByRole("textbox", { name: /Gole: Bayern/ }), {
    target: { value: "3" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Wycofaj typ" }));
  const confirmation = within(screen.getByRole("dialog"));
  expect(confirmation.getByText(/Bieżąca edycja pozostanie szkicem/)).toBeInTheDocument();
  fireEvent.click(confirmation.getByRole("button", { name: "Wycofaj typ" }));
  expect(await screen.findByText(/Nie udało się potwierdzić wycofania/)).toBeInTheDocument();
  expect(reads).toBe(2);
  expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue("3");
  expect(screen.queryByRole("button", { name: "Wycofaj typ" })).not.toBeInTheDocument();
});

it("hides the previous player's scores while checking the session on return", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  let playerChanged = false;
  let completeSession!: (response: Response) => void;
  const newSession = new Promise<Response>((resolve) => {
    completeSession = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath) {
        return playerChanged
          ? newSession
          : Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === predictionsPath) {
        return Response.json({
          predictions: playerChanged
            ? []
            : [
                {
                  matchId: bayern.id,
                  homeGoals: 2,
                  awayGoals: 1,
                  points: null,
                  revision: originalRevision,
                },
              ],
          serverNow,
        });
      }
      return Response.json(editableRounds());
    }),
  );
  const { rerender } = render(<PublishedPredictionsPage seasonCode={season.code} />);
  const bayernGoals = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  fireEvent.change(bayernGoals, { target: { value: "3" } });

  rerender(<PublishedPredictionsPage seasonCode={season.code} active={false} />);
  playerChanged = true;
  rerender(<PublishedPredictionsPage seasonCode={season.code} active />);
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).not.toBeInTheDocument();
  completeSession(
    Response.json({
      authenticated: true,
      csrfToken: "another-csrf",
      player: { ...player, id: "60000000-0000-0000-0000-000000000002" },
    }),
  );
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue(""),
  );
});

it("shows points and pending results only for saved predictions", async () => {
  const rounds = publishedRounds();
  const [bayern, barcelona] = rounds.rounds[1].matches;
  const milan = fixture(4, "2025-04-30T19:00:00Z", "Milan");
  const chelsea = fixture(6, "2025-04-30T19:00:00Z", "Chelsea");
  milan.scores.regulationTime = { home: null, away: null };
  rounds.rounds[1].matches.push(milan, fixture(5, "2025-04-30T19:00:00Z", "Dortmund"), chelsea);

  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === sessionPath) {
        return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
      }
      if (path === predictionsPath) {
        return Response.json({
          predictions: [
            {
              matchId: bayern.id,
              homeGoals: 0,
              awayGoals: 4,
              points: 0,
              revision: originalRevision,
            },
            {
              matchId: barcelona.id,
              homeGoals: 0,
              awayGoals: 7,
              points: -3,
              revision: originalRevision,
            },
            {
              matchId: milan.id,
              homeGoals: 1,
              awayGoals: 0,
              points: null,
              revision: originalRevision,
            },
            {
              matchId: chelsea.id,
              homeGoals: 2,
              awayGoals: 1,
              points: 10,
              revision: originalRevision,
            },
          ],
          serverNow: "2025-05-01T18:00:00Z",
        });
      }
      return Response.json(rounds);
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  expect(await screen.findByText("0 pkt")).toBeInTheDocument();
  expect(
    within(screen.getByRole("article", { name: "Barcelona — Inter" })).getByText("-3 pkt"),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole("article", { name: "Milan — Inter" })).getByText("Oczekuje na punkty"),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole("article", { name: "Chelsea — Inter" })).getByText("10 pkt"),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole("article", { name: "Dortmund — Inter" })).queryByText(/pkt|punkty/),
  ).not.toBeInTheDocument();
});

it("retries an unavailable response and then shows the real empty state", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ season, competition, rounds: [] })),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się pobrać rund");
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(
    await screen.findByRole("heading", { name: "Brak opublikowanych rund" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
});
