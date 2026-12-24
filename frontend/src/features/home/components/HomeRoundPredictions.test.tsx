import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { PublishedPredictionsPage } from "@/features/predictions/components/PublishedPredictionsPage";
import { HomeRoundPredictions } from "./HomeRoundPredictions";

const seasonCode = "sample-2026";
const roundsPath = `/api/v1/seasons/${seasonCode}/betting-rounds`;
const sessionPath = "/api/v1/player/session";
const roundId = "40000000-0000-0000-0000-000000000001";
const laterRoundId = "40000000-0000-0000-0000-000000000002";
const matchId = "30000000-0000-0000-0000-000000000001";
const secondMatchId = "30000000-0000-0000-0000-000000000005";
const predictionsPath = `/api/v1/player/betting-rounds/${roundId}/predictions`;
const awayTeamId = "60000000-0000-0000-0000-000000000001";
const originalRevision = "80000000-0000-0000-0000-000000000001";
const newRevision = "80000000-0000-0000-0000-000000000002";
const changedScores = [
  {
    matchId,
    homeGoals: 3,
    awayGoals: 1,
    expectedRevision: originalRevision,
    homeTeamId: "50000000-0000-0000-0000-000000000001",
    awayTeamId,
  },
  {
    matchId: secondMatchId,
    homeGoals: 0,
    awayGoals: 0,
    expectedRevision: null,
    homeTeamId: "50000000-0000-0000-0000-000000000005",
    awayTeamId,
  },
];

function QuickPicksWithSession() {
  const session = usePredictionSession(true);
  return <HomeRoundPredictions seasonCode={seasonCode} session={session} />;
}

function makeFixture(
  id: number,
  homeName: string,
  kickoffAt: string,
  state: MatchState = MatchState.Scheduled,
) {
  const emptyScore = { home: null, away: null };
  return {
    id: `30000000-0000-0000-0000-00000000000${id}`,
    tournamentRound: null,
    kickoffAt,
    status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
    homeTeam: {
      id: `50000000-0000-0000-0000-00000000000${id}`,
      name: homeName,
      logoUrl: null,
    },
    awayTeam: { id: awayTeamId, name: "Milan", logoUrl: null },
    scores: {
      total: emptyScore,
      regulationTime: emptyScore,
      halfTime: emptyScore,
      extraTime: emptyScore,
      penalties: emptyScore,
    },
    homeWinner: null,
    awayWinner: null,
  };
}

function serveQuickPicks(code = seasonCode) {
  const now = Date.now();
  const time = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const publishedAt = time(-60);
  const rounds: PublishedRounds = {
    season: {
      id: "10000000-0000-0000-0000-000000000001",
      code,
      name: "Liga Mistrzów 2026/27",
      startYear: 2026,
    },
    competition: {
      id: "20000000-0000-0000-0000-000000000001",
      code: "sample",
      name: "Liga Mistrzów",
      logoUrl: null,
    },
    rounds: [
      {
        id: laterRoundId,
        number: 2,
        name: "Runda 2",
        publishedAt,
        awaitingFinal: false,
        matches: [makeFixture(2, "Real Madryt", time(45))],
      },
      {
        id: roundId,
        number: 1,
        name: "Runda 1",
        publishedAt,
        awaitingFinal: false,
        matches: [
          makeFixture(3, "Liverpool", time(-10)),
          makeFixture(4, "Inter", time(10), MatchState.Postponed),
          makeFixture(1, "Arsenal", time(30)),
          makeFixture(5, "Barcelona", time(30 + 48 * 60)),
        ],
      },
    ],
  };
  const fetchMock = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === `/api/v1/seasons/${code}/betting-rounds`) return Response.json(rounds);
    if (path === sessionPath) {
      return Response.json({
        authenticated: true,
        csrfToken: "player-csrf",
        player: {
          id: "70000000-0000-0000-0000-000000000001",
          displayName: "Kibic",
          email: "kibic@example.test",
        },
      });
    }
    if (path === predictionsPath) {
      if (options?.method === "POST") {
        const { predictions } = JSON.parse(String(options.body)) as {
          predictions: typeof changedScores;
        };
        return Response.json({
          saved: predictions.map((entry) => ({ ...entry, revision: newRevision })),
          rejected: [],
          serverNow: new Date().toISOString(),
        });
      }
      return Response.json({
        predictions: [
          { matchId, homeGoals: 2, awayGoals: 1, points: null, revision: originalRevision },
        ],
        serverNow: new Date().toISOString(),
      });
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

it.each(["portfolio-2026", seasonCode])(
  "offers practice only on the portfolio home page (%s)",
  async (code) => {
    serveQuickPicks(code);
    try {
      render(
        <HomeRoundPredictions
          seasonCode={code}
          session={{
            player: undefined,
            refresh: vi.fn(),
            state: {
              status: "ready",
              session: { authenticated: false, player: null, csrfToken: "guest-csrf" },
            },
          }}
        />,
      );
      await screen.findByText("Runda 1");
      const practice = screen.queryByRole("link", { name: "Wypróbuj typowanie" });
      const signIn = screen.queryByRole("link", { name: "Zaloguj się, by typować" });
      if (code === "portfolio-2026") {
        expect(practice).toHaveAttribute("href", "?season=portfolio-2026&demo=1#typy");
        expect(signIn).toBeNull();
      } else {
        expect(practice).toBeNull();
        expect(signIn).toBeInTheDocument();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("opens multiple match days and saves the completed edits in one request for the closest round", async () => {
  const fetchMock = serveQuickPicks();
  try {
    render(<QuickPicksWithSession />);

    const toggle = await screen.findByRole("button", { name: "Uzupełnij typy · zostało 1" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Otwarte mecze:")).toHaveTextContent("Otwarte mecze: 2");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Typy w rundzie 1" })).toHaveFocus();

    const homeGoals = await screen.findByRole("textbox", { name: /^Gole: Arsenal/ });
    const awayGoals = screen.getByRole("textbox", { name: /^Gole: Milan, mecz Arsenal/ });
    expect(homeGoals).toHaveValue("2");
    expect(awayGoals).toHaveValue("1");
    const form = screen.getByRole("form", { name: "Typy w kolejce" });
    expect(within(form).getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(within(form).getAllByRole("textbox")).toHaveLength(4);
    expect(within(form).queryByText("Inter")).not.toBeInTheDocument();
    expect(within(form).queryByText("Liverpool")).not.toBeInTheDocument();
    expect(within(form).queryByText("Real Madryt")).not.toBeInTheDocument();
    expect(screen.getByText("Runda 1")).toBeInTheDocument();

    fireEvent.change(homeGoals, { target: { value: "3" } });
    expect(
      screen.queryByRole("button", { name: "Odśwież mecze do typowania" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zwiń panel typowania" }));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Uzupełnij typy · zostało 1" }));
    expect(await screen.findByRole("textbox", { name: /^Gole: Arsenal/ })).toHaveValue("3");

    fireEvent.change(screen.getByRole("textbox", { name: /^Gole: Barcelona/ }), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /^Gole: Milan, mecz Barcelona/ }), {
      target: { value: "0" },
    });
    await screen.findByText("Gotowe do zapisania: 2.");
    fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (2)" }));
    await screen.findByText("Zapisano teraz: 2.");
    expect(fetchMock.mock.calls.filter(([, request]) => request?.method === "POST")).toEqual([
      [
        predictionsPath,
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({ "X-CSRF-TOKEN": "player-csrf" }),
          body: JSON.stringify({ predictions: changedScores }),
        }),
      ],
    ]);
    expect(screen.getAllByText("Typ zapisany")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Moje typy" })).toHaveAttribute(
      "href",
      `#typy?round=${roundId}`,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps unsaved scores in the missing filter and clears the count only after saving", async () => {
  const fetchMock = serveQuickPicks();
  try {
    render(<QuickPicksWithSession />);
    fireEvent.click(await screen.findByRole("button", { name: "Uzupełnij typy · zostało 1" }));
    const filter = await screen.findByRole("button", { name: "Do uzupełnienia (1)" });
    const form = within(screen.getByRole("form", { name: "Typy w kolejce" }));
    expect(form.getByText("Zapisane typy")).toHaveTextContent("1 z 2");
    fireEvent.click(filter);
    expect(filter).toHaveAttribute("aria-pressed", "true");
    expect(form.queryByRole("article", { name: "Arsenal — Milan" })).not.toBeInTheDocument();

    fireEvent.change(form.getByRole("textbox", { name: /^Gole: Barcelona/ }), {
      target: { value: "0" },
    });
    fireEvent.change(form.getByRole("textbox", { name: /^Gole: Milan, mecz Barcelona/ }), {
      target: { value: "0" },
    });
    expect(filter).toHaveAccessibleName("Do uzupełnienia (1)");
    fireEvent.click(filter);
    expect(form.getByRole("textbox", { name: /^Gole: Barcelona/ })).toHaveValue("0");
    fireEvent.click(filter);
    fireEvent.click(form.getByRole("button", { name: "Zapisz typy (1)" }));

    expect(await form.findByText("Wszystkie otwarte mecze mają zapisany typ.")).toBeVisible();
    expect(filter).toHaveAccessibleName("Do uzupełnienia (0)");
    expect(form.getByText("Zapisane typy")).toHaveTextContent("2 z 2");
    expect(fetchMock.mock.calls.filter(([, request]) => request?.method === "POST")).toHaveLength(
      1,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("advances the closest round at kickoff and preserves unsaved picks in the open editor", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
  const fetchMock = serveQuickPicks();
  try {
    await act(async () => render(<QuickPicksWithSession />));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Uzupełnij typy · zostało 1" }));
    });
    const barcelonaGoals = screen.getByRole("textbox", { name: /^Gole: Barcelona/ });
    fireEvent.change(barcelonaGoals, { target: { value: "4" } });

    await act(async () => vi.advanceTimersByTimeAsync(30 * 60_000 - 1));
    expect(screen.getByText("Runda 1")).toBeVisible();
    expect(screen.getByText("Otwarte mecze:")).toHaveTextContent("Otwarte mecze: 2");

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByText("Runda 2")).toBeVisible();
    expect(screen.getByText("Otwarte mecze:")).toHaveTextContent("Otwarte mecze: 1");
    expect(screen.getByRole("heading", { name: "Typy w rundzie 1" })).toBeVisible();
    expect(barcelonaGoals).toHaveValue("4");

    await act(async () => vi.advanceTimersByTimeAsync(48 * 60 * 60_000));
    expect(screen.getByText("Nie ma teraz otwartych meczów do typowania.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Typy w rundzie 1" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: /^Gole: Barcelona/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zwiń panel typowania" }));
    expect(screen.getByRole("link", { name: "Moje typy" })).toHaveFocus();
    expect(fetchMock.mock.calls.filter(([path]) => path === roundsPath)).toHaveLength(1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("keeps the open match details at kickoff in the missing filter until they are closed", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
  serveQuickPicks();
  try {
    await act(async () => render(<QuickPicksWithSession />));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Uzupełnij typy · zostało 1" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Do uzupełnienia (1)" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Szczegóły meczu: Barcelona — Milan" }));
    });
    const dialog = screen.getByRole("dialog", { name: "Barcelona — Milan" });

    await act(async () => vi.advanceTimersByTimeAsync(49 * 60 * 60_000));
    expect(screen.getByText("Do uzupełnienia (0)")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBe(dialog);

    await act(async () => {
      fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Barcelona — Milan" })).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("points to an unsaved correction after collapsing a round with every pick saved", async () => {
  serveQuickPicks();
  try {
    render(<QuickPicksWithSession />);
    fireEvent.click(await screen.findByRole("button", { name: "Uzupełnij typy · zostało 1" }));
    for (const name of [/^Gole: Barcelona/, /^Gole: Milan, mecz Barcelona/]) {
      fireEvent.change(await screen.findByRole("textbox", { name }), { target: { value: "0" } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
    await screen.findByText("Zapisano teraz: 1.");
    const collapse = () =>
      fireEvent.click(screen.getByRole("button", { name: "Zwiń panel typowania" }));
    collapse();
    const summary = within(screen.getByRole("region", { name: "Najbliższa runda" }));
    fireEvent.click(screen.getByRole("button", { name: "Zobacz swoje typy" }));
    expect(summary.queryByText(/Niezapisane zmiany/)).toBeNull();

    fireEvent.change(screen.getByRole("textbox", { name: /^Gole: Arsenal/ }), {
      target: { value: "4" },
    });
    collapse();
    expect(screen.getByRole("button", { name: "Dokończ zapis · zostało 1" })).toHaveFocus();
    expect(summary.getByText(/Niezapisane zmiany/)).toHaveTextContent("Niezapisane zmiany: 1");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps the same open round and draft when moving from Start to My Picks", async () => {
  serveQuickPicks();
  const home = render(<QuickPicksWithSession />);
  fireEvent.click(await screen.findByRole("button", { name: "Uzupełnij typy · zostało 1" }));
  fireEvent.change(screen.getByRole("textbox", { name: /^Gole: Barcelona/ }), {
    target: { value: "3" },
  });
  home.unmount();

  render(<PublishedPredictionsPage seasonCode={seasonCode} />);
  expect(await screen.findByRole("combobox", { name: "Wybierz rundę" })).toHaveValue(roundId);
  const draft = await screen.findByRole("textbox", { name: /^Gole: Barcelona/ });
  expect(draft).toHaveValue("3");
  expect(screen.getByText("Niezapisane zmiany: 1")).toBeVisible();
});
