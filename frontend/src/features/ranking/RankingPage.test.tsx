import { chooseOption } from "@/test/choose-option";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { writePlayerHash } from "@/lib/player-location";
import { matchdayRefreshIntervalMs } from "@/features/matches/model/use-matchday-refresh";
import { mockWebSocket } from "@/test/mock-web-socket";
import { rankingSortHash } from "@/lib/player-routes";
import { RankingSort, type PlayerRanking } from "./api/player-ranking";
import { RankingPage } from "./RankingPage";

const seasonCode = "demo-2026";
const endpoint = `/api/v1/player/seasons/${seasonCode}/ranking`;
const roundId = "50000000-0000-0000-0000-000000000001";
const roundEndpoint = `${endpoint}?roundId=${roundId}`;
const season: PlayerRanking = {
  seasonName: "Sezon demonstracyjny",
  rounds: [{ id: roundId, number: 3, name: "Runda 3" }],
  roundId: null,
  entries: [
    {
      position: 1,
      displayName: "Ala",
      points: 60,
      exactScores: 0,
      correctOutcomes: 2,
      settledPredictions: 2,
      isCurrentPlayer: true,
    },
    {
      position: 1,
      displayName: "Ola",
      points: 0,
      exactScores: 0,
      correctOutcomes: 1,
      settledPredictions: 1,
      isCurrentPlayer: false,
    },
    {
      position: 3,
      displayName: "Michał",
      points: -3,
      exactScores: 0,
      correctOutcomes: 0,
      settledPredictions: 1,
      isCurrentPlayer: false,
    },
  ],
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("opens the round in a shared ranking link and reacts to navigation within the same page", async () => {
  const hash = `#ranking?round=${roundId}` as const;
  window.history.replaceState(null, "", `/?season=${seasonCode}${hash}`);
  const fetchRanking = vi.fn(async (path: string) =>
    Response.json(path === roundEndpoint ? { ...season, roundId } : season),
  );
  vi.stubGlobal("fetch", fetchRanking);

  render(<RankingPage seasonCode={seasonCode} />);

  expect(await screen.findByRole("table", { name: "Runda 3" })).toBeInTheDocument();
  expect(fetchRanking).toHaveBeenCalledExactlyOnceWith(roundEndpoint, expect.anything());
  expect(screen.getByRole("button", { name: "Kopiuj link do rankingu" })).toBeInTheDocument();
  act(() => writePlayerHash("#ranking"));
  expect(await screen.findByRole("table", { name: "Klasyfikacja sezonu" })).toBeInTheDocument();
  act(() => writePlayerHash(hash));
  expect(await screen.findByRole("table", { name: "Runda 3" })).toBeInTheDocument();
});

it("opens the classification chosen in a link", async () => {
  window.history.replaceState(null, "", `/${rankingSortHash(RankingSort.ExactScores)}`);
  const fetchRanking = vi.fn(async (_path: string, _init?: RequestInit) => Response.json(season));
  vi.stubGlobal("fetch", fetchRanking);
  render(<RankingPage seasonCode={seasonCode} />);
  expect(
    await screen.findByRole("button", { name: /^Sortuj według: Dokładne wyniki/, pressed: true }),
  ).toBeInTheDocument();
  expect(fetchRanking.mock.calls.map(([path]) => path)).toEqual([`${endpoint}?sort=EXACT_SCORES`]);
});

it("explains scoring to visitors and restores focus when dismissed with Escape", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(season)));
  render(<RankingPage seasonCode={seasonCode} />);

  const trigger = screen.getByRole("button", { name: "Jak liczymy punkty?" });
  trigger.focus();
  fireEvent.click(trigger);

  const dialog = screen.getByRole("dialog", { name: "Jak liczymy punkty?" });
  expect(dialog).toHaveAccessibleDescription(/90 minutach wraz z doliczonym czasem/);
  expect(within(dialog).getByText("8 pkt")).toBeInTheDocument();
  expect(within(dialog).getByText("4 pkt")).toBeInTheDocument();

  const close = within(dialog).getByRole("button", { name: "Zamknij" });
  expect(close).toHaveFocus();
  fireEvent.keyDown(close, { key: "Escape" });

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("lets visitors search settled and provisional points without changing positions", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        ...season,
        entries: season.entries.map((entry) => ({ ...entry, isCurrentPlayer: false })),
        liveEntries: [{ displayName: "Żółw", points: 4, predictions: 1, isCurrentPlayer: false }],
      }),
    ),
  );
  render(<RankingPage seasonCode={seasonCode} />);

  const table = await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  const preview = screen.getByRole("region", { name: "Punkty na żywo" });
  expect(screen.queryByText("Ty")).not.toBeInTheDocument();
  expect(within(preview).getByText("4 pkt")).toBeInTheDocument();
  expect(within(table).queryByText("Żółw")).not.toBeInTheDocument();

  const search = screen.getByRole("searchbox", { name: "Szukaj gracza" });
  fireEvent.change(search, { target: { value: " michal " } });
  const matching = within(table).getByRole("row", { name: /Michał/ });
  expect(within(matching).getByRole("cell", { name: "3" })).toBeInTheDocument();
  expect(within(table).queryByText("Ala")).not.toBeInTheDocument();
  expect(within(preview).queryByText("Żółw")).not.toBeInTheDocument();

  fireEvent.change(search, { target: { value: "zolw" } });
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(within(preview).getByText("Żółw")).toBeInTheDocument();
});

it("shows the position with live points beside the official position", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        ...season,
        projectedEntries: [
          {
            position: 2,
            officialPosition: 3,
            displayName: "Michał",
            points: 7,
            livePoints: 10,
            livePredictions: 1,
            exactScores: 1,
            correctOutcomes: 1,
            isCurrentPlayer: false,
          },
        ],
      }),
    ),
  );
  render(<RankingPage seasonCode={seasonCode} />);
  fireEvent.click(await screen.findByRole("button", { name: "Na żywo" }));
  const live = screen.getByRole("region", { name: "Punkty na żywo" });
  expect(live).toHaveFocus();
  expect(within(live).getByLabelText("2. miejsce na żywo")).toBeInTheDocument();
  expect(within(live).getByText("Oficjalnie: 3. miejsce")).toBeInTheDocument();
  expect(within(live).getByText("7 pkt")).toBeInTheDocument();
  expect(within(live).getByText("10 pkt na żywo")).toBeInTheDocument();
});

it("shows the player's live place with the value of the chosen classification", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        ...season,
        projectedEntries: [
          {
            position: 2,
            officialPosition: 1,
            displayName: "Ala",
            points: 67,
            livePoints: 7,
            livePredictions: 1,
            exactScores: 0,
            correctOutcomes: 3,
            isCurrentPlayer: true,
          },
        ],
      }),
    ),
  );
  render(<RankingPage seasonCode={seasonCode} />);
  const places = within(await screen.findByRole("region", { name: "Twoje miejsca" }));
  expect(places.getByText("Na żywo: 2. miejsce, 67 pkt")).toBeInTheDocument();
});

it("shows the latest round contribution beside season points and hides it in a single-round ranking", async () => {
  const deltas = [20, 0, -5];
  const scoredSeason: PlayerRanking = {
    ...season,
    latestScoredRound: season.rounds[0],
    entries: season.entries.map((entry, index) => ({ ...entry, latestRoundPoints: deltas[index] })),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      Response.json({
        ...scoredSeason,
        roundId: path.includes("roundId=") ? roundId : null,
      }),
    ),
  );

  render(<RankingPage seasonCode={seasonCode} />);
  const table = await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  const points = () =>
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell").at(-1)?.textContent);
  expect(points()).toEqual(["60 (+20)", "0 (0)", "-3 (-5)"]);
  expect(screen.getByText(/W nawiasie punkty z rundy 3\./)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /^Sortuj według: Dokładne wyniki/ }));
  expect(await screen.findByRole("columnheader", { name: "Dokładne wyniki" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  const playerDetail = screen
    .getByRole("rowheader", { name: /Ala/ })
    .querySelector(".ranking-player-detail");
  expect(playerDetail).toHaveTextContent("Punkty: 60 (+20)");

  chooseOption(screen.getByLabelText("Zakres rankingu"), "Tylko runda 3");
  const roundTable = await screen.findByRole("table", { name: "Runda 3" });
  expect(roundTable.querySelector(".ranking-round-points")).not.toBeInTheDocument();
  expect(screen.queryByText(/W nawiasie punkty/)).not.toBeInTheDocument();
});

it("shows the signed-in player's shared place and reads a selected round from the API", async () => {
  const fetchRanking = vi.fn(async (path: string) => {
    if (path === endpoint) return Response.json(season);
    if (path === roundEndpoint) return Response.json({ ...season, roundId, entries: [] });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchRanking);

  render(<RankingPage seasonCode={seasonCode} />);

  const table = await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(rows.map((row) => within(row).getAllByRole("cell")[0].textContent)).toEqual([
    "1",
    "1",
    "3",
  ]);
  expect(rows.map((row) => within(row).getAllByRole("cell").at(-1)?.textContent)).toEqual([
    "60",
    "0",
    "-3",
  ]);
  expect(within(rows[0]).getByText("Ty")).toBeInTheDocument();
  expect(rows[0]).toHaveAttribute("data-current-player", "true");

  const scope = screen.getByRole("combobox", { name: "Zakres rankingu" });
  chooseOption(scope, "Tylko runda 3");

  expect(await screen.findByRole("heading", { name: "Runda 3" })).toBeInTheDocument();
  expect(
    screen.getByText("Ranking pojawi się po rozliczeniu pierwszych typów."),
  ).toBeInTheDocument();
  expect(fetchRanking).toHaveBeenLastCalledWith(
    roundEndpoint,
    expect.objectContaining({ credentials: "same-origin", cache: "no-store" }),
  );
  expect(screen.queryByText("Michał")).not.toBeInTheDocument();
});

it("drops previous results and offers retry if the public read is denied", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(season))
      .mockResolvedValueOnce(new Response(null, { status: 401 })),
  );

  render(<RankingPage seasonCode={seasonCode} />);
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Odśwież" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się wczytać rankingu.");
  expect(screen.getByRole("button", { name: "Spróbuj ponownie" })).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByText("Ala")).not.toBeInTheDocument();
});

it("shows cumulative results through the chosen round and discards a stale response after switching scope", async () => {
  const throughEndpoint = endpoint + "?throughRoundId=" + roundId + "&sort=EXACT_SCORES";
  const roundExactEndpoint = roundEndpoint + "&sort=EXACT_SCORES";
  const cumulative = {
    ...season,
    throughRoundId: roundId,
    latestScoredRound: season.rounds[0],
    entries: [{ ...season.entries[0], points: 25, latestRoundPoints: 8 }],
  };
  let completeStale!: (response: Response) => void;
  const pendingThrough = new Promise<Response>((resolve) => {
    completeStale = resolve;
  });
  let throughReads = 0;
  const fetchRanking = vi.fn(async (path: string) => {
    if (path === throughEndpoint) {
      return ++throughReads === 1 ? pendingThrough : Response.json(cumulative);
    }
    if (path === roundExactEndpoint) return Response.json({ ...season, roundId });
    return Response.json(season);
  });
  vi.stubGlobal("fetch", fetchRanking);

  render(<RankingPage seasonCode={seasonCode} />);
  await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  fireEvent.click(screen.getByRole("button", { name: /^Sortuj według: Dokładne wyniki/ }));
  await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  const scope = screen.getByRole("combobox", { name: "Zakres rankingu" });
  chooseOption(scope, "Do rundy 3");
  expect(fetchRanking).toHaveBeenLastCalledWith(throughEndpoint, expect.anything());

  chooseOption(scope, "Tylko runda 3");
  await screen.findByRole("table", { name: "Runda 3" });
  await act(async () => completeStale(Response.json(cumulative)));
  expect(screen.queryByText("Klasyfikacja do rundy 3")).not.toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Runda 3" })).toBeInTheDocument();

  chooseOption(scope, "Do rundy 3");
  const table = await screen.findByRole("table", { name: "Klasyfikacja do rundy 3" });
  expect(screen.getByText(/Suma punktów od początku sezonu do tej rundy/)).toBeInTheDocument();
  expect(within(table).getByRole("cell", { name: "25 (+8)" })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /^Sortuj według: Dokładne wyniki/, pressed: true }),
  ).toBeInTheDocument();
});

it("keeps the selected scope and classification and ignores a superseded response", async () => {
  const exactEndpoint = `${roundEndpoint}&sort=EXACT_SCORES`;
  const roundOutcomesEndpoint = `${roundEndpoint}&sort=OUTCOMES`;
  const seasonOutcomesEndpoint = `${endpoint}?sort=OUTCOMES`;
  let finishExactScores: (response: Response) => void = () => {};
  const exactScoresResponse = new Promise<Response>((resolve) => {
    finishExactScores = resolve;
  });
  const fetchRanking = vi.fn(async (path: string) => {
    if (path === exactEndpoint) return exactScoresResponse;
    if (path === roundEndpoint || path === roundOutcomesEndpoint) {
      return Response.json({ ...season, roundId });
    }
    if (path === endpoint || path === seasonOutcomesEndpoint) return Response.json(season);
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchRanking);

  render(<RankingPage seasonCode={seasonCode} />);
  await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  const scope = screen.getByLabelText("Zakres rankingu");
  chooseOption(scope, "Tylko runda 3");
  await screen.findByRole("table", { name: "Runda 3" });

  fireEvent.click(screen.getByRole("button", { name: /^Sortuj według: Dokładne wyniki/ }));
  expect(fetchRanking).toHaveBeenLastCalledWith(exactEndpoint, expect.anything());
  expect(screen.getByRole("heading", { name: "Runda 3" })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Wczytuję ranking…");
  // There is no row to show until the table is back.
  expect(screen.getByRole("button", { name: "Pokaż mnie" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /^Sortuj według: 1.X.2/ }));

  const column = await screen.findByRole("columnheader", { name: "Trafione 1/X/2" });
  expect(column).toHaveAttribute("aria-sort", "descending");
  expect(screen.getByRole("button", { name: "Pokaż mnie" })).toBeEnabled();
  expect(scope).toHaveValue(roundId);
  expect(fetchRanking).toHaveBeenLastCalledWith(roundOutcomesEndpoint, expect.anything());

  await act(async () => {
    finishExactScores(Response.json({ ...season, roundId, entries: [] }));
  });
  expect(screen.getByRole("table", { name: "Runda 3" })).toBeInTheDocument();

  chooseOption(scope, "Cały sezon");
  await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  expect(
    screen.getByRole("button", { name: /^Sortuj według: 1.X.2/, pressed: true }),
  ).toBeInTheDocument();
  expect(fetchRanking).toHaveBeenLastCalledWith(seasonOutcomesEndpoint, expect.anything());
});

it("retries a failed loading request with the same scope", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(Response.json(season)),
  );

  render(<RankingPage seasonCode={seasonCode} />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Nie udało się wczytać rankingu.");
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await screen.findByRole("table", { name: "Klasyfikacja sezonu" })).toBeInTheDocument();
});

it("refreshes the selected ranking in place and stops after an access error", async () => {
  const kickoff = "2026-11-17T20:00:00Z";
  const matchday = { ...season, roundId, refreshKickoffs: [kickoff] };
  const outcomesEndpoint = `${roundEndpoint}&sort=OUTCOMES`;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(kickoff));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);

  let completeRefresh!: (response: Response) => void;
  const refreshing = new Promise<Response>((resolve) => {
    completeRefresh = resolve;
  });
  const fetchRanking = vi
    .fn()
    .mockResolvedValueOnce(Response.json(season))
    .mockResolvedValueOnce(Response.json(matchday))
    .mockResolvedValueOnce(Response.json(matchday))
    .mockReturnValueOnce(refreshing)
    .mockResolvedValueOnce(
      Response.json({ ...matchday, entries: [{ ...matchday.entries[0], correctOutcomes: 8 }] }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetchRanking);

  async function advance(milliseconds = 0) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  render(<RankingPage seasonCode={seasonCode} />);
  await advance();
  chooseOption(screen.getByLabelText("Zakres rankingu"), "Tylko runda 3");
  await advance();
  fireEvent.click(screen.getByRole("button", { name: /^Sortuj według: 1.X.2/ }));
  await advance();
  const table = screen.getByRole("table", { name: "Runda 3" });

  await advance(matchdayRefreshIntervalMs);
  expect(fetchRanking).toHaveBeenCalledTimes(4);
  expect(fetchRanking).toHaveBeenLastCalledWith(outcomesEndpoint, expect.anything());
  expect(table).toBeInTheDocument();
  const refreshButton = screen.getByRole("button", { name: "Odśwież" });
  expect(refreshButton).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(refreshButton);
  expect(fetchRanking).toHaveBeenCalledTimes(4);

  await act(async () => completeRefresh(new Response(null, { status: 503 })));
  expect(screen.getByRole("status")).toHaveTextContent("Pokazujemy poprzednie wyniki.");
  expect(table).toBeInTheDocument();
  expect(screen.getByLabelText("Zakres rankingu")).toHaveValue(roundId);
  expect(
    screen.getByRole("button", { name: /^Sortuj według: 1.X.2/, pressed: true }),
  ).toBeInTheDocument();

  await advance(matchdayRefreshIntervalMs);
  expect(fetchRanking).toHaveBeenCalledTimes(5);
  expect(fetchRanking).toHaveBeenLastCalledWith(outcomesEndpoint, expect.anything());
  expect(within(table).getByRole("cell", { name: "8" })).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await advance(matchdayRefreshIntervalMs);
  expect(screen.getByRole("alert")).toHaveTextContent("Nie udało się wczytać rankingu.");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await advance(matchdayRefreshIntervalMs);
  expect(fetchRanking).toHaveBeenCalledTimes(6);
});

it("refreshes the score when a delayed fixture changes only the season revision", async () => {
  const capture = "2026-11-17T20:00:00Z";
  const original = { ...season, fixturesCapturedAt: capture, fixturesRevision: 10 };
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const fetchRanking = vi
    .fn()
    .mockResolvedValueOnce(Response.json(original))
    .mockResolvedValueOnce(
      Response.json({
        ...original,
        fixturesRevision: 11,
        entries: [{ ...original.entries[0], points: 84 }],
      }),
    );
  vi.stubGlobal("fetch", fetchRanking);
  render(<RankingPage seasonCode={seasonCode} />);
  const table = await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  act(() => sockets[0].fixtures(capture, null, 10));
  expect(fetchRanking).toHaveBeenCalledOnce();
  await act(async () => sockets[0].fixtures(capture, null, 11));
  expect(within(table).getByText("84")).toBeInTheDocument();
  expect(fetchRanking).toHaveBeenCalledTimes(2);
});

it("reconciles the ranking after reconnecting during a round request", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const capture = "2026-11-17T20:00:00Z";
  const corrected = "2026-11-17T20:15:00Z";
  const original = { ...season, fixturesCapturedAt: capture };
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  let resolveStaleRank!: (response: Response) => void;
  const staleRank = new Promise<Response>((resolve) => {
    resolveStaleRank = resolve;
  });
  const fetchRanking = vi
    .fn()
    .mockResolvedValueOnce(Response.json(original))
    .mockReturnValueOnce(staleRank)
    .mockResolvedValueOnce(
      Response.json({
        ...original,
        roundId,
        fixturesCapturedAt: corrected,
        entries: [{ ...original.entries[0], points: 80 }],
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetchRanking);
  await act(async () => {
    render(<RankingPage seasonCode={seasonCode} />);
  });

  expect(screen.getByRole("table", { name: "Klasyfikacja sezonu" })).toBeInTheDocument();
  act(() => sockets[0].open());
  act(() => sockets[0].fixtures(capture));
  expect(fetchRanking).toHaveBeenCalledTimes(1);
  chooseOption(screen.getByLabelText("Zakres rankingu"), "Tylko runda 3");
  expect(fetchRanking).toHaveBeenCalledTimes(2);
  expect(sockets).toHaveLength(1);

  act(() => sockets[0].disconnect());
  act(() => vi.advanceTimersByTime(1_000));
  act(() => sockets[1].open());
  await act(async () => sockets[1].fixtures(corrected));
  const table = screen.getByRole("table", { name: "Runda 3" });
  expect(within(table).getByText("80")).toBeInTheDocument();
  expect(fetchRanking.mock.calls[1][1].signal.aborted).toBe(true);
  expect(fetchRanking).toHaveBeenLastCalledWith(roundEndpoint, expect.anything());
  await act(async () => resolveStaleRank(Response.json({ ...original, roundId })));
  expect(within(table).getByText("80")).toBeInTheDocument();

  await act(async () => sockets[1].fixtures("2026-11-17T20:30:00Z"));
  expect(screen.getByRole("alert")).toHaveTextContent("Nie udało się wczytać rankingu.");
  expect(screen.queryByRole("link", { name: "Zaloguj się" })).not.toBeInTheDocument();
  expect(sockets[1].close).toHaveBeenCalledOnce();
});

it("does not show the previous season or request its round when the season changes", async () => {
  const nextSeasonCode = "liga-2026";
  const nextEndpoint = "/api/v1/player/seasons/" + nextSeasonCode + "/ranking";
  let resolveNextSeason: (response: Response) => void = () => {};
  const upcoming = new Promise<Response>((resolve) => {
    resolveNextSeason = resolve;
  });
  const fetchRanking = vi.fn(async (url: string) => {
    if (url.startsWith(nextEndpoint)) return upcoming;
    return Response.json({ ...season, roundId: url === roundEndpoint ? roundId : null });
  });
  vi.stubGlobal("fetch", fetchRanking);
  const { rerender } = render(<RankingPage seasonCode={seasonCode} />);
  await screen.findByRole("table", { name: "Klasyfikacja sezonu" });
  chooseOption(screen.getByLabelText("Zakres rankingu"), "Tylko runda 3");
  await screen.findByRole("table", { name: "Runda 3" });

  window.history.replaceState(null, "", `/?season=${nextSeasonCode}#ranking`);
  rerender(<RankingPage seasonCode={nextSeasonCode} />);
  expect(screen.queryByText(season.seasonName)).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(fetchRanking).toHaveBeenLastCalledWith(nextEndpoint, expect.anything());

  resolveNextSeason(
    Response.json({ ...season, seasonName: "Nowy sezon", rounds: [], entries: [] }),
  );
  expect(await screen.findByText("Nowy sezon")).toBeInTheDocument();
});

it("ranks all three metrics before filtering and recomputes shared places for a round", async () => {
  const [me, second, third] = season.entries;
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(
      path === roundEndpoint
        ? {
            ...season,
            roundId,
            entries: [
              { ...second, points: 10 },
              { ...me, points: 10, correctOutcomes: 1 },
            ],
          }
        : {
            ...season,
            entries: [
              me,
              { ...second, exactScores: 1, correctOutcomes: 3, settledPredictions: 3 },
              { ...third, correctOutcomes: 3, settledPredictions: 3 },
            ],
          },
    ),
  );
  render(<RankingPage seasonCode={seasonCode} />);
  const tiles = within(await screen.findByRole("region", { name: "Twoje miejsca" }));
  expect(tiles.getByRole("button", { name: /Punkty. Twoje miejsce: 1/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(tiles.getByRole("button", { name: /Dokładne wyniki. Twoje miejsce: 2/ })).toBeVisible();
  fireEvent.change(screen.getByRole("searchbox", { name: "Szukaj gracza" }), {
    target: { value: "Ola" },
  });
  expect(tiles.getByRole("button", { name: /1\/X\/2. Twoje miejsce: 3/ })).toBeVisible();
  fireEvent.click(tiles.getByRole("button", { name: /Wyczyść filtr/ }));
  await waitFor(() => expect(screen.getByText("Ty").closest("tr")).toHaveFocus());
  chooseOption(screen.getByLabelText("Zakres rankingu"), "Tylko runda 3");
  const round = within(await screen.findByRole("region", { name: "Twoje miejsca" }));
  expect(await round.findAllByRole("button", { name: /Twoje miejsce: 1\./ })).toHaveLength(3);
  expect(round.getByText("10 pkt")).toBeVisible();
});
