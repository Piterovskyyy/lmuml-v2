import { useLayoutEffect, type PropsWithChildren } from "react";
import { SeasonCatalogCache, SeasonCatalogContext } from "../api/season-catalog-cache";
import { FinishType, MatchState } from "../model/match-status";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockWebSocket } from "@/test/mock-web-socket";
import type { FootballMatch, SeasonMatchesResponse } from "../api/season-matches";
import { SeasonMatchesStatus, useSeasonMatches } from "../api/use-season-matches";
import { matchdayRefreshIntervalMs } from "../model/use-matchday-refresh";
import { MatchesPage } from "./MatchesPage";
import { COMPETITION_HREFS } from "@/lib/player-routes";

const originalLocation = window.location.href;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", originalLocation);
});

function fixture(index: number, homeName: string): FootballMatch {
  const suffix = String(index).padStart(12, "0");
  return {
    id: `30000000-0000-0000-0000-${suffix}`,
    tournamentRound: "League Stage - 1",
    kickoffAt: "2026-10-25T00:30:00Z",
    status: {
      state: MatchState.Finished,
      finishType: FinishType.RegulationTime,
      elapsedMinutes: 90,
      extraMinutes: null,
    },
    homeTeam: { id: `10000000-0000-0000-0000-${suffix}`, name: homeName, logoUrl: null },
    awayTeam: { id: `20000000-0000-0000-0000-${suffix}`, name: `Goście ${index}`, logoUrl: null },
    scores: {
      total: { home: 0, away: 0 },
      halfTime: { home: null, away: null },
      regulationTime: { home: 0, away: 0 },
      extraTime: { home: null, away: null },
      penalties: { home: null, away: null },
    },
    homeWinner: null,
    awayWinner: null,
  };
}

function response(
  homeName = "FC Północ",
  fixturesCapturedAt?: string | null,
  matches = [fixture(1, homeName), fixture(2, "AC Wschód")],
  standings?: SeasonMatchesResponse["standings"],
  seasonCode = "demo-2026",
  fixturesRevision?: number,
): Response {
  const body: SeasonMatchesResponse = {
    season: {
      id: "40000000-0000-0000-0000-000000000001",
      code: seasonCode,
      name: "Sezon demonstracyjny",
      startYear: 2026,
    },
    competition: {
      id: "50000000-0000-0000-0000-000000000001",
      code: "demo-cup",
      name: "Puchar demonstracyjny",
      logoUrl: null,
    },
    matches,
    fixturesCapturedAt,
    fixturesRevision,
    standings,
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

it("shares only a recent catalog between views and always honors refresh and live revisions", async () => {
  const cache = new SeasonCatalogCache();
  const wrapper = ({ children }: PropsWithChildren) => (
    <SeasonCatalogContext.Provider value={cache}>{children}</SeasonCatalogContext.Provider>
  );
  const time = "2026-10-25T00:35:00Z";
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, time, undefined, undefined, undefined, 1))
    .mockResolvedValueOnce(response("Updated", time, undefined, undefined, undefined, 2))
    .mockResolvedValueOnce(response("Refreshed", time, undefined, undefined, undefined, 2))
    .mockResolvedValueOnce(response("Expired", time));
  vi.stubGlobal("fetch", fetchMatches);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const load = () =>
    renderHook(() => useSeasonMatches("demo-2026", true, { streamUpdates: true }), { wrapper });
  const first = load();
  await waitFor(() => expect(first.result.current.state.status).toBe(SeasonMatchesStatus.Ready));
  first.unmount();
  expect(cache.read("other-2026")).toBeUndefined();
  const second = load();
  expect(second.result.current.state.status).toBe(SeasonMatchesStatus.Ready);
  expect(fetchMatches).toHaveBeenCalledOnce();
  await act(async () => {
    sockets[1].open();
    sockets[1].fixtures(time, null, 2);
  });
  expect(second.result.current.state.data?.matches[0].homeTeam.name).toBe("Updated");
  await act(async () => second.result.current.reload());
  expect(second.result.current.state.data?.matches[0].homeTeam.name).toBe("Refreshed");
  second.unmount();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 16_000);
  const third = load();
  await waitFor(() =>
    expect(third.result.current.state.data?.matches[0].homeTeam.name).toBe("Expired"),
  );
  expect(fetchMatches).toHaveBeenCalledTimes(4);
});

it("refreshes the displayed table once when only the standings revision changes", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  window.history.replaceState(null, "", "/?season=demo-2026#tabela");
  const sockets = mockWebSocket();
  const matches = [fixture(1, "FC Północ")];
  const fixtureRevision = "2026-10-25T00:35:00Z";
  const standingsRevision = "2026-10-25T00:36:00Z";
  const nextRevision = "2026-10-25T00:37:00Z";
  const row = {
    position: 1,
    team: matches[0].homeTeam,
    played: 2,
    won: 1,
    drawn: 1,
    lost: 0,
    goalsFor: 3,
    goalsAgainst: 1,
    goalDifference: 2,
    points: 4,
    form: null,
  };
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(
      response(undefined, fixtureRevision, matches, { capturedAt: standingsRevision, rows: [row] }),
    )
    .mockResolvedValueOnce(
      response(undefined, fixtureRevision, matches, {
        capturedAt: nextRevision,
        rows: [{ ...row, position: 2, points: 7 }],
      }),
    );
  vi.stubGlobal("fetch", fetchMatches);

  render(
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="always">
        <MatchesPage />
      </MotionConfig>
    </LazyMotion>,
  );

  const table = await screen.findByRole("table", { name: "Klasyfikacja drużyn w fazie ligowej" });
  expect(within(table).getByRole("cell", { name: "4" })).toBeInTheDocument();
  await waitFor(() => expect(sockets).toHaveLength(1));
  act(() => {
    sockets[0].open();
    sockets[0].fixtures(fixtureRevision);
    sockets[0].fixtures(fixtureRevision, standingsRevision);
  });
  expect(fetchMatches).toHaveBeenCalledOnce();
  act(() => {
    sockets[0].fixtures(fixtureRevision, nextRevision);
    sockets[0].fixtures(fixtureRevision, nextRevision);
  });
  expect(await within(table).findByRole("cell", { name: "7" })).toBeInTheDocument();
  expect(fetchMatches).toHaveBeenCalledTimes(2);
  expect(sockets).toHaveLength(1);
});

it("loads a corrected score when a later commit has the same latest observation time", async () => {
  const capture = "2026-10-25T02:45:00Z";
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const corrected = fixture(1, "FC Północ");
  corrected.scores.total = corrected.scores.regulationTime = { home: 3, away: 1 };
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, capture, undefined, undefined, "demo-2026", 4))
    .mockResolvedValueOnce(response(undefined, capture, [corrected], undefined, "demo-2026", 5));
  vi.stubGlobal("fetch", fetchMatches);
  const { result } = renderHook(() => useSeasonMatches("demo-2026", true, { streamUpdates: true }));
  await waitFor(() => expect(sockets).toHaveLength(1));
  act(() => sockets[0].fixtures(capture, null, 4));
  expect(fetchMatches).toHaveBeenCalledOnce();
  await act(async () => sockets[0].fixtures(capture, null, 5));
  expect(result.current.state.data?.matches[0].scores.regulationTime).toEqual({ home: 3, away: 1 });
  expect(fetchMatches).toHaveBeenCalledTimes(2);
});

it("has no element that the browser scrolls to when Back closes a match", async () => {
  window.history.replaceState(null, "", "/?season=demo-2026#mecze");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response()));
  render(
    <LazyMotion features={domAnimation} strict>
      <MatchesPage />
    </LazyMotion>,
  );
  await screen.findByRole("article", { name: "FC Północ — Goście 1" });
  for (const href of Object.values(COMPETITION_HREFS)) {
    expect(document.getElementById(href.slice(1))).toBeNull();
  }
});

it("preserves the season, loaded matches and filters through a failed refresh and a successful retry", async () => {
  window.history.replaceState(null, "", "/?season=demo-2026#mecze");
  const firstCapture = "2026-10-25T00:30:00Z";
  const nextCapture = "2026-10-25T02:45:00Z";
  let completeRefresh!: (response: Response) => void;
  const refresh = new Promise<Response>((resolve) => {
    completeRefresh = resolve;
  });
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, firstCapture))
    .mockReturnValueOnce(refresh)
    .mockResolvedValueOnce(response("FC Północ po korekcie", nextCapture));
  vi.stubGlobal("fetch", fetchMock);

  render(
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="always">
        <MatchesPage />
      </MotionConfig>
    </LazyMotion>,
  );

  await screen.findByRole("article", { name: "FC Północ — Goście 1" });
  const captureTime = screen.getByText(/25 października 2026.*02:30/);
  expect(captureTime).toHaveAttribute("datetime", firstCapture);
  const search = screen.getByRole("searchbox", { name: "Szukaj drużyny lub rundy" });
  fireEvent.change(search, { target: { value: "Północ" } });
  fireEvent.click(screen.getByRole("button", { name: "Zakończone" }));
  expect(screen.queryByRole("article", { name: "AC Wschód — Goście 2" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Odśwież mecze" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("article", { name: "FC Północ — Goście 1" })).toBeInTheDocument();
  expect(search).toHaveValue("Północ");

  await act(async () => {
    completeRefresh(new Response("Database unavailable", { status: 503 }));
  });
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Nie udało się odświeżyć meczów.");
  expect(alert).toHaveTextContent("Pokazujemy poprzednio wczytane dane.");
  expect(captureTime).toBeVisible();
  expect(captureTime).toHaveAttribute("datetime", firstCapture);
  expect(screen.getByRole("searchbox", { name: "Szukaj drużyny lub rundy" })).toBe(search);
  expect(search).toHaveValue("Północ");
  expect(screen.getByRole("button", { name: "Zakończone" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("article", { name: "FC Północ — Goście 1" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  await screen.findByRole("article", { name: "FC Północ po korekcie — Goście 1" });
  expect(screen.getByText(/25 października 2026.*03:45/)).toHaveAttribute("datetime", nextCapture);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(search).toHaveValue("Północ");
  expect(screen.getByRole("button", { name: "Zakończone" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.queryByRole("article", { name: "AC Wschód — Goście 2" })).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(fetchMock.mock.calls.every(([url]) => url === "/api/v1/seasons/demo-2026/matches")).toBe(
    true,
  );
});

it.each([null, undefined])("hides the capture time when the API sends %s", async (capturedAt) => {
  window.history.replaceState(null, "", "/?season=demo-2026#mecze");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(undefined, capturedAt)));

  render(
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="always">
        <MatchesPage />
      </MotionConfig>
    </LazyMotion>,
  );

  await screen.findByRole("article", { name: "FC Północ — Goście 1" });
  expect(screen.queryByText("Dane meczów pobrano")).not.toBeInTheDocument();
});

it("refreshes matches during the match window and keeps the active filters", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-10-25T01:00:00Z"));
  window.history.replaceState(null, "", "/?season=demo-2026#mecze");

  const firstCapture = "2026-10-25T00:35:00Z";
  const nextCapture = "2026-10-25T01:00:00Z";
  const matches = [fixture(1, "FC Północ"), fixture(2, "AC Wschód")];
  const correctedMatches = [fixture(1, "FC Północ po korekcie"), matches[1]];
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, firstCapture, matches))
    .mockResolvedValueOnce(response(undefined, nextCapture, correctedMatches));
  vi.stubGlobal("fetch", fetchMock);

  await act(async () => {
    render(
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="always">
          <MatchesPage />
        </MotionConfig>
      </LazyMotion>,
    );
  });

  expect(screen.getByRole("article", { name: "FC Północ — Goście 1" })).toBeInTheDocument();
  const search = screen.getByRole("searchbox", { name: "Szukaj drużyny lub rundy" });
  fireEvent.change(search, { target: { value: "Północ" } });

  await act(async () => {
    await vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs);
  });

  expect(
    screen.getByRole("article", { name: "FC Północ po korekcie — Goście 1" }),
  ).toBeInTheDocument();
  expect(screen.getByText(/25 października 2026.*02:00/)).toHaveAttribute("datetime", nextCapture);
  expect(search).toHaveValue("Północ");
  expect(screen.queryByRole("article", { name: "AC Wschód — Goście 2" })).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/v1/seasons/demo-2026/matches",
    expect.anything(),
  );
});

it("updates matches through WebSocket and resumes polling after a disconnect", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-10-25T01:00:00Z"));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  window.history.replaceState(null, "", "/?season=demo-2026#mecze");
  const sockets = mockWebSocket();
  const firstCapture = "2026-10-25T00:35:00Z";
  const nextCapture = "2026-10-25T01:00:00Z";
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, firstCapture))
    .mockResolvedValueOnce(response("FC Północ po korekcie", nextCapture))
    .mockResolvedValueOnce(response("FC Północ po przerwie", "2026-10-25T01:15:00Z"));
  vi.stubGlobal("fetch", fetchMatches);

  await act(async () => {
    render(
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="always">
          <MatchesPage />
        </MotionConfig>
      </LazyMotion>,
    );
  });
  act(() => sockets[0].open());
  act(() => sockets[0].fixtures(firstCapture));
  const search = screen.getByRole("searchbox", { name: "Szukaj drużyny lub rundy" });
  fireEvent.change(search, { target: { value: "Północ" } });
  await act(async () => sockets[0].fixtures(nextCapture));
  expect(screen.getByRole("article", { name: "FC Północ po korekcie — Goście 1" })).toBeVisible();
  expect(search).toHaveValue("Północ");

  await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
  expect(fetchMatches).toHaveBeenCalledTimes(2);
  await act(async () => sockets[0].disconnect());
  expect(screen.getByRole("article", { name: "FC Północ po przerwie — Goście 1" })).toBeVisible();
  expect(search).toHaveValue("Północ");
  expect(fetchMatches).toHaveBeenCalledTimes(3);
});

it("retries a failed read while the live connection stays open", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-10-25T01:00:00Z"));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const sockets = mockWebSocket();
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, "2026-10-25T00:35:00Z"))
    .mockRejectedValueOnce(new TypeError("Offline"))
    .mockResolvedValueOnce(response(undefined, "2026-10-25T01:00:00Z"));
  vi.stubGlobal("fetch", fetchMatches);
  const { result } = renderHook(() => useSeasonMatches("demo-2026", true, { streamUpdates: true }));
  await act(async () => {});
  act(() => sockets[0].fixtures("2026-10-25T00:35:00Z"));
  await act(async () => sockets[0].fixtures("2026-10-25T01:00:00Z"));
  expect(result.current.state.status).toBe(SeasonMatchesStatus.Error);

  await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
  expect(result.current.state.status).toBe(SeasonMatchesStatus.Ready);
  expect(fetchMatches).toHaveBeenCalledTimes(3);
});

it("refreshes the related results once per fallback poll without a WebSocket", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-10-25T01:00:00Z"));
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.stubGlobal("WebSocket", undefined);
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(response(undefined, "2026-10-25T00:35:00Z"))
    .mockResolvedValueOnce(response(undefined, "2026-10-25T01:00:00Z"));
  vi.stubGlobal("fetch", fetchMatches);
  const onResultsRefresh = vi.fn();

  await act(async () => {
    renderHook(() =>
      useSeasonMatches("demo-2026", true, { streamUpdates: true, onResultsRefresh }),
    );
  });

  expect(fetchMatches).toHaveBeenCalledOnce();
  expect(onResultsRefresh).not.toHaveBeenCalled();
  await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
  expect(fetchMatches).toHaveBeenCalledTimes(2);
  expect(onResultsRefresh).toHaveBeenCalledOnce();
});

it("never exposes a previous season in the new season render", async () => {
  const fetchMatches = vi
    .fn()
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response("Inna drużyna", undefined, undefined, undefined, "other-2026"));
  vi.stubGlobal("fetch", fetchMatches);
  const renderedSeasons: { requested: string; displayed?: string }[] = [];
  const { result, rerender } = renderHook(
    ({ seasonCode }) => {
      const { state } = useSeasonMatches(seasonCode, false);
      useLayoutEffect(() => {
        renderedSeasons.push({ requested: seasonCode, displayed: state.data?.season.code });
      });
      return state;
    },
    { initialProps: { seasonCode: "demo-2026" } },
  );
  await waitFor(() => expect(result.current.status).toBe(SeasonMatchesStatus.Ready));
  expect(result.current.data?.season.code).toBe("demo-2026");

  rerender({ seasonCode: "other-2026" });
  await waitFor(() => expect(result.current.data?.season.code).toBe("other-2026"));
  expect(renderedSeasons).toEqual(
    expect.arrayContaining([
      { requested: "other-2026", displayed: undefined },
      { requested: "other-2026", displayed: "other-2026" },
    ]),
  );
  expect(renderedSeasons).not.toContainEqual({ requested: "other-2026", displayed: "demo-2026" });
});
