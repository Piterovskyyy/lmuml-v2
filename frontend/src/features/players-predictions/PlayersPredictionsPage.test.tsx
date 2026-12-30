import { chooseOption } from "@/test/choose-option";
import { mockWebSocket } from "@/test/mock-web-socket";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import { matchdayRefreshIntervalMs } from "@/features/matches/model/use-matchday-refresh";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import { AppPage, duelHash } from "@/lib/player-routes";
import type { PlayersPredictions } from "./api/players-predictions";
import { PlayersPredictionsPage } from "./PlayersPredictionsPage";

const seasonCode = "demo-2026";
const roundsEndpoint = `/api/v1/seasons/${seasonCode}/betting-rounds`;
const roundId = "50000000-0000-4000-8000-000000000003";
const previousRoundId = "50000000-0000-4000-8000-000000000002";
const matchId = (number: number) => `60000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const playerId = "70000000-0000-4000-8000-000000000001";
const serverNow = "2030-01-10T20:00:00Z";
const endpoint = (id: string) => `/api/v1/player/betting-rounds/${id}/players-predictions`;

function match(
  number: number,
  state = MatchState.Finished,
  kickoffAt: string | null = "2030-01-09T20:00:00Z",
): FootballMatch {
  const score = state === MatchState.Finished ? { home: 2, away: 1 } : { home: null, away: null };
  return {
    id: matchId(number),
    tournamentRound: "League Stage - 3",
    kickoffAt,
    status: {
      state,
      finishType: state === MatchState.Finished ? FinishType.RegulationTime : null,
      elapsedMinutes: null,
      extraMinutes: null,
    },
    homeTeam: {
      id: "80000000-0000-4000-8000-000000000001",
      name: `Gospodarze ${number}`,
      logoUrl: null,
    },
    awayTeam: {
      id: "80000000-0000-4000-8000-000000000002",
      name: `Goście ${number}`,
      logoUrl: null,
    },
    scores: {
      total: score,
      regulationTime: score,
      halfTime: { home: 1, away: 0 },
      extraTime: { home: null, away: null },
      penalties: { home: null, away: null },
    },
    homeWinner: null,
    awayWinner: null,
  };
}

const matches = [
  match(1),
  match(2, MatchState.Live),
  match(3, MatchState.Scheduled, "2030-01-11T20:00:00Z"),
  match(4, MatchState.Postponed),
  match(5, MatchState.Cancelled),
  match(6, MatchState.TimeUnconfirmed),
  match(7, MatchState.Unknown),
  match(8, MatchState.Scheduled),
  match(9, MatchState.Scheduled, null),
];
const rounds: PublishedRounds = {
  season: {
    id: "90000000-0000-4000-8000-000000000001",
    code: seasonCode,
    name: "Sezon demonstracyjny",
    startYear: 2026,
  },
  competition: {
    id: "90000000-0000-4000-8000-000000000002",
    code: "demo",
    name: "Liga demonstracyjna",
    logoUrl: null,
  },
  rounds: [
    {
      id: roundId,
      number: 3,
      name: "Runda 3",
      publishedAt: "2029-12-01T12:00:00Z",
      awaitingFinal: false,
      matches,
    },
    {
      id: previousRoundId,
      number: 2,
      name: "Runda 2",
      publishedAt: "2029-11-01T12:00:00Z",
      awaitingFinal: false,
      matches: [match(10)],
    },
  ],
};
const predictions: PlayersPredictions = {
  roundId,
  serverNow,
  players: [
    {
      id: playerId,
      displayName: "Żółw z trybun",
      isCurrentPlayer: true,
      predictions: [
        { matchId: matchId(1), homeGoals: 2, awayGoals: 1, points: 9 },
        { matchId: matchId(2), homeGoals: 0, awayGoals: 0, points: null },
      ],
    },
    {
      id: "70000000-0000-4000-8000-000000000002",
      displayName: "Bartek",
      isCurrentPlayer: false,
      predictions: [
        { matchId: matchId(1), homeGoals: 0, awayGoals: 3, points: -3 },
        { matchId: matchId(2), homeGoals: 0, awayGoals: 2, points: 0 },
      ],
    },
  ],
};

function installFetch(
  read: (path: string) => Promise<Response> = async () => Response.json(predictions),
) {
  const fetchMock = vi.fn(async (path: string) =>
    path === roundsEndpoint ? Response.json(rounds) : read(path),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("shows per-match picks and points, hidden future picks and the current player", async () => {
  installFetch();
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  const player = await screen.findByRole("button", { name: /Żółw z trybun/ });
  expect(within(player).getByText("Ty")).toBeInTheDocument();
  expect(within(player).getByText("9 pkt")).toBeInTheDocument();
  expect(within(player).getByText("Ujawnione typy: 2 · Rozliczone: 1")).toBeInTheDocument();
  fireEvent.click(player);
  expect(player).toHaveAttribute("aria-expanded", "true");
  const first = screen.getByRole("article", { name: "Gospodarze 1 — Goście 1" });
  expect(within(first).getAllByText("2 : 1")).toHaveLength(2);
  expect(within(first).getByText("9")).toBeInTheDocument();
  expect(within(first).queryByText("+9")).not.toBeInTheDocument();
  expect(
    within(screen.getByRole("article", { name: "Gospodarze 2 — Goście 2" })).getByText(
      "Oczekuje na rozliczenie",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText(/Za odwołany mecz nie przyznajemy punktów/)).toBeInTheDocument();
  for (const number of [3, 4, 6, 7, 9]) {
    const hidden = screen.getByRole("article", { name: `Gospodarze ${number} — Goście ${number}` });
    expect(within(hidden).getByText("Typy dostępne po rozpoczęciu meczu")).toBeInTheDocument();
    expect(within(hidden).queryByText("Brak typu")).not.toBeInTheDocument();
  }
  expect(
    within(screen.getByRole("article", { name: "Gospodarze 8 — Goście 8" })).getByText("Brak typu"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Bartek/ }));
  expect(screen.getByText("-3 pkt")).toBeInTheDocument();
  expect(screen.getByText("0")).toBeInTheDocument();
  expect(player).toHaveAttribute("aria-expanded", "false");
});

it("searches names without Polish diacritics and provides an empty search result", async () => {
  installFetch();
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  const search = await screen.findByRole("searchbox", { name: "Szukaj gracza" });
  fireEvent.change(search, { target: { value: "  ZOLW  " } });
  expect(screen.getByRole("button", { name: /Żółw z trybun/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Bartek/ })).not.toBeInTheDocument();
  fireEvent.change(search, { target: { value: "nieistniejący gracz" } });
  expect(screen.getByText("Nie znaleziono gracza o tej nazwie.")).toBeInTheDocument();
});

it("compares revealed picks by match without applying the player filter or fetching again", async () => {
  const response = structuredClone(predictions);
  response.players.push(
    {
      id: "70000000-0000-4000-8000-000000000003",
      displayName: "Celina",
      isCurrentPlayer: false,
      predictions: [{ matchId: matchId(1), homeGoals: 1, awayGoals: 1, points: 4 }],
    },
    {
      id: "70000000-0000-4000-8000-000000000004",
      displayName: "Damian",
      isCurrentPlayer: false,
      predictions: [{ matchId: matchId(1), homeGoals: 3, awayGoals: 1, points: 9 }],
    },
  );
  // Older data may still contain a match whose kickoff has moved or lost confirmation.
  for (const number of [3, 4]) {
    response.players[0].predictions.push({
      matchId: matchId(number),
      homeGoals: 3,
      awayGoals: 0,
      points: null,
    });
  }

  const fetchMock = installFetch(async () => Response.json(response));
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  const search = await screen.findByRole("searchbox", { name: "Szukaj gracza" });
  fireEvent.change(search, { target: { value: "zolw" } });
  const reads = fetchMock.mock.calls.length;
  const distribution = screen.getByRole("button", { name: "Rozkład typów" });
  fireEvent.click(distribution);
  expect(distribution).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(reads);

  const firstMatch = within(screen.getByRole("article", { name: "Gospodarze 1 — Goście 1" }));
  expect(firstMatch.getByText("50%")).toBeInTheDocument();
  expect(firstMatch.getAllByText("25%")).toHaveLength(2);
  const liveMatch = within(screen.getByRole("article", { name: "Gospodarze 2 — Goście 2" }));
  expect(liveMatch.getAllByText("50%")).toHaveLength(2);
  expect(liveMatch.getByText("0%")).toBeInTheDocument();

  for (const number of [3, 4]) {
    const match = within(
      screen.getByRole("article", { name: "Gospodarze " + number + " — Goście " + number }),
    );
    expect(match.queryByText(/\d+%/)).not.toBeInTheDocument();
    expect(match.getByText("Typy dostępne po rozpoczęciu meczu")).toBeInTheDocument();
  }
  expect(screen.getAllByText("Brak ujawnionych typów na ten mecz.")).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Według gracza" }));
  expect(screen.getByRole("searchbox", { name: "Szukaj gracza" })).toHaveValue("zolw");
  expect(screen.queryByRole("button", { name: /Bartek/ })).not.toBeInTheDocument();
});

it("opens the model comparison using forecasts and picks already loaded for the round", async () => {
  const season = structuredClone(rounds);
  season.rounds[0].modelForecasts = [
    { matchId: matchId(1), capturedAt: "2030-01-09T10:00:00Z", home: 25, draw: 25, away: 50 },
  ];
  const picks = structuredClone(predictions);
  picks.players[1].predictions[0] = {
    matchId: matchId(1),
    homeGoals: 2,
    awayGoals: 0,
    points: 9,
  };
  const fetchMock = vi.fn(async (path: string) =>
    Response.json(path === roundsEndpoint ? season : picks),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);

  const tab = await screen.findByRole("button", { name: "Gracze kontra model" });
  fireEvent.click(tab);
  expect(tab).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("region", { name: "Trafione rozstrzygnięcia" })).toBeVisible();
  expect(screen.getByRole("article", { name: "Gospodarze 1 — Goście 1" })).toBeVisible();
  expect(
    screen.queryByRole("article", { name: "Gospodarze 2 — Goście 2" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([roundsEndpoint, endpoint(roundId)]);
});

it("opens a personal model comparison and changes its common sample when selecting another player", async () => {
  const href = `/#typy-graczy?round=${roundId}&view=model-comparison&scope=mine`;
  window.history.replaceState(null, "", href);
  const season = structuredClone(rounds);
  season.rounds[0].matches[1] = match(2);
  season.rounds[0].modelForecasts = [
    { matchId: matchId(1), capturedAt: "2030-01-09T10:00:00Z", home: 50, draw: 25, away: 25 },
    { matchId: matchId(2), capturedAt: "2030-01-09T10:00:00Z", home: 25, draw: 25, away: 50 },
  ];
  const picks = structuredClone(predictions);
  picks.players[0].predictions = [{ matchId: matchId(1), homeGoals: 1, awayGoals: 0, points: 8 }];
  picks.players[1].predictions = [
    { matchId: matchId(1), homeGoals: 1, awayGoals: 1, points: 4 },
    { matchId: matchId(2), homeGoals: 2, awayGoals: 0, points: 9 },
  ];
  const fetchMock = vi.fn(async (path: string) =>
    Response.json(path === roundsEndpoint ? season : picks),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);

  const selector = await screen.findByRole("combobox", { name: "Czyje typy porównać?" });
  const summary = within(screen.getByRole("region", { name: "Trafione rozstrzygnięcia" }));
  expect(selector).toHaveValue(playerId);
  expect(summary.getByText("Ty")).toBeVisible();
  expect(summary.getAllByText("1 / 1")).toHaveLength(2);
  const firstMatch = within(screen.getByRole("article", { name: "Gospodarze 1 — Goście 1" }));
  expect(firstMatch.getByText("Twój typ")).toBeVisible();
  expect(firstMatch.getByText("1 : 0")).toBeVisible();
  expect(
    within(screen.getByRole("article", { name: "Gospodarze 2 — Goście 2" })).getByText("Brak typu"),
  ).toBeVisible();

  chooseOption(selector, "Bartek");
  expect(summary.getByText("Bartek")).toBeVisible();
  expect(summary.getAllByText("1 / 2")).toHaveLength(2);
  expect(firstMatch.getByText("1 : 1")).toBeVisible();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([roundsEndpoint, endpoint(roundId)]);
});

describe("the round shown first", () => {
  const nextRoundId = "50000000-0000-4000-8000-000000000004";
  const nextRound = (...nextMatches: FootballMatch[]) => ({
    ...rounds.rounds[0],
    id: nextRoundId,
    number: 4,
    name: "Runda 4",
    matches: nextMatches,
  });
  const upcoming = match(20, MatchState.Scheduled, "2030-01-16T20:00:00Z");

  async function openAt(now: string, hash: string, published: PublishedRounds["rounds"]) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    window.history.replaceState(null, "", `/${hash}`);
    vi.stubGlobal("fetch", async (path: string) =>
      Response.json(
        path === roundsEndpoint
          ? { ...rounds, rounds: published }
          : { ...predictions, roundId: path.split("/").at(-2) },
      ),
    );
    const page = hash.startsWith("#pojedynek") ? AppPage.PlayerDuel : AppPage.PlayerPredictions;
    render(<PlayersPredictionsPage seasonCode={seasonCode} page={page} />);
    return screen.findByRole("combobox", { name: "Wybierz rundę" });
  }

  it.each([
    "#typy-graczy",
    "#typy-graczy?view=matches",
    "#typy-graczy?view=model-comparison",
    "#pojedynek",
  ])("is the newest one with a started match in %s", async (hash) => {
    const next = nextRound(upcoming);
    expect(await openAt(serverNow, hash, [next, ...rounds.rounds])).toHaveValue(roundId);
  });

  it("ignores postponed and cancelled matches whose old kickoff has passed", async () => {
    const next = nextRound(
      match(21, MatchState.Postponed),
      match(22, MatchState.Cancelled),
      match(23, MatchState.TimeUnconfirmed),
      upcoming,
    );
    expect(await openAt(serverNow, "#typy-graczy", [next, ...rounds.rounds])).toHaveValue(roundId);
  });

  it("moves to the next round once its first match has started", async () => {
    const next = nextRound(match(21, MatchState.Live, serverNow), upcoming);
    const select = await openAt(serverNow, "#typy-graczy", [next, ...rounds.rounds]);
    expect(select).toHaveValue(nextRoundId);
  });

  it.each(["#typy-graczy", "#pojedynek"])(
    "changes at the first kickoff in %s while the page stays open, not at publication",
    async (hash) => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      vi.setSystemTime(new Date("2030-01-16T19:55:00Z"));
      window.history.replaceState(null, "", `/${hash}`);
      let published = rounds.rounds;
      vi.stubGlobal("fetch", async (path: string) =>
        Response.json(
          path === roundsEndpoint
            ? { ...rounds, rounds: published }
            : { ...predictions, roundId: path.split("/").at(-2) },
        ),
      );
      const page = hash === "#pojedynek" ? AppPage.PlayerDuel : AppPage.PlayerPredictions;
      await act(async () => {
        render(<PlayersPredictionsPage seasonCode={seasonCode} page={page} />);
      });
      const select = screen.getByRole("combobox", { name: "Wybierz rundę" });
      const later = {
        ...nextRound(match(30, MatchState.Scheduled, "2030-01-23T20:00:00Z")),
        id: "50000000-0000-4000-8000-000000000005",
        number: 5,
        name: "Runda 5",
      };
      published = [later, nextRound(upcoming), ...rounds.rounds];
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Odśwież" })));
      await act(async () => vi.advanceTimersByTimeAsync(4 * matchdayRefreshIntervalMs));
      expect(select).toHaveValue(roundId);

      await act(async () => vi.advanceTimersByTimeAsync(2 * matchdayRefreshIntervalMs));
      expect(select).toHaveValue(nextRoundId);
    },
  );

  it("stays the newest one before any match of the season", async () => {
    const published = [nextRound(upcoming), ...rounds.rounds];
    const select = await openAt("2029-12-20T12:00:00Z", "#typy-graczy", published);
    expect(select).toHaveValue(nextRoundId);
  });

  it.each(["#typy-graczy", "#pojedynek"])(
    "follows the round in the address in %s",
    async (hash) => {
      const published = [nextRound(upcoming), ...rounds.rounds];
      const select = await openAt(serverNow, `${hash}?round=${nextRoundId}`, published);
      expect(select).toHaveValue(nextRoundId);
    },
  );
});

it("loads the selected round and ignores a response from a superseded selection", async () => {
  let finishPrevious!: (response: Response) => void;
  const previousResponse = new Promise<Response>((resolve) => {
    finishPrevious = resolve;
  });
  const fetchMock = installFetch(async (path) =>
    path === endpoint(previousRoundId) ? previousResponse : Response.json(predictions),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  await screen.findByRole("button", { name: /Żółw z trybun/ });
  const select = screen.getByRole("combobox", { name: "Wybierz rundę" });
  chooseOption(select, /Runda 2/);
  expect(screen.queryByRole("button", { name: /Żółw z trybun/ })).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenLastCalledWith(
    endpoint(previousRoundId),
    expect.objectContaining({ cache: "no-store", credentials: "same-origin" }),
  );
  chooseOption(select, /Runda 3/);
  await screen.findByRole("button", { name: /Żółw z trybun/ });
  await act(async () => {
    finishPrevious(Response.json({ ...predictions, roundId: previousRoundId, players: [] }));
  });
  expect(select).toHaveValue(roundId);
  expect(screen.getByRole("button", { name: /Żółw z trybun/ })).toBeInTheDocument();
});

it("opens a linked duel round and compares two players using that round's data", async () => {
  window.history.replaceState(null, "", `/#pojedynek?round=${previousRoundId}`);
  const previous = {
    ...predictions,
    roundId: previousRoundId,
    players: predictions.players.map((player) => ({
      ...player,
      predictions: [{ ...player.predictions[0], matchId: matchId(10) }],
    })),
  };
  const fetchMock = installFetch(async (path) =>
    Response.json(path === endpoint(previousRoundId) ? previous : predictions),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} page={AppPage.PlayerDuel} />);

  const left = await screen.findByRole("combobox", { name: "Pierwszy gracz" });
  const right = screen.getByRole("combobox", { name: "Drugi gracz" });
  expect(left).toHaveValue(playerId);
  expect(right).toHaveValue(predictions.players[1].id);
  expect(screen.getByRole("heading", { name: /Gospodarze 10.*Goście 10/ })).toBeVisible();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    roundsEndpoint,
    endpoint(previousRoundId),
  ]);
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();

  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 3/);
  expect(window.location.hash).toBe(`#pojedynek?round=${roundId}`);
  expect(await screen.findByRole("heading", { name: /Gospodarze 1.*Goście 1/ })).toBeVisible();
  expect(
    screen.queryByRole("heading", { name: /Gospodarze 10.*Goście 10/ }),
  ).not.toBeInTheDocument();
});

it("opens a duel with the linked player and forgets the link after another choice", async () => {
  const rival = { ...predictions.players[1], id: matchId(100), displayName: "Celina" };
  window.history.replaceState(null, "", `/${duelHash(roundId, rival.id)}`);
  installFetch(async (path) =>
    Response.json({
      ...predictions,
      roundId: path === endpoint(previousRoundId) ? previousRoundId : roundId,
      players: [...predictions.players, rival],
    }),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} page={AppPage.PlayerDuel} />);

  let right = await screen.findByRole("combobox", { name: "Drugi gracz" });
  expect(screen.getByRole("combobox", { name: "Pierwszy gracz" })).toHaveValue(playerId);
  expect(right).toHaveValue(rival.id);

  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 2/);
  expect(window.location.hash).toBe(duelHash(previousRoundId, rival.id));
  expect(await screen.findByRole("combobox", { name: "Drugi gracz" })).toHaveValue(rival.id);
  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 3/);

  right = await screen.findByRole("combobox", { name: "Drugi gracz" });
  chooseOption(right, "Bartek");
  expect(right).toHaveValue(predictions.players[1].id);
  expect(window.location.hash).toBe(`#pojedynek?round=${roundId}`);
});

it("keeps the compared players when a signed-in player changes the round", async () => {
  const thirdId = "70000000-0000-4000-8000-000000000003";
  const response = structuredClone(predictions);
  response.players.push({
    id: thirdId,
    displayName: "Celina",
    isCurrentPlayer: false,
    predictions: [{ matchId: matchId(1), homeGoals: 1, awayGoals: 0, points: 9 }],
  });
  installFetch(async (path) =>
    Response.json({
      ...response,
      roundId: path === endpoint(previousRoundId) ? previousRoundId : roundId,
    }),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} page={AppPage.PlayerDuel} />);

  chooseOption(await screen.findByRole("combobox", { name: "Drugi gracz" }), "Celina");
  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 2/);
  expect(await screen.findByRole("combobox", { name: "Drugi gracz" })).toHaveValue(thirdId);
  expect(screen.getByRole("combobox", { name: "Pierwszy gracz" })).toHaveValue(playerId);
});

it("keeps the open match when its date moves to another day", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const [first, ...others] = matches;
  let shown = [first, ...others];
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(
      path === roundsEndpoint
        ? { ...rounds, rounds: [{ ...rounds.rounds[0], matches: shown }] }
        : predictions,
    ),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
  fireEvent.click(screen.getByRole("button", { name: "Szczegóły: Gospodarze 1 — Goście 1" }));
  const dialog = await screen.findByRole("dialog", { name: "Gospodarze 1 — Goście 1" });

  shown = [{ ...first, kickoffAt: "2030-01-20T20:00:00Z" }, ...others];
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await waitFor(() => expect(dialog).toHaveTextContent("20 stycznia 2030"));
  expect(screen.getByRole("dialog")).toBe(dialog);

  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByRole("heading", { name: /20 stycznia 2030/ })).toBeVisible();
});

it.each(["#typy-graczy", "#pojedynek"])(
  "names the score that counts in extra time in %s",
  async (hash) => {
    const live = match(2, MatchState.Live);
    live.status.elapsedMinutes = 105;
    live.scores.regulationTime = { home: 1, away: 1 };
    live.scores.total = { home: 2, away: 1 };
    const [round] = rounds.rounds;
    vi.stubGlobal("fetch", async (path: string) =>
      Response.json(
        path === roundsEndpoint
          ? { ...rounds, rounds: [{ ...round, matches: [match(1), live] }] }
          : predictions,
      ),
    );
    window.history.replaceState(null, "", `/${hash}`);
    const duel = hash === "#pojedynek";
    render(
      <PlayersPredictionsPage
        seasonCode={seasonCode}
        page={duel ? AppPage.PlayerDuel : AppPage.PlayerPredictions}
      />,
    );
    if (!duel) fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
    expect(await screen.findByText("Punkty liczymy za wynik po 90 minutach: 1 : 1.")).toBeVisible();
  },
);

it("remembers a group across rounds and remounts without putting names in storage", async () => {
  const group = [
    ...predictions.players,
    {
      ...predictions.players[1],
      id: matchId(100),
      displayName: "Celina",
    },
  ];
  installFetch(async (path) => {
    const previous = path === endpoint(previousRoundId);
    return Response.json({
      ...predictions,
      players: previous
        ? group.map((player) => ({
            ...player,
            predictions: [{ ...player.predictions[0], matchId: matchId(10) }],
          }))
        : group,
      roundId: previous ? previousRoundId : roundId,
    });
  });
  const duel = <PlayersPredictionsPage seasonCode={seasonCode} page={AppPage.PlayerDuel} />;
  const view = render(duel);
  chooseOption(await screen.findByRole("combobox", { name: "Dodaj gracza" }), "Celina");
  chooseOption(screen.getByRole("combobox", { name: "Wybierz rundę" }), /Runda 2/);
  await screen.findByRole("heading", { name: /Gospodarze 10.*Goście 10/ });
  const groupList = () => screen.findByRole("list", { name: "Wybrani gracze" });
  expect(await groupList()).toHaveTextContent("Celina");
  view.unmount();
  render(duel);
  expect(await groupList()).toHaveTextContent("Celina");
  expect(JSON.stringify(sessionStorage)).not.toContain("Celina");
});

it("compares four distinct players, shows tied leaders and returns to a duel after removing players", async () => {
  const thirdId = "70000000-0000-4000-8000-000000000003";
  const fourthId = "70000000-0000-4000-8000-000000000004";
  const response = structuredClone(predictions);
  response.players.push(
    {
      id: thirdId,
      displayName: "Celina",
      isCurrentPlayer: false,
      predictions: [{ matchId: matchId(1), homeGoals: 1, awayGoals: 0, points: 9 }],
    },
    {
      id: fourthId,
      displayName: "Daniel",
      isCurrentPlayer: false,
      predictions: [
        { matchId: matchId(2), homeGoals: 1, awayGoals: 0, points: null, provisionalPoints: 5 },
      ],
    },
  );
  const fetchMock = installFetch(async () => Response.json(response));
  render(<PlayersPredictionsPage seasonCode={seasonCode} page={AppPage.PlayerDuel} />);

  const addPlayer = await screen.findByRole("combobox", { name: "Dodaj gracza" });
  fireEvent.click(addPlayer);
  expect(screen.queryByRole("option", { name: "Bartek" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("option", { name: "Celina" }));
  const players = screen.getByRole("list", { name: "Wybrani gracze" });
  expect(within(players).getAllByRole("listitem")).toHaveLength(3);
  chooseOption(addPlayer, "Daniel");
  expect(within(players).getAllByRole("listitem")).toHaveLength(4);
  expect(within(players).getByRole("button", { name: "Usuń z porównania Daniel" })).toHaveFocus();
  expect(addPlayer).toBeDisabled();
  expect(screen.getByRole("heading", { name: "Wyniki porównania" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Remis na prowadzeniu Żółw z trybun i Celina",
  );
  expect(screen.getByText("12 pkt")).toBeVisible();
  expect(screen.getByText("5 pkt", { selector: "strong" })).toHaveTextContent("5 pkt na żywo");
  expect(screen.getAllByText("Brak typu")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "Usuń z porównania Celina" }));
  expect(within(players).getByRole("button", { name: "Usuń z porównania Daniel" })).toHaveFocus();
  expect(addPlayer).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Usuń z porównania Żółw z trybun" }));
  expect(screen.getByRole("combobox", { name: "Pierwszy gracz" })).toHaveValue(
    predictions.players[1].id,
  );
  expect(screen.getByRole("heading", { name: "Wynik pojedynku" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Usuń z porównania/ })).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("reveals picks during a match without a manual refresh", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2030-01-11T20:00:00Z"));
  const beforeKickoff = {
    ...predictions,
    players: predictions.players.map((player) => ({ ...player, predictions: [] })),
  };
  const read = vi
    .fn()
    .mockResolvedValueOnce(Response.json(beforeKickoff))
    .mockResolvedValueOnce(Response.json(predictions));
  installFetch(read);
  await act(async () => {
    render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  });
  const player = () => screen.getByRole("button", { name: /Żółw z trybun/ });
  expect(player()).toHaveTextContent("Ujawnione typy: 0");

  await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
  expect(player()).toHaveTextContent("Ujawnione typy: 2");
  expect(read).toHaveBeenCalledTimes(2);
});

it.each([
  ["#typy-graczy", "1 : 1", "2 : 1"],
  ["#typy-graczy?view=matches", "Wstrzymany", "Zakończony"],
  ["#pojedynek", "1 : 1", "2 : 1"],
])("follows new results in %s with the same signal as the ranking", async (hash, before, after) => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  // The match ends days after its kickoff, when nothing else refreshes the page.
  const suspended = match(1, MatchState.Suspended);
  suspended.scores.total = { home: 1, away: 1 };
  const versions = [
    { match: suspended, capturedAt: "2030-01-09T21:00:00Z", points: null },
    { match: match(1), capturedAt: "2030-01-11T21:00:00Z", points: 10 },
  ];
  let current = versions[0];
  let answerPicks = () => {};
  let slow = false;
  vi.stubGlobal("fetch", async (path: string) => {
    const { points, capturedAt } = current;
    if (path === roundsEndpoint) {
      const [round] = rounds.rounds;
      return Response.json({
        ...rounds,
        fixturesCapturedAt: capturedAt,
        rounds: [{ ...round, matches: [current.match] }],
      });
    }
    if (slow) await new Promise<void>((resolve) => (answerPicks = resolve));
    const players = predictions.players.map((player) => ({
      ...player,
      predictions: [{ matchId: matchId(1), homeGoals: 2, awayGoals: 1, points }],
    }));
    return Response.json({ ...predictions, players });
  });
  window.history.replaceState(null, "", `/${hash}`);
  const duel = hash === "#pojedynek";
  render(
    <PlayersPredictionsPage
      seasonCode={seasonCode}
      page={duel ? AppPage.PlayerDuel : AppPage.PlayerPredictions}
    />,
  );
  if (hash === "#typy-graczy") {
    fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
  }
  const page = screen.getByRole("main");
  await waitFor(() => expect(page).toHaveTextContent(before));

  // The signal must not get lost while an earlier read is still on its way.
  slow = true;
  fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));
  slow = false;
  current = versions[1];
  await act(async () => {
    sockets[0].open();
    sockets[0].fixtures(current.capturedAt);
  });
  await waitFor(() => expect(page).toHaveTextContent(after));
  if (hash !== "#typy-graczy?view=matches") expect(page).toHaveTextContent(/10\spkt|Punkty10/);
  answerPicks();
});

it.each([
  [404, "Ta runda jest niedostępna."],
  [403, "Typy graczy są chwilowo niedostępne."],
])(
  "leaves the message about a refused read (%i) alone when results change",
  async (status, text) => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const sockets = mockWebSocket();
    const read = vi.fn(async () => new Response(null, { status }));
    vi.stubGlobal("fetch", async (path: string) =>
      path === roundsEndpoint
        ? Response.json({ ...rounds, fixturesCapturedAt: "2030-01-09T21:00:00Z" })
        : read(),
    );
    render(<PlayersPredictionsPage seasonCode={seasonCode} />);
    const alert = await screen.findByRole("alert");
    expect(sockets).not.toHaveLength(0);
    await act(async () => {
      for (const socket of sockets) {
        socket.open();
        socket.fixtures("2030-01-11T21:00:00Z");
      }
    });
    expect(screen.getByRole("alert")).toBe(alert);
    expect(alert).toHaveTextContent(text);
    expect(read).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ["during the match", "2030-01-09T20:30:00Z", "2030-01-09T21:00:00Z"],
  ["after a correction the next day", "2030-01-10T10:00:00Z", "2030-01-10T14:00:00Z"],
])("reads a result and its points once each on return %s", async (_, openedAt, returnedAt) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(openedAt));
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const [first] = matches;
  let goals = { home: 1, away: 1 };
  let points = 2;
  const fetchMock = vi.fn(async (path: string) => {
    const scores = { ...first.scores, total: goals, regulationTime: goals };
    const pick = { ...predictions.players[0].predictions[0], points };
    return Response.json(
      path === roundsEndpoint
        ? { ...rounds, rounds: [{ ...rounds.rounds[0], matches: [{ ...first, scores }] }] }
        : { ...predictions, players: [{ ...predictions.players[0], predictions: [pick] }] },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
  expect(screen.getByRole("article")).toHaveTextContent(/1 : 1.*Punkty2$/);

  fetchMock.mockClear();
  for (const away of [true, false]) {
    hidden.mockReturnValue(away);
    if (!away) vi.setSystemTime(new Date(returnedAt));
    goals = { home: 2, away: 1 };
    points = 9;
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  }
  expect(screen.getByRole("article")).toHaveTextContent(/Po 90 min2 : 1.*Punkty9$/);
  expect(fetchMock.mock.calls.map(([path]) => path).sort()).toEqual([
    endpoint(roundId),
    roundsEndpoint,
  ]);
});

it("clears displayed picks when the server denies a refresh", async () => {
  let privateReads = 0;
  installFetch(async () =>
    ++privateReads === 1 ? Response.json(predictions) : new Response(null, { status: 401 }),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
  fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Typy graczy są chwilowo niedostępne.",
  );
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
  expect(screen.queryByText("Żółw z trybun")).not.toBeInTheDocument();
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
});

it("preserves expanded player and search during a failed refresh and refreshes match metadata", async () => {
  let privateReads = 0;
  let roundReads = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (path === roundsEndpoint) {
        const updated = structuredClone(rounds);
        if (++roundReads > 1)
          updated.rounds[0].matches[0].scores.regulationTime = { home: 3, away: 1 };
        return Response.json(updated);
      }
      if (++privateReads > 1) throw new Error("Offline");
      return Response.json(predictions);
    }),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zolw" } });
  fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Pokazujemy poprzednio pobrane dane.");
  expect(screen.getByRole("searchbox")).toHaveValue("zolw");
  expect(screen.getByRole("button", { name: /Żółw z trybun/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(
    within(screen.getByRole("article", { name: "Gospodarze 1 — Goście 1" })).getByText("3 : 1"),
  ).toBeInTheDocument();
  expect(roundReads).toBe(2);
});

it("opens full match details from a player's prediction", async () => {
  installFetch();
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  fireEvent.click(await screen.findByRole("button", { name: /Żółw z trybun/ }));
  fireEvent.click(screen.getByRole("button", { name: "Szczegóły: Gospodarze 1 — Goście 1" }));
  const dialog = await screen.findByRole("dialog", { name: "Gospodarze 1 — Goście 1" });
  expect(await within(dialog).findByText("Do przerwy")).toBeInTheDocument();
});

it("shows the round's no-participants state and allows retry after a failed read", async () => {
  let privateReads = 0;
  installFetch(async () =>
    ++privateReads === 1
      ? new Response(null, { status: 500 })
      : Response.json({ ...predictions, players: [] }),
  );
  render(<PlayersPredictionsPage seasonCode={seasonCode} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się wczytać typów graczy.");
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(
    await screen.findByText("W tej rundzie nie ma jeszcze ujawnionych typów."),
  ).toBeInTheDocument();
});

it("searches a large duel roster locally and keeps selected players distinct", async () => {
  const players = [
    ...predictions.players,
    ...Array.from({ length: 55 }, (_, index) => ({
      ...predictions.players[1],
      id: "70000000-0000-4000-8000-" + String(index + 3).padStart(12, "0"),
      displayName: index === 54 ? "Łukasz Śląsk" : "Kibic " + index,
    })),
  ];
  const requests = installFetch(async () => Response.json({ ...predictions, players }));
  render(<PlayersPredictionsPage seasonCode={seasonCode} page={AppPage.PlayerDuel} />);
  const left = await screen.findByRole("combobox", { name: "Pierwszy gracz" });
  fireEvent.click(left);
  const search = screen.getByRole("searchbox");
  expect(screen.getAllByRole("option")).toHaveLength(56);
  fireEvent.change(search, { target: { value: "zzzz" } });
  expect(screen.queryByRole("option")).toBeNull();
  fireEvent.change(search, { target: { value: "lukasz slask" } });
  expect(screen.getByRole("option")).toHaveTextContent("Łukasz Śląsk");
  fireEvent.keyDown(search, { key: "Enter" });
  expect(left).toHaveTextContent("Łukasz Śląsk");
  fireEvent.click(screen.getByRole("combobox", { name: "Drugi gracz" }));
  expect(screen.queryByRole("option", { name: "Łukasz Śląsk" })).toBeNull();
  expect(requests).toHaveBeenCalledTimes(2);
});
