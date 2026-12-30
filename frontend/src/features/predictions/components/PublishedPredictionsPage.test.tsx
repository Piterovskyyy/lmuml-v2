import { chooseOption } from "@/test/choose-option";
import { mockWebSocket } from "@/test/mock-web-socket";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FormResult, type FootballMatch } from "@/features/matches/api/season-matches";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import { matchdayRefreshIntervalMs } from "@/features/matches/model/use-matchday-refresh";
import type { PublishedRounds } from "../api/published-rounds";
import { PublishedPredictionsPage } from "./PublishedPredictionsPage";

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
  expect(selector).toHaveTextContent("Runda 4");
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

  chooseOption(selector, /Runda 3/);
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

  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 3/);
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

it("reports malformed fixtures and keeps the remaining predictions editable", async () => {
  const rounds = editableRounds();
  rounds.rounds[1].matches[0].homeTeam.name = "";
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path === apiPath) return Response.json(rounds);
    return Response.json({ predictions: [], serverNow });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const field = await screen.findByRole("textbox", { name: /Gole: Barcelona/ });
  expect(screen.getByText(/niedostępne mecze: 1/)).toBeVisible();
  fireEvent.change(field, { target: { value: "2" } });
  expect(field).toHaveValue("2");
});

it("keeps other rounds reachable when every match in the selected round is invalid", async () => {
  const rounds = publishedRounds();
  for (const match of rounds.rounds[1].matches) match.id = "invalid";
  window.history.replaceState(null, "", `/#typy?round=${newerId}`);
  vi.stubGlobal("fetch", async (path: string) =>
    path === sessionPath
      ? Response.json({ authenticated: false, player: null, csrfToken: "guest-csrf" })
      : Response.json(rounds),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  expect(await screen.findByText(/Runda 4 · niedostępne mecze: 2/)).toBeVisible();
  expect(screen.queryByText("Brak meczów w tej kolejce.")).toBeNull();
  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 3/);
  expect(await screen.findByText("Arsenal")).toBeVisible();
});

it("refreshes on a new fixture revision without losing a draft for a later game", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const rounds = editableRounds();
  let reads = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path === apiPath)
      return Response.json({ ...rounds, fixturesCapturedAt: serverNow, fixturesRevision: ++reads });
    return Response.json({ predictions: [], serverNow });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const later = await screen.findByRole("textbox", { name: /Gole: Barcelona/ });
  fireEvent.change(later, { target: { value: "3" } });
  act(() => sockets[0].fixtures(serverNow, null, 1));
  expect(reads).toBe(1);
  rounds.rounds[1].matches[0] = fixture(2, "2025-04-29T16:00:00Z", "Bayern");
  await act(async () => sockets[0].fixtures(serverNow, null, 2));
  expect(reads).toBe(2);
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
  expect(screen.getByRole("textbox", { name: /Gole: Barcelona/ })).toHaveValue("3");
});

it("refreshes the round during a match without a live connection", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2025-04-29T19:30:00Z"));
  vi.stubGlobal("WebSocket", undefined);
  const corrected = publishedRounds();
  corrected.rounds[1].matches[0].homeTeam.name = "Bayern po korekcie";
  const readRounds = vi
    .fn()
    .mockResolvedValueOnce(Response.json(publishedRounds()))
    .mockResolvedValueOnce(Response.json(corrected));
  vi.stubGlobal("fetch", async (path: string) =>
    path === sessionPath
      ? Response.json({ authenticated: false, player: null, csrfToken: "guest-csrf" })
      : readRounds(),
  );
  await act(async () => {
    render(<PublishedPredictionsPage seasonCode={season.code} />);
  });
  expect(screen.getByRole("article", { name: "Bayern — Inter" })).toBeInTheDocument();

  await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
  expect(screen.getByRole("article", { name: "Bayern po korekcie — Inter" })).toBeInTheDocument();
});

it("opens a round published between visits and keeps the draft and the chosen round", async () => {
  const published = editableRounds();
  const [, round] = published.rounds;
  const nextRound = {
    ...round,
    id: "40000000-0000-0000-0000-000000000003",
    number: 5,
    name: "Runda 5",
    matches: round.matches.splice(2),
  };
  let reads = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path !== apiPath) return Response.json({ predictions: [], serverNow });
    reads++;
    return Response.json(published);
  });
  const { rerender } = render(<PublishedPredictionsPage seasonCode={season.code} />);
  const visit = (active: boolean) =>
    rerender(<PublishedPredictionsPage seasonCode={season.code} active={active} />);
  fireEvent.change(await screen.findByRole("textbox", { name: /^Gole: Bayern/ }), {
    target: { value: "3" },
  });

  visit(false);
  published.rounds.push(nextRound);
  window.history.replaceState(null, "", `/#typy?round=${nextRound.id}`);
  visit(true);
  expect(screen.getByText("Wczytuję rundy…")).toBeVisible();
  expect(screen.queryByText(/Runda z linku/)).toBeNull();
  expect(await screen.findByRole("heading", { name: "Runda 5" })).toBeVisible();
  expect(screen.queryByText("Wczytuję rundy…")).toBeNull();
  expect(await screen.findByRole("textbox", { name: /^Gole: Milan/ })).toBeVisible();

  const selector = screen.getByRole("combobox", { name: "Wybierz rundę" });
  chooseOption(selector, /Runda 4/);
  expect(await screen.findByRole("textbox", { name: /^Gole: Bayern/ })).toHaveValue("3");
  visit(false);
  visit(true);
  await waitFor(() => expect(reads).toBe(3));
  expect(await screen.findByRole("textbox", { name: /^Gole: Bayern/ })).toHaveValue("3");
  expect(selector).toHaveValue(newerId);
});

it("keeps the round on the screen after its last kickoff and opens the next one on return", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2025-04-29T18:59:00Z"));
  const published = editableRounds();
  const [older, newer] = published.rounds;
  older.matches = [
    {
      ...older.matches[0],
      kickoffAt: "2025-04-29T19:00:00Z",
      status: { ...newer.matches[0].status, state: MatchState.Scheduled },
    },
  ];
  for (const match of newer.matches) match.kickoffAt = "2025-05-06T19:00:00Z";
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path === apiPath) return Response.json(published);
    const pick = { matchId: older.matches[0].id, homeGoals: 2, awayGoals: 1, points: null };
    return Response.json({
      predictions: path === olderPredictionsPath ? [{ ...pick, revision: originalRevision }] : [],
      serverNow: new Date().toISOString(),
    });
  });
  const { rerender } = render(<PublishedPredictionsPage seasonCode={season.code} />);
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  await wait(1);
  expect(screen.getByRole("textbox", { name: /^Gole: Arsenal/ })).toHaveValue("2");

  await wait(3 * 60_000);
  expect(screen.getByRole("heading", { name: "Runda 3" })).toBeVisible();
  expect(screen.getByRole("article", { name: "Arsenal — Inter" })).toHaveTextContent("2 : 1");

  const returnTo = {
    async tab() {
      for (const value of [true, false]) {
        hidden.mockReturnValue(value);
        await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
      }
    },
    async page() {
      for (const active of [false, true]) {
        rerender(<PublishedPredictionsPage seasonCode={season.code} active={active} />);
        await wait(1);
      }
    },
  };
  await returnTo.tab();
  await wait(1);
  expect(screen.getByRole("heading", { name: "Runda 4" })).toBeVisible();

  // A round published while the page was away has to win over the one known before.
  const next = { ...newer, id: "40000000-0000-0000-0000-000000000003", number: 5, name: "Runda 5" };
  const [match] = newer.matches;
  next.matches = [{ ...match, id: "30000000-0000-0000-0000-000000000009" }];
  next.matches[0].kickoffAt = "2025-05-01T19:00:00Z";
  published.rounds = [...published.rounds, next];
  await returnTo.page();
  expect(screen.getByRole("heading", { name: "Runda 5" })).toBeVisible();
});

it("calls a linked round unavailable only after a successful read", async () => {
  let offline = false;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: false, player: null, csrfToken: "guest-csrf" });
    if (offline) throw new TypeError("Offline");
    return Response.json(publishedRounds());
  });
  window.history.replaceState(null, "", "/#typy?round=40000000-0000-0000-0000-000000000003");
  const { rerender } = render(<PublishedPredictionsPage seasonCode={season.code} />);
  expect(await screen.findByText(/Runda z linku jest niedostępna/)).toBeVisible();

  offline = true;
  rerender(<PublishedPredictionsPage seasonCode={season.code} active={false} />);
  rerender(<PublishedPredictionsPage seasonCode={season.code} active />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się odświeżyć danych");
  expect(screen.queryByText(/Runda z linku/)).toBeNull();
  expect(screen.getByRole("heading", { name: "Runda 4" })).toBeVisible();
});

it("opens the linked round once the connection is back after an offline return", async () => {
  const published = publishedRounds();
  const [round] = published.rounds;
  const linkedId = "40000000-0000-0000-0000-000000000003";
  let offline = false;
  vi.stubGlobal("fetch", async (path: string) => {
    if (offline) throw new TypeError("Offline");
    if (path === sessionPath)
      return Response.json({ authenticated: false, player: null, csrfToken: "guest-csrf" });
    return Response.json(published);
  });
  const { rerender } = render(<PublishedPredictionsPage seasonCode={season.code} />);
  expect(await screen.findByRole("heading", { name: "Runda 4" })).toBeVisible();

  rerender(<PublishedPredictionsPage seasonCode={season.code} active={false} />);
  published.rounds.push({ ...round, id: linkedId, number: 5, name: "Runda 5" });
  window.history.replaceState(null, "", `/#typy?round=${linkedId}`);
  offline = true;
  rerender(<PublishedPredictionsPage seasonCode={season.code} active />);
  expect(await screen.findByText(/Nie udało się odświeżyć danych/)).toBeVisible();

  offline = false;
  act(() => window.dispatchEvent(new Event("online")));
  expect(await screen.findByRole("heading", { name: "Runda 5" })).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("keeps a postponed draft separate from the saved pick until the new kickoff is confirmed", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const rounds = editableRounds();
  const [match] = rounds.rounds[1].matches;
  const pick = {
    matchId: match.id,
    homeGoals: 2,
    awayGoals: 1,
    points: null,
    revision: originalRevision,
  };
  let revision = 1;
  const requests = vi.fn(async (path: string, _options?: RequestInit) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path === apiPath)
      return Response.json({
        ...rounds,
        fixturesCapturedAt: serverNow,
        fixturesRevision: revision,
      });
    return Response.json({ predictions: [pick], serverNow });
  });
  vi.stubGlobal("fetch", requests);
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const home = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  fireEvent.change(home, { target: { value: "4" } });
  match.status.state = MatchState.Postponed;
  match.kickoffAt = null;
  await act(async () => sockets[0].fixtures(serverNow, null, ++revision));
  const locked = within(screen.getByRole("article", { name: "Bayern — Inter" }));
  expect(locked.getByText("2 : 1")).toBeInTheDocument();
  expect(locked.queryByRole("textbox")).toBeNull();
  expect(locked.getByText(/Szkic wróci/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled();

  match.status.state = MatchState.Scheduled;
  match.kickoffAt = "2025-05-01T20:00:00Z";
  await act(async () => sockets[0].fixtures(serverNow, null, ++revision));
  expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue("4");
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toBeEnabled();
  expect(screen.getByText("Gotowe do zapisania: 1.")).toBeInTheDocument();
  expect(screen.getByText("Niezapisane typy: 1").closest("p")).toHaveAttribute(
    "data-repeats-status",
    "true",
  );
  match.predictionsLocked = true;
  await act(async () => sockets[0].fixtures(serverNow, null, ++revision));
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
  expect(screen.getByText(/Typy zostały już ujawnione/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled();
  expect(requests.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
});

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
    lineupsAvailable: true,
    home: {
      leaguePosition: { leagueName: "Bundesliga", position: 1 },
      recentMatches,
      missing: 2,
      questionable: 1,
    },
    away: {
      leaguePosition: null,
      recentMatches: recentMatches.slice(2),
      missing: 0,
      questionable: null,
    },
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
  expect(context.getByText("Bundesliga: 1. miejsce")).toBeInTheDocument();
  expect(context.getAllByText(/miejsce$/)).toHaveLength(1);
  // Barcelona has no lineups yet and picks for Milan are already closed.
  expect(screen.getAllByText("Składy już są")).toEqual([context.getByText("Składy już są")]);
  const legend = "Ostatnie mecze: Z – zwycięstwo · R – remis · P – porażka";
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
  chooseOption(selector, /Runda 3/);
  await screen.findByRole("form", { name: "Typy w kolejce" });
  chooseOption(selector, /Runda 4/);

  const days = await screen.findByRole("combobox", { name: "Dzień meczowy" });
  fireEvent.keyDown(days, { key: "ArrowDown" });
  const day = await screen.findByRole("option", { name: /29 kwietnia 2025/ });
  fireEvent.click(day);
  expect(days).toHaveTextContent(/29 kwietnia 2025/);
  expect(screen.queryByRole("article", { name: "Barcelona — Inter" })).not.toBeInTheDocument();

  chooseOption(selector, /Runda 3/);
  expect(await screen.findByRole("article", { name: "Monaco — Inter" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Dzień meczowy" })).toHaveTextContent(
    "Wszystkie dni",
  );
});

it("shows editable days before completed days and includes the date for future picks", async () => {
  const rounds = editableRounds();
  rounds.rounds[1].matches.unshift(fixture(5, "2025-04-28T19:00:00Z", "Arsenal"));
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(rounds);
    return Response.json({ predictions: [], serverNow });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const form = within(await screen.findByRole("form", { name: "Typy w kolejce" }));
  const cards = form.getAllByRole("article");
  expect(cards[0]).toHaveAccessibleName(/Bayern/);
  expect(cards.at(-1)).toHaveAccessibleName(/Arsenal/);
  expect(form.getAllByText(/Typuj do 30 kwietnia/).length).toBeGreaterThan(0);
  expect(form.queryByText(/Możesz zmienić typ/)).not.toBeInTheDocument();
});

it.each([
  { who: "a player", session: { authenticated: true, player, csrfToken: "token" } },
  { who: "a guest", session: { authenticated: false, player: null, csrfToken: "guest" } },
])("keeps the match opened by $who when its date moves to another day", async ({ session }) => {
  const rounds = editableRounds();
  const [bayern] = rounds.rounds[1].matches;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath) return Response.json(session);
    if (path === apiPath) return Response.json(rounds);
    if (path === predictionsPath) return Response.json({ predictions: [], serverNow });
    return new Response(null, { status: 404 });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  if (session.authenticated) await screen.findByRole("form", { name: "Typy w kolejce" });
  fireEvent.click(await screen.findByRole("button", { name: /^Szczegóły.*: Bayern — Inter$/ }));
  const dialog = await screen.findByRole("dialog", { name: "Bayern — Inter" });
  expect(dialog).toHaveTextContent("29 kwietnia 2025");

  bayern.kickoffAt = "2025-05-01T19:00:00Z";
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(dialog).toHaveTextContent("1 maja 2025"));
  expect(screen.getByRole("dialog")).toBe(dialog);

  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByRole("heading", { name: /1 maja 2025/ })).toBeVisible();
});

it.each([
  { who: "a player", session: { authenticated: true, player, csrfToken: "token" } },
  { who: "a guest", session: { authenticated: false, player: null, csrfToken: "guest" } },
])(
  "puts the final first for $who once the semi-finals of its round are over",
  async ({ session }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2025-05-31T19:30:00Z"));
    const rounds = publishedRounds();
    const semiFinals = rounds.rounds[1].matches;
    const final = {
      ...fixture(5, "2025-05-31T19:00:00Z", "Arsenal"),
      tournamentRound: "Final",
    };
    final.status = { ...final.status, state: MatchState.Live, elapsedMinutes: 30 };
    vi.stubGlobal("fetch", async (path: string) => {
      if (path === sessionPath) return Response.json(session);
      if (path === apiPath) return Response.json(rounds);
      return Response.json({ predictions: [], serverNow: new Date().toISOString() });
    });

    async function daysOnScreen() {
      const { container, unmount } = render(<PublishedPredictionsPage seasonCode={season.code} />);
      if (session.authenticated) await screen.findByRole("form", { name: "Typy w kolejce" });
      await screen.findByRole("article", { name: "Barcelona — Inter" });
      const days = [...container.querySelectorAll(".published-day h3")].map((day) =>
        day.textContent?.match(/\d+ (kwietnia|maja|czerwca)/)?.at(0),
      );
      unmount();
      return days;
    }

    // Without a final a finished round keeps the order of its days.
    expect(await daysOnScreen()).toEqual(["29 kwietnia", "30 kwietnia"]);
    semiFinals.push(final);
    expect(await daysOnScreen()).toEqual(["31 maja", "29 kwietnia", "30 kwietnia"]);
    final.status = { ...final.status, state: MatchState.Finished, elapsedMinutes: 90 };
    expect(await daysOnScreen()).toEqual(["31 maja", "29 kwietnia", "30 kwietnia"]);

    // Until the semi-finals are over, the final waits in its place.
    semiFinals[0].status = { ...semiFinals[0].status, state: MatchState.Live };
    final.status = { ...final.status, state: MatchState.TimeUnconfirmed };
    expect(await daysOnScreen()).toEqual(["29 kwietnia", "30 kwietnia", "31 maja"]);

    // Between the legs of the semi-finals only the second one takes picks.
    semiFinals[0].status = { ...semiFinals[0].status, state: MatchState.Finished };
    semiFinals[1].status = { ...semiFinals[1].status, state: MatchState.Scheduled };
    semiFinals[1].kickoffAt = "2025-06-01T19:00:00Z";
    final.kickoffAt = "2025-06-20T19:00:00Z";
    expect(await daysOnScreen()).toEqual(
      session.authenticated
        ? ["1 czerwca", "29 kwietnia", "20 czerwca"]
        : ["29 kwietnia", "1 czerwca", "20 czerwca"],
    );
  },
);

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

it("returns to a half-filled score once before moving on", async () => {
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
  const next = await screen.findByRole("button", { name: "Następny typ" });

  fireEvent.click(next);
  const bayern = screen.getByRole("textbox", { name: /^Gole: Bayern/ });
  expect(bayern).toHaveFocus();
  fireEvent.change(bayern, { target: { value: "2" } });
  fireEvent.click(next);
  expect(screen.getByRole("textbox", { name: /^Gole: Inter, mecz Bayern/ })).toHaveFocus();
  // Coming around to the half-filled score again must not hold the player there.
  for (const field of [
    /^Gole: Barcelona/,
    /^Gole: Milan/,
    /^Gole: Inter, mecz Bayern/,
    /^Gole: Barcelona/,
  ]) {
    fireEvent.click(next);
    expect(screen.getByRole("textbox", { name: field })).toHaveFocus();
  }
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
        predictions: [
          {
            matchId: bayern.id,
            homeGoals: 2,
            awayGoals: 0,
            points: null,
            revision: originalRevision,
          },
        ],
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
  expect(within(chart).getByText(/^4 typy łącznie/)).not.toBeVisible();
  fireEvent.click(within(chart).getByText("Jak Ty: 50%"));
  expect(within(chart).getByText(/^4 typy łącznie/)).toBeVisible();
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
  expect(card.getByText("Twój typ").nextElementSibling).toHaveTextContent("2 : 1");
  expect(card.queryByRole("textbox")).not.toBeInTheDocument();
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

it("replaces the original deadline when kickoff moves to an earlier time during editing", async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const rounds = editableRounds();
  const [bayern] = rounds.rounds[1].matches;
  const pick = {
    matchId: bayern.id,
    homeGoals: 2,
    awayGoals: 1,
    points: null,
    revision: originalRevision,
  };
  let revision = 1;
  vi.setSystemTime(Date.parse(serverNow));
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    if (path === apiPath)
      return Response.json({
        ...rounds,
        fixturesCapturedAt: serverNow,
        fixturesRevision: revision,
      });
    return Response.json({ predictions: [pick], serverNow: new Date().toISOString() });
  });
  await act(async () => render(<PublishedPredictionsPage seasonCode={season.code} />));
  const home = screen.getByRole("textbox", { name: /Gole: Bayern/ });
  const later = screen.getByRole("textbox", { name: /Gole: Barcelona/ });
  fireEvent.change(home, { target: { value: "4" } });
  fireEvent.change(later, { target: { value: "3" } });
  bayern.kickoffAt = "2025-04-29T18:00:02Z";
  await act(async () => sockets[0].fixtures(serverNow, null, ++revision));
  await act(async () => vi.advanceTimersByTimeAsync(1_999));
  expect(home).toHaveValue("4");
  await act(async () => vi.advanceTimersByTimeAsync(1));
  const card = within(screen.getByRole("article", { name: "Bayern — Inter" }));
  expect(card.queryByRole("textbox")).toBeNull();
  expect(card.getByText("2 : 1")).toBeInTheDocument();
  expect(card.getByText(/zamknięty przed zapisaniem zmian/)).toBeInTheDocument();
  expect(later).toHaveValue("3");
});

it("keeps the earlier match locked when a pre-kickoff save response arrives late", async () => {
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
  await act(async () => vi.advanceTimersByTimeAsync(999));
  expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toBeEnabled();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
  expect(predictionReads).toBe(1);
  expect(screen.queryByRole("region", { name: "Jak typowali gracze" })).not.toBeInTheDocument();

  await act(async () => {
    finishSave(
      Response.json({
        saved: [{ matchId: barcelona.id, homeGoals: 2, awayGoals: 0, revision: newRevision }],
        rejected: [],
        serverNow: "2025-04-29T18:59:59.500Z",
      }),
    );
  });
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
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

  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 3/);
  await act(async () => {});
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
  const rounds = editableRounds();
  const [bayern, barcelona] = rounds.rounds[1].matches;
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
    return Response.json(rounds);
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
  previous[0] = { ...previous[0], homeGoals: 3, revision: newRevision };
  barcelona.status.state = MatchState.Cancelled;
  completeSave(
    Response.json({
      saved: [{ matchId: bayern.id, homeGoals: 3, awayGoals: 1, revision: newRevision }],
      rejected: [{ matchId: barcelona.id, reason: "LOCKED" }],
      serverNow,
    }),
  );
  expect(await screen.findByText("Odwołany")).toBeInTheDocument();
  expect(await screen.findByText(/Zapisano teraz: 1\. Odrzucone typy: 1\./)).toBeInTheDocument();
  expect(bayernGoals).toHaveValue("4");
  expect(incomplete).toHaveValue("1");
  const locked = within(screen.getByRole("article", { name: "Barcelona — Inter" }));
  expect(locked.queryByRole("textbox")).not.toBeInTheDocument();
  expect(locked.getByText("1 : 0")).toBeInTheDocument();
  expect(locked.getByText(/Za odwołany mecz nie przyznajemy punktów/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Potwierdź swój szkic" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  const saves = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
  expect(JSON.parse(String(saves[1][1]?.body)).predictions).toEqual([
    expect.objectContaining({
      matchId: bayern.id,
      homeGoals: 4,
      expectedRevision: newRevision,
    }),
  ]);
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

it.each([true, false])(
  "checks a lost save after reconnecting past kickoff without replaying it (committed %s)",
  async (committed) => {
    const rounds = editableRounds();
    const [match] = rounds.rounds[1].matches;
    let writes = 0;
    let offline = false;
    let finishRead!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finishRead = resolve;
    });
    const read = (afterKickoff: boolean) =>
      Response.json({
        serverNow: afterKickoff ? match.kickoffAt : serverNow,
        predictions: [
          {
            matchId: match.id,
            homeGoals: afterKickoff && committed ? 2 : 1,
            awayGoals: 1,
            points: null,
            revision: afterKickoff && committed ? newRevision : originalRevision,
          },
        ],
      });
    vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
      if (offline) throw new TypeError("Offline");
      if (path === sessionPath)
        return Response.json({ authenticated: true, player, csrfToken: "token" });
      if (path === apiPath) return Response.json(rounds);
      if (options?.method === "POST") {
        writes++;
        offline = true;
        throw new TypeError("Connection lost");
      }
      return writes ? pending : read(false);
    });
    render(<PublishedPredictionsPage seasonCode={season.code} />);
    fireEvent.change(await screen.findByRole("textbox", { name: /Gole: Bayern/ }), {
      target: { value: "2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("sprawdzić sesji");
    offline = false;
    act(() => window.dispatchEvent(new Event("online")));
    expect(await screen.findByText("Wczytuję Twoje typy…")).toBeInTheDocument();
    expect(screen.queryByText("1 : 1")).toBeNull();
    await act(async () => finishRead(read(true)));
    expect(screen.getByText(committed ? "2 : 1" : "1 : 1")).toBeInTheDocument();
    expect(
      screen.getByText(committed ? /Twój typ jest zapisany/ : /Tej zmiany nie ma/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
    expect(writes).toBe(1);
  },
);

it("explains a save interrupted by a lost connection and restores the draft on retry", async () => {
  const rounds = editableRounds();
  let offline = false;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (options?.method === "POST") offline = true;
    if (offline) throw new TypeError("Offline");
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(rounds);
    return Response.json({ serverNow, predictions: [] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  for (const [name, value] of [
    [/^Gole: Bayern/, "2"],
    [/^Gole: Inter, mecz Bayern/, "0"],
  ] as const) {
    fireEvent.change(await screen.findByRole("textbox", { name }), { target: { value } });
  }
  const save = screen.getByRole("button", { name: "Zapisz typy (1)" });
  save.focus();
  fireEvent.click(save);

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Nie udało się sprawdzić sesji");
  expect(alert).toHaveTextContent("Wpisane wyniki są nadal na tym urządzeniu");
  const retry = screen.getByRole("button", { name: "Spróbuj ponownie" });
  expect(retry).toHaveFocus();

  offline = false;
  fireEvent.click(retry);
  expect(await screen.findByRole("textbox", { name: /^Gole: Bayern/ })).toHaveValue("2");
  expect(screen.getByText(/Tej zmiany nie ma w zapisanych typach/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["pending", "failed"])(
  "saves a known pick while a background refresh is %s and ignores its late answer",
  async (refresh) => {
    const [bayern] = editableRounds().rounds[1].matches;
    const stored = (homeGoals: number, revision: string) =>
      Response.json({
        serverNow,
        predictions: [{ matchId: bayern.id, homeGoals, awayGoals: 1, points: null, revision }],
      });
    let reads = 0;
    let finishRefresh!: (response: Response) => void;
    const submitted: unknown[] = [];
    vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
      if (path === sessionPath)
        return Response.json({ authenticated: true, player, csrfToken: "token" });
      if (path === apiPath) return Response.json(editableRounds());
      if (options?.method === "POST") {
        const { predictions } = JSON.parse(String(options.body));
        submitted.push(...predictions);
        const saved = predictions.map((pick: object) => ({ ...pick, revision: newRevision }));
        return Response.json({ serverNow, saved, rejected: [] });
      }
      reads++;
      if (reads === 1) return stored(1, originalRevision);
      if (reads > 2) return stored(2, newRevision);
      if (refresh === "failed") return new Response(null, { status: 503 });
      return new Promise<Response>((resolve) => (finishRefresh = resolve));
    });
    render(<PublishedPredictionsPage seasonCode={season.code} />);
    const goals = await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
    fireEvent.change(goals, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));
    await waitFor(() => expect(reads).toBe(2));
    if (refresh === "failed") await screen.findByText("Nie udało się odświeżyć Twoich typów.");

    const save = screen.getByRole("button", { name: "Zapisz typy (1)" });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await screen.findByText("Zapisano teraz: 1.");
    await waitFor(() => expect(reads).toBe(3));
    if (refresh === "pending") await act(async () => finishRefresh(stored(1, originalRevision)));

    expect(submitted).toEqual([
      expect.objectContaining({ homeGoals: 2, expectedRevision: originalRevision }),
    ]);
    expect(screen.getByRole("textbox", { name: /^Gole: Bayern/ })).toHaveValue("2");
    expect(screen.getByText("Typ zapisany")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  },
);

it("keeps withdrawals waiting for a confirmed refresh", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  let reads = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(editableRounds());
    if (reads++) return new Response(null, { status: 503 });
    const saved = { matchId: bayern.id, homeGoals: 1, awayGoals: 1, points: null };
    return Response.json({ serverNow, predictions: [{ ...saved, revision: originalRevision }] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  expect(await screen.findByRole("button", { name: "Wycofaj typ" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));
  await screen.findByText("Nie udało się odświeżyć Twoich typów.");
  expect(screen.getByRole("button", { name: "Wycofaj typ" })).toBeDisabled();
});

it("closes a withdrawal question when the page is hidden", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(editableRounds());
    const saved = { matchId: bayern.id, homeGoals: 1, awayGoals: 1, points: null };
    return Response.json({ serverNow, predictions: [{ ...saved, revision: originalRevision }] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  fireEvent.click(await screen.findByRole("button", { name: "Wycofaj typ" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Zapisany wynik 1 : 1");

  hidden.mockReturnValue(true);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps the hidden editor in place while the session is checked on return", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let confirmSession!: () => void;
  let sessions = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    const session = () => Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === sessionPath) {
      if (sessions++ === 0) return session();
      return new Promise<Response>((resolve) => (confirmSession = () => resolve(session())));
    }
    if (path === apiPath) return Response.json(editableRounds());
    return Response.json({ serverNow, predictions: [] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const goals = await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  fireEvent.change(goals, { target: { value: "2" } });
  for (const away of [true, false]) {
    hidden.mockReturnValue(away);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  }
  expect(goals).toBeInTheDocument();
  expect(goals).not.toBeVisible();
  expect(goals.closest("form")).toHaveAttribute("inert");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByText("Wynik meczu")).toBeNull();

  await act(async () => confirmSession());
  expect(screen.getByRole("textbox", { name: /^Gole: Bayern/ })).toBe(goals);
  expect(goals).toBeVisible();
  expect(goals).toHaveValue("2");
});

it("quietly checks the session until the server answers, then returns to the editor", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let online = true;
  let sessions = 0;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === apiPath) return Response.json(editableRounds());
    if (options?.method === "POST") online = false;
    if (path === sessionPath) sessions++;
    if (!online) throw new TypeError("Connection refused");
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    return Response.json({ serverNow, predictions: [] });
  });
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  const show = async (visible: boolean) => {
    hidden.mockReturnValue(!visible);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  };
  const view = render(<PublishedPredictionsPage seasonCode={season.code} />);
  await wait(1);
  // Nothing is asked while the session is known.
  await wait(60_000);
  expect(sessions).toBe(1);
  for (const name of [/^Gole: Bayern/, /^Gole: Inter, mecz Bayern/])
    fireEvent.change(screen.getByRole("textbox", { name }), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  await wait(1);
  expect(screen.getByRole("alert")).toHaveTextContent("Brak połączenia z serwerem.");
  expect(sessions).toBe(2);

  // A check without an answer changes nothing on the page.
  const alert = screen.getByRole("alert");
  const refresh = screen.getByRole("button", { name: "Odśwież" });
  refresh.focus();
  await wait(20_000);
  expect(sessions).toBe(3);
  expect(screen.getByRole("alert")).toBe(alert);
  expect(refresh).toHaveFocus();

  await show(false);
  await wait(60_000);
  expect(sessions).toBe(3);
  await show(true);
  expect(sessions).toBe(4);
  await wait(20_000);
  expect(sessions).toBe(5);

  online = true;
  await wait(20_000);
  expect(sessions).toBe(6);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("textbox", { name: /^Gole: Bayern/ })).toHaveValue("2");
  expect(screen.getByText(/Tej zmiany nie ma w zapisanych typach/)).toBeVisible();
  await wait(60_000);
  expect(sessions).toBe(6);

  online = false;
  await show(false);
  await show(true);
  expect(sessions).toBe(7);
  view.unmount();
  await wait(60_000);
  expect(sessions).toBe(7);
});

it("drops a quiet session check when the player retries first", async () => {
  vi.useFakeTimers();
  let online = false;
  const checks: AbortSignal[] = [];
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === apiPath) return Response.json(editableRounds());
    if (path !== sessionPath) return Response.json({ serverNow, predictions: [] });
    checks.push(options!.signal!);
    if (online) return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (checks.length === 1) throw new TypeError("Connection refused");
    return new Promise<Response>(() => {});
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  await act(async () => vi.advanceTimersByTimeAsync(1));
  await act(async () => vi.advanceTimersByTimeAsync(20_000));
  expect(checks).toHaveLength(2);
  expect(checks[1].aborted).toBe(false);

  online = true;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" })));
  expect(checks[1].aborted).toBe(true);
  expect(screen.getByRole("textbox", { name: /^Gole: Bayern/ })).toBeVisible();
  expect(checks).toHaveLength(3);
});

it("does not mention unsaved scores when the connection drops without any edits", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let offline = false;
  vi.stubGlobal("fetch", async (path: string) => {
    if (offline) throw new TypeError("Offline");
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(editableRounds());
    return Response.json({ serverNow, predictions: [] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  offline = true;
  for (const away of [true, false]) {
    hidden.mockReturnValue(away);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  }
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Nie udało się sprawdzić sesji");
  expect(alert).not.toHaveTextContent("Wpisane wyniki");
});

it("selects a filled score on focus or tap so the next digit replaces it", async () => {
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(editableRounds());
    return Response.json({ serverNow, predictions: [] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const goals = await screen.findByRole<HTMLInputElement>("textbox", { name: /^Gole: Bayern/ });
  fireEvent.change(goals, { target: { value: "2" } });
  for (const enter of [() => goals.focus(), () => fireEvent.click(goals)]) {
    goals.setSelectionRange(1, 1);
    enter();
    expect([goals.selectionStart, goals.selectionEnd]).toEqual([0, 1]);
  }
  // WebKit moves the caret once more after the click handlers.
  goals.setSelectionRange(1, 1);
  await waitFor(() => expect([goals.selectionStart, goals.selectionEnd]).toEqual([0, 1]));
  fireEvent.click(goals);
  goals.setSelectionRange(1, 1);
  fireEvent.keyDown(goals, { key: "2" });
  expect([goals.selectionStart, goals.selectionEnd]).toEqual([0, 1]);
  // The replacement digit may equal the previous score. Typing 20 must not replace the 2 again.
  goals.setSelectionRange(1, 1);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect([goals.selectionStart, goals.selectionEnd]).toEqual([1, 1]);
});

it.each([
  ["Semi-finals", true],
  ["League Stage - 6", false],
])("states the 90-minute rule beside open knockout picks (%s)", async (stage, shown) => {
  const rounds = editableRounds();
  for (const match of rounds.rounds[1].matches) match.tournamentRound = stage;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(rounds);
    return Response.json({ serverNow, predictions: [] });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  const rule = screen.queryByText(/Typujesz wynik po 90 minutach/);
  if (shown) expect(rule).toHaveTextContent("Dogrywka i karne się nie liczą");
  else expect(rule).toBeNull();
});

it("confirms only matching scores from a batch and keeps the remaining change editable", async () => {
  const rounds = editableRounds();
  const [first, second] = rounds.rounds[1].matches;
  let writes = 0;
  let readFailed = false;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(rounds);
    if (options?.method === "POST") {
      writes++;
      throw new TypeError("Connection lost");
    }
    if (writes && !readFailed) {
      readFailed = true;
      throw new TypeError("Offline during reconciliation");
    }
    return Response.json({
      serverNow,
      predictions: [first, second].map((match) => ({
        matchId: match.id,
        homeGoals: writes && match === first ? 2 : 1,
        awayGoals: 1,
        points: null,
        revision: writes && match === first ? newRevision : originalRevision,
      })),
    });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  for (const name of [/Gole: Bayern/, /Gole: Barcelona/]) {
    fireEvent.change(await screen.findByRole("textbox", { name }), { target: { value: "2" } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (2)" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("pobrać Twoich typów");
  act(() => window.dispatchEvent(new Event("online")));
  expect(await screen.findByText(/Potwierdzono 1 z 2/)).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: /Gole: Barcelona/ })).toHaveValue("2");
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toBeEnabled();
  expect(writes).toBe(1);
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

it("checks the stored scores when a save exceeds its time limit", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  const timeLimit = new AbortController();
  let reads = 0;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path !== predictionsPath) return Response.json(editableRounds());
    if (options?.method === "POST") {
      return new Promise<Response>((_, reject) => {
        options.signal?.addEventListener("abort", () => reject(options.signal?.reason));
      });
    }
    reads++;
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
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  const goals = await screen.findByRole("textbox", { name: /Gole: Bayern/ });
  fireEvent.change(goals, { target: { value: "3" } });
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(timeLimit.signal);
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(timeout).toHaveBeenCalledOnce();
  expect(reads).toBe(1);
  timeLimit.abort();

  await waitFor(() => expect(reads).toBe(2));
  expect(await screen.findByRole("button", { name: "Zapisz typy (1)" })).toBeEnabled();
  expect(screen.getByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue("3");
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
  expect(await screen.findByText("Typ wycofany. Gotowe do zapisania: 1.")).toBeInTheDocument();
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

  fireEvent.click(screen.getByRole("button", { name: "Do potwierdzenia: 1" }));
  const confirm = screen.getByRole("button", { name: "Potwierdź swój szkic" });
  expect(confirm).toHaveFocus();
  fireEvent.click(confirm);
  expect(screen.queryByRole("button", { name: "Do potwierdzenia: 1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(await screen.findByText("Zapisano teraz: 1.")).toBeInTheDocument();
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
  const rounds = editableRounds();
  const [bayern] = rounds.rounds[1].matches;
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
      if (path === withdrawalPath(bayern.id)) {
        bayern.status.state = MatchState.Postponed;
        return Response.json({ status: "LOCKED", serverNow });
      }
      return Response.json(rounds);
    }),
  );
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  fireEvent.click(await screen.findByRole("button", { name: "Wycofaj typ" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Wycofaj typ" }));
  expect(await screen.findByText("Przełożony")).toBeInTheDocument();
  expect(await screen.findByText(/Nie wycofano typu/)).toBeInTheDocument();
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

it("rechecks the session when a second tab switches players before the round read", async () => {
  const next = { ...player, id: "60000000-0000-0000-0000-000000000002" };
  const expectedPlayers: (string | null)[] = [];
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === sessionPath)
      return Response.json({
        authenticated: true,
        player: expectedPlayers.length === 0 ? player : next,
        csrfToken: "token",
      });
    if (path === apiPath) return Response.json(editableRounds());
    expectedPlayers.push(new Headers(options?.headers).get("X-Expected-Player"));
    if (expectedPlayers.length === 1) return new Response(null, { status: 409 });
    return Response.json({ predictions: [], serverNow });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  expect(await screen.findByRole("textbox", { name: /Gole: Bayern/ })).toHaveValue("");
  expect(expectedPlayers).toEqual([player.id, next.id]);
});

it("finishes a save after a server restart without a second tap", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  const tokens: (string | null)[] = [];
  let finishSave!: (response: Response) => void;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === sessionPath)
      return Response.json({
        authenticated: true,
        player,
        csrfToken: tokens.length ? "renewed" : "original",
      });
    if (path === apiPath) return Response.json(editableRounds());
    if (options?.method !== "POST") return Response.json({ predictions: [], serverNow });
    tokens.push(new Headers(options.headers).get("X-CSRF-TOKEN"));
    if (tokens.length === 1) return new Response(null, { status: 403 });
    return new Promise<Response>((resolve) => (finishSave = resolve));
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  const home = await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  fireEvent.change(home, { target: { value: "2" } });
  fireEvent.change(screen.getByRole("textbox", { name: /^Gole: Inter, mecz Bayern/ }), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));

  await waitFor(() => expect(tokens).toEqual(["original", "renewed"]));
  // It looks like any other save: the scores stay on the page and can still be corrected.
  expect(screen.getByText("Zapisuję typy…")).toBeVisible();
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toBeDisabled();
  expect(home).toBeVisible();
  fireEvent.change(home, { target: { value: "3" } });

  await act(async () =>
    finishSave(
      Response.json({
        saved: [{ matchId: bayern.id, homeGoals: 2, awayGoals: 1, revision: newRevision }],
        rejected: [],
        serverNow,
      }),
    ),
  );
  expect(screen.getByText("Zapisano teraz: 1. Gotowe do zapisania: 1.")).toBeVisible();
  expect(home).toHaveValue("3");
  expect(screen.queryByText(/Sesja wymagała odświeżenia/)).toBeNull();
});

it("keeps the draft and waits for the player when a repeated save is refused too", async () => {
  const [bayern] = editableRounds().rounds[1].matches;
  const tokens: (string | null)[] = [];
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (path === sessionPath)
      return Response.json({
        authenticated: true,
        player,
        csrfToken: ["original", "renewed", "latest"][tokens.length],
      });
    if (path === apiPath) return Response.json(editableRounds());
    if (options?.method !== "POST") return Response.json({ predictions: [], serverNow });
    tokens.push(new Headers(options.headers).get("X-CSRF-TOKEN"));
    if (tokens.length <= 2) return new Response(null, { status: 403 });
    return Response.json({
      saved: [{ matchId: bayern.id, homeGoals: 2, awayGoals: 1, revision: newRevision }],
      rejected: [],
      serverNow,
    });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  await screen.findByRole("textbox", { name: /^Gole: Bayern/ });
  const goals = () =>
    within(screen.getByRole("article", { name: "Bayern — Inter" })).getAllByRole("textbox");
  fireEvent.change(goals()[0], { target: { value: "2" } });
  fireEvent.change(goals()[1], { target: { value: "1" } });
  const save = () => screen.getByRole("button", { name: "Zapisz typy (1)" });
  fireEvent.click(save());

  await screen.findByText(/Sesja wymagała odświeżenia/);
  await waitFor(() => expect(save()).toBeEnabled());
  expect(tokens).toEqual(["original", "renewed"]);
  expect(goals()[0]).toHaveValue("2");
  expect(goals()[1]).toHaveValue("1");
  fireEvent.click(save());
  await waitFor(() => expect(screen.getByRole("button", { name: "Zapisz typy" })).toBeDisabled());
  expect(tokens).toEqual(["original", "renewed", "latest"]);
});

it("stops automatic session checks after a repeated authorization failure", async () => {
  let reads = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath)
      return Response.json({ authenticated: true, player, csrfToken: "token" });
    if (path === apiPath) return Response.json(editableRounds());
    reads++;
    return new Response(null, { status: 401 });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("pobrać Twoich typów");
  expect(reads).toBe(2);
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
});

it("does not renew the session at kickoff in a hidden tab and checks it on resume", async () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const requests: string[] = [];
  let signedIn = true;
  vi.stubGlobal("fetch", async (path: string) => {
    requests.push(path);
    if (path === sessionPath)
      return Response.json({
        authenticated: signedIn,
        player: signedIn ? player : null,
        csrfToken: "csrf",
      });
    if (path === apiPath) return Response.json(editableRounds());
    return Response.json({ predictions: [], serverNow: "2025-04-29T18:59:59Z" });
  });
  await act(async () => render(<PublishedPredictionsPage seasonCode={season.code} />));
  const home = screen.getByRole("textbox", { name: /Gole: Bayern/ });
  fireEvent.change(home, { target: { value: "2" } });
  requests.length = 0;
  hidden.mockReturnValue(true);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  await act(async () => vi.advanceTimersByTimeAsync(2_000));
  expect(requests).toEqual([]);
  signedIn = false;
  hidden.mockReturnValue(false);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(requests).toEqual([sessionPath, apiPath]);
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
  expect(screen.getByText(/Sesja zakończona/)).toBeInTheDocument();
  hidden.mockReturnValue(true);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  hidden.mockReturnValue(false);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  expect(screen.queryByRole("textbox", { name: /Gole: Bayern/ })).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("Sesja zakończona");
  expect(screen.getByRole("alert")).toHaveTextContent("Wpisane wyniki są nadal na tym urządzeniu.");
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

it("names the score that counts while a match is in extra time", async () => {
  const rounds = publishedRounds();
  const [bayern, barcelona] = rounds.rounds[1].matches;
  bayern.status = {
    ...bayern.status,
    state: MatchState.Live,
    finishType: null,
    elapsedMinutes: 105,
  };
  bayern.scores.regulationTime = { home: 1, away: 1 };
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === sessionPath) {
      return Response.json({ authenticated: true, player, csrfToken: "player-csrf" });
    }
    if (path !== predictionsPath) return Response.json(rounds);
    const pick = { homeGoals: 2, awayGoals: 1, points: null, revision: originalRevision };
    return Response.json({
      predictions: [{ ...pick, matchId: bayern.id, provisionalPoints: 4 }],
      serverNow: "2025-04-29T21:20:00Z",
    });
  });
  render(<PublishedPredictionsPage seasonCode={season.code} />);

  expect(await screen.findByText("4 pkt na żywo")).toBeVisible();
  const card = within(screen.getByRole("article", { name: "Bayern — Inter" }));
  expect(card.getByText("Punkty liczymy za wynik po 90 minutach: 1 : 1.")).toBeVisible();
  const other = within(screen.getByRole("article", { name: `${barcelona.homeTeam.name} — Inter` }));
  expect(other.queryByText(/Punkty liczymy/)).toBeNull();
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
