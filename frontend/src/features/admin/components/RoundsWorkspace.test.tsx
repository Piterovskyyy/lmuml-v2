import { chooseOption } from "@/test/choose-option";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TestRoundsWorkspace } from "@/test/TestRoundsWorkspace";
import {
  ManualSyncKind,
  ManualSyncState,
  RoundConflictCode,
  RoundStatus,
  type RoundWorkspace,
} from "../api/admin-rounds";
import { AdminRankingShare } from "./AdminRankingShare";
import { SavedRounds } from "./SavedRounds";
import { SeasonSyncStatusPanel } from "./SeasonSyncStatusPanel";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("queues an admin sync with CSRF and disables duplicate submissions", async () => {
  const path = "/api/admin/seasons/api-football-2-2026/sync-status";
  let queued = false;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === path) {
      return Response.json({
        staleFixtures: 3,
        lastSuccessfulAt: null,
        lastAttempt: null,
        manual: {
          available: true,
          requests: queued
            ? [{ kind: "RESULTS", state: "QUEUED", changedAt: "2026-11-29T18:00:00Z" }]
            : [],
        },
      });
    }
    if (url === path + "/RESULTS" && init?.method === "POST") {
      expect(new Headers(init.headers).get("X-CSRF-TOKEN")).toBe("test-csrf");
      queued = true;
      return new Response(null, { status: 202 });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <SeasonSyncStatusPanel
      seasonCode="api-football-2-2026"
      csrfToken="test-csrf"
      onSessionExpired={vi.fn()}
    />,
  );

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Liczba spotkań bez świeżego wyniku: 3",
  );
  fireEvent.click(await screen.findByRole("button", { name: "Pobierz wyniki" }));
  expect(await screen.findByText(/W kolejce/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Pobierz wyniki" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Pobierz tabelę" })).toBeEnabled();
  expect(fetchMock.mock.calls.filter(([url]) => url === path + "/RESULTS")).toHaveLength(1);
});

it("copies the selected cumulative ranking and offers manual copying if needed", async () => {
  const season = { code: "sample-2024", name: "Sezon testowy" };
  const round = { id: "40000000-0000-4000-8000-000000000001", number: 1, name: "Runda 1" };
  const workspace: RoundWorkspace = {
    season,
    nextNumber: 2,
    groups: [],
    problems: [],
    calendar: [],
    rounds: [
      {
        ...round,
        status: RoundStatus.Published,
        groupKeys: [],
        matchCount: 1,
        publishedAt: "2024-09-01T12:00:00Z",
        awaitingFinal: false,
        pendingFinalMatch: null,
      },
    ],
  };
  const endpoint = `/api/admin/seasons/${season.code}/ranking`;
  const fetchMock = vi.fn(async (url: string) => {
    const throughRoundId = new URL(url, "https://localhost").searchParams.get("throughRoundId");
    return Response.json({
      seasonName: season.name,
      rounds: [round],
      roundId: null,
      throughRoundId,
      entries: [
        {
          position: 1,
          displayName: "Ada",
          points: throughRoundId ? 10 : 20,
          exactScores: 1,
          correctOutcomes: 1,
          settledPredictions: 1,
          isCurrentPlayer: false,
        },
      ],
    });
  });
  const writeText = vi.fn().mockRejectedValueOnce(new Error("Clipboard unavailable"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.useFakeTimers({ now: new Date("2024-09-19T20:45:00Z"), toFake: ["Date"] });
  render(<AdminRankingShare workspace={workspace} refreshCount={0} onSessionExpired={vi.fn()} />);
  const panel = within(screen.getByRole("region", { name: "Ranking do udostępnienia" }));
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(panel.getByRole("button", { name: "Pokaż podgląd" }));
  expect(await panel.findByText("20 pkt")).toBeInTheDocument();
  const scope = panel.getByRole("combobox", { name: "Zakres rankingu" });
  chooseOption(scope, "Do rundy 1");
  expect(panel.getByRole("button", { name: "Kopiuj ranking" })).toBeDisabled();
  expect(await panel.findByText("10 pkt")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenLastCalledWith(
    `${endpoint}?throughRoundId=${round.id}`,
    expect.objectContaining({ cache: "no-store" }),
  );
  const copy = panel.getByRole("button", { name: "Kopiuj ranking" });
  fireEvent.click(copy);
  const manual = await panel.findByRole("textbox", { name: "Skopiuj tekst ręcznie" });
  const expected =
    "Ranking LMuML · Sezon testowy\nDo rundy 1, stan z 19.09.2024, 22:45\n\n1. Ada — 10 pkt | Dokładne: 1 | 1/X/2: 1";
  expect(manual).toHaveValue(expected);
  fireEvent.click(copy);
  expect(await panel.findByText("Ranking skopiowany do schowka.")).toBeInTheDocument();
  expect(writeText).toHaveBeenLastCalledWith(expected);
});

it("refreshes an open ranking preview together with the panel", async () => {
  const season = { code: "sample-2024", name: "Sezon testowy" };
  let points = 10;
  let answerRanking = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/admin/rounds/seasons") return Response.json([season]);
      if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: season.code });
      if (url.endsWith("/sync-status")) {
        return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
      }
      if (url.endsWith("/ranking")) {
        if (points > 10) await new Promise<void>((resolve) => (answerRanking = resolve));
        return Response.json({
          seasonName: season.name,
          rounds: [],
          roundId: null,
          throughRoundId: null,
          entries: [
            {
              position: 1,
              displayName: "Ada",
              points,
              exactScores: 1,
              correctOutcomes: 1,
              settledPredictions: 1,
              isCurrentPlayer: false,
            },
          ],
        });
      }
      return Response.json({ season, nextNumber: 1, groups: [], rounds: [] });
    }),
  );
  render(<TestRoundsWorkspace onSessionExpired={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Pokaż podgląd" }));
  expect(await screen.findByText("10 pkt")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Kopiuj ranking" })).toBeEnabled();

  points = 14;
  fireEvent.click(screen.getByRole("button", { name: "Odśwież dane" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Kopiuj ranking" })).toBeDisabled(),
  );
  answerRanking();
  expect(await screen.findByText("14 pkt")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Kopiuj ranking" })).toBeEnabled();
});

it("saves full blocks selected across phase filters and publishes only after confirmation", async () => {
  const roundId = "40000000-0000-0000-0000-000000000001";
  const firstId = "30000000-0000-0000-0000-000000000001";
  const secondId = "30000000-0000-0000-0000-000000000002";
  const finalId = "30000000-0000-0000-0000-000000000003";
  const season = { code: "sample-2024", name: "Sezon testowy" };
  const workspace: RoundWorkspace = {
    season,
    nextNumber: 1,
    groups: [
      {
        key: "first",
        label: "1/8 finału — pierwsze mecze",
        tournamentRound: "Round of 16",
        matches: [
          {
            id: firstId,
            kickoffAt: "2025-03-04T20:00:00Z",
            homeTeam: "Inter",
            awayTeam: "Arsenal",
          },
        ],
        assignedRoundId: null,
      },
      {
        key: "second",
        label: "1/8 finału — rewanże",
        tournamentRound: "Round of 16",
        matches: [
          {
            id: secondId,
            kickoffAt: "2025-03-11T20:00:00Z",
            homeTeam: "Arsenal",
            awayTeam: "Inter",
          },
        ],
        assignedRoundId: null,
      },
      {
        key: "final",
        label: "Finał",
        tournamentRound: "Final",
        matches: [
          {
            id: finalId,
            kickoffAt: "2025-05-31T19:00:00Z",
            homeTeam: "Paris Saint Germain",
            awayTeam: "Inter",
          },
        ],
        assignedRoundId: null,
      },
    ],
    rounds: [],
    problems: [],
    calendar: [
      { tournamentRound: "Round of 16", label: "1/8 finału", dates: ["2025-03-04", "2025-03-11"] },
      { tournamentRound: "Quarter-finals", label: "Ćwierćfinały", dates: ["2025-04-08"] },
      { tournamentRound: "Final", label: "Finał", dates: ["2025-05-31"] },
    ],
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/rounds/seasons") return Response.json([season]);
    if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: null });
    if (url === `/api/admin/seasons/${season.code}/sync-status`) {
      return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
    }
    if (url === "/api/admin/rounds?season=sample-2024") return Response.json(workspace);
    if (url === "/api/admin/rounds" && init?.method === "POST") {
      workspace.nextNumber = 2;
      workspace.groups.forEach((group) => {
        group.assignedRoundId = roundId;
      });
      workspace.rounds.push({
        id: roundId,
        number: 1,
        name: "Runda 1",
        status: RoundStatus.Draft,
        groupKeys: ["first", "second", "final"],
        matchCount: 3,
        publishedAt: null,
        awaitingFinal: false,
        pendingFinalMatch: null,
        firstKickoffAt: workspace.groups[0].matches[0].kickoffAt,
      });
      return new Response(null, { status: 201 });
    }
    if (url === `/api/admin/rounds/${roundId}/publish` && init?.method === "POST") {
      workspace.rounds[0].status = RoundStatus.Published;
      return Response.json(workspace.rounds[0]);
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);

  render(<TestRoundsWorkspace onSessionExpired={vi.fn()} />);
  await screen.findByRole("checkbox", { name: /pierwsze mecze/ });
  const phase = screen.getByRole("combobox", { name: "Etap rozgrywek" });
  expect(phase).toHaveValue("");
  chooseOption(phase, "1/8 finału");
  expect(screen.getByText("Daty etapu w kalendarzu API-Football")).toBeInTheDocument();
  expect(screen.getByText("4 mar 2025", { selector: "time" })).toHaveAttribute(
    "datetime",
    "2025-03-04",
  );
  fireEvent.click(screen.getByRole("checkbox", { name: /pierwsze mecze/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /rewanże/ }));
  chooseOption(phase, "Ćwierćfinały");
  expect(screen.getByText("Brak gotowych bloków dla tego etapu.")).toBeInTheDocument();
  expect(screen.getByText("8 kwi 2025", { selector: "time" })).toHaveAttribute(
    "datetime",
    "2025-04-08",
  );
  chooseOption(phase, "Finał");
  expect(screen.queryByRole("checkbox", { name: /pierwsze mecze/ })).not.toBeInTheDocument();
  expect(screen.getByText("Wybrane w innych etapach (2)")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Finał" }));
  expect(screen.getByRole("spinbutton", { name: "Numer rundy" })).toHaveValue(1);
  fireEvent.click(screen.getByRole("button", { name: "Zapisz szkic" }));

  const publish = await screen.findByRole("button", { name: "Opublikuj rundę" });
  expect(screen.getByRole("heading", { name: "Runda 1" })).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /pierwsze mecze/ })).toBeDisabled();
  const [, createRequest] = fetchMock.mock.calls.find(([url]) => url === "/api/admin/rounds")!;
  expect(new Headers(createRequest?.headers).get("X-CSRF-TOKEN")).toBe("test-csrf");
  expect(JSON.parse(String(createRequest?.body))).toEqual({
    seasonCode: season.code,
    number: 1,
    groups: [
      { key: "first", matchIds: [firstId] },
      { key: "second", matchIds: [secondId] },
      { key: "final", matchIds: [finalId] },
    ],
  });

  fireEvent.click(publish);
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(season.name);
  expect(dialog).toHaveTextContent("Publikacji nie można cofnąć.");
  expect(dialog).toHaveTextContent("minął termin rozpoczęcia 3 z 3 spotkań");
  expect(dialog).toHaveTextContent("cała runda pozostanie szkicem");
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/publish"))).toBe(false);
  fireEvent.click(within(dialog).getByRole("button", { name: "Opublikuj rundę" }));
  await waitFor(() => expect(screen.getByText("Opublikowana")).toBeInTheDocument());
  expect(screen.getByText(`${workspace.rounds[0].name} została opublikowana.`)).toBeInTheDocument();
});

function savedRoundWorkspace(
  status: RoundStatus,
  kickoffs: (string | null)[],
  firstKickoffAt: string | null,
): RoundWorkspace {
  const roundId = "40000000-0000-0000-0000-000000000001";
  const match = (kickoffAt: string | null, index: number) => ({
    id: `30000000-0000-0000-0000-00000000000${index}`,
    kickoffAt,
    homeTeam: "Inter",
    awayTeam: "Arsenal",
  });
  const group = (key: string, assignedRoundId: string | null, matches: (string | null)[]) => ({
    key,
    label: key,
    tournamentRound: key,
    assignedRoundId,
    matches: matches.map(match),
  });
  return {
    season: { code: "sample-2026", name: "Sezon testowy" },
    nextNumber: 2,
    problems: [],
    calendar: [],
    groups: [
      group("other", null, ["2026-09-15T19:00:00Z"]),
      group("semi-finals", roundId, kickoffs),
      group("final", roundId, []),
    ],
    rounds: [
      {
        id: roundId,
        number: 1,
        name: "Runda 1",
        status,
        groupKeys: ["semi-finals", "final"],
        matchCount: kickoffs.length,
        publishedAt: null,
        awaitingFinal: true,
        pendingFinalMatch: null,
        firstKickoffAt,
      },
    ],
  };
}

it("shows the deadline of the server, which skips a called off match with an old date", () => {
  vi.useFakeTimers({ now: new Date("2026-12-27T12:00:00Z"), toFake: ["Date"] });
  const workspace = savedRoundWorkspace(
    RoundStatus.Draft,
    [null, "2026-12-30T20:00:00Z", "2026-12-29T17:45:00Z", "2026-12-12T20:00:00Z"],
    "2026-12-29T17:45:00Z",
  );
  render(<SavedRounds workspace={workspace} busy={false} onAction={vi.fn()} />);

  const deadline =
    "Pierwszy mecz według terminarza: 29.12.2026, 18:45. Po tym terminie rundy nie da się opublikować.";
  expect(screen.getByRole("listitem")).toHaveTextContent(deadline);
  fireEvent.click(screen.getByRole("button", { name: "Opublikuj rundę" }));
  expect(screen.getByRole("dialog")).toHaveTextContent(deadline);
  expect(screen.getByRole("dialog")).not.toHaveTextContent("minął termin");
});

it.each([
  ["a draft without known kickoffs", RoundStatus.Draft, null],
  ["a published round", RoundStatus.Published, "2026-12-29T17:45:00Z"],
])("omits the publication deadline for %s", (_, status, kickoffAt) => {
  const workspace = savedRoundWorkspace(status, [kickoffAt], kickoffAt);
  render(<SavedRounds workspace={workspace} busy={false} onAction={vi.fn()} />);
  expect(screen.getByRole("listitem")).not.toHaveTextContent(/Pierwszy mecz|Invalid Date/);
});

it.each([
  [RoundConflictCode.StaleDraft, /Skład bloku zmienił się od zapisu.*usuń szkic/],
  [
    RoundConflictCode.MatchStarted,
    /Mecz już się rozpoczął.*Nie dodano żadnego meczu.*nie można opublikować nawet częściowo/,
  ],
] as const)("explains %s and lets the administrator rebuild the draft", async (code, message) => {
  const season = { code: "sample-2024", name: "Sezon testowy" };
  const roundId = "40000000-0000-0000-0000-000000000001";
  const key = "round:League Stage - 1";
  const first = {
    id: "30000000-0000-0000-0000-000000000001",
    kickoffAt: "2025-03-04T20:00:00Z",
    homeTeam: "Inter",
    awayTeam: "Arsenal",
  };
  const added = { ...first, id: "30000000-0000-0000-0000-000000000002", homeTeam: "PSG" };
  const draft = {
    id: roundId,
    number: 1,
    name: "Runda 1",
    status: RoundStatus.Draft,
    groupKeys: [key],
    matchCount: 1,
    publishedAt: null,
    awaitingFinal: false,
    pendingFinalMatch: null,
  };
  let discarded = false;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/rounds/seasons") return Response.json([season]);
    if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: null });
    if (url.endsWith("/sync-status")) {
      return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
    }
    if (url === `/api/admin/rounds?season=${season.code}`) {
      const workspace: RoundWorkspace = {
        season,
        nextNumber: discarded ? 1 : 2,
        rounds: discarded ? [] : [draft],
        problems: [],
        calendar: [],
        groups: [
          {
            key,
            label: "Faza ligowa · kolejka 1",
            tournamentRound: "League Stage - 1",
            matches: discarded ? [first, added] : [first],
            assignedRoundId: discarded ? null : roundId,
          },
        ],
      };
      return Response.json(workspace);
    }
    if (url === `/api/admin/rounds/${roundId}/publish`) {
      return Response.json({ code }, { status: 409 });
    }
    if (url === `/api/admin/rounds/${roundId}` && init?.method === "DELETE") {
      discarded = true;
      return new Response(null, { status: 204 });
    }
    if (url === "/api/admin/rounds" && init?.method === "POST") {
      return new Response(null, { status: 201 });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<TestRoundsWorkspace onSessionExpired={vi.fn()} />);

  async function confirmAction(label: string) {
    fireEvent.click(await screen.findByRole("button", { name: label }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: label }));
  }

  await confirmAction("Opublikuj rundę");
  expect(await screen.findByText(message)).toHaveAttribute("role", "alert");
  expect(screen.getByRole("button", { name: "Opublikuj rundę" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Odśwież dane" }));
  await confirmAction("Usuń szkic");
  const block = () => screen.getByRole("checkbox", { name: "Faza ligowa · kolejka 1" });
  await waitFor(() => expect(block()).toBeEnabled());
  fireEvent.click(block());
  fireEvent.click(screen.getByRole("button", { name: "Zapisz szkic" }));
  await waitFor(() => {
    const create = fetchMock.mock.calls.find(([url]) => url === "/api/admin/rounds");
    expect(JSON.parse(String(create?.[1]?.body))).toEqual({
      seasonCode: season.code,
      number: 1,
      groups: [{ key, matchIds: [first.id, added.id] }],
    });
  });
});

it("changes the active season with confirmation and preserves the last verified choice after an error", async () => {
  const previous = { code: "sample-2024", name: "Sezon archiwalny" };
  const next = { code: "sample-2025", name: "Nowy sezon" };
  let activeCode = previous.code;
  let failWrite = true;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/rounds/seasons") return Response.json([previous, next]);
    if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: activeCode });
    if (url.endsWith("/sync-status")) {
      return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
    }
    if (url === "/api/admin/seasons/active" && init?.method === "PUT") {
      if (failWrite) return new Response(null, { status: 503 });
      activeCode = next.code;
      return Response.json({ seasonCode: activeCode });
    }
    if (url.startsWith("/api/admin/rounds?season=")) {
      const season = url.endsWith(next.code) ? next : previous;
      return Response.json({ season, nextNumber: 1, groups: [], rounds: [] });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  render(<TestRoundsWorkspace onSessionExpired={vi.fn()} />);
  const setting = await screen.findByRole("region", { name: "Aktywny sezon dla graczy" });
  const trigger = within(setting).getByRole("button", { name: "Ustaw jako aktywny" });
  const activeLabel = within(setting).getByRole("status");
  await waitFor(() => expect(activeLabel).toHaveTextContent(previous.name));
  expect(trigger).toBeDisabled();

  chooseOption(screen.getByRole("combobox", { name: "Sezon" }), next.name);
  fireEvent.click(trigger);
  let dialog = await screen.findByRole("dialog", { name: "Zmienić aktywny sezon?" });
  expect(
    within(dialog).getByText(`Po otwarciu aplikacji gracze zobaczą sezon „${next.name}”.`),
  ).toBeInTheDocument();
  const writes = () => fetchMock.mock.calls.filter(([url]) => url === "/api/admin/seasons/active");
  expect(writes()).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole("button", { name: "Anuluj" }));
  expect(writes()).toHaveLength(0);

  fireEvent.click(trigger);
  dialog = await screen.findByRole("dialog", { name: "Zmienić aktywny sezon?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Ustaw jako aktywny" }));
  expect(await within(setting).findByRole("alert")).toHaveTextContent("potwierdzić zmiany");
  expect(activeLabel).toHaveTextContent(previous.name);
  expect(writes()).toHaveLength(1);
  const [, request] = writes()[0];
  expect(request?.method).toBe("PUT");
  expect(new Headers(request?.headers).get("X-CSRF-TOKEN")).toBe("test-csrf");
  expect(JSON.parse(String(request?.body))).toEqual({ seasonCode: next.code });

  fireEvent.click(within(setting).getByRole("button", { name: "Sprawdź ustawienie" }));
  await waitFor(() => expect(trigger).toBeEnabled());
  failWrite = false;
  fireEvent.click(trigger);
  dialog = await screen.findByRole("dialog", { name: "Zmienić aktywny sezon?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Ustaw jako aktywny" }));
  await waitFor(() => expect(activeLabel).toHaveTextContent(next.name));
  expect(within(setting).queryByRole("alert")).not.toBeInTheDocument();
  expect(writes()).toHaveLength(2);
});

it("loads synchronization for the selected season and refreshes it independently of rounds", async () => {
  const first = { code: "first-2025", name: "Pierwszy sezon" };
  const second = { code: "second-2026", name: "Drugi sezon" };
  const capturedAt = "2026-11-24T19:00:00Z";
  let secondStatus = 503;
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/admin/rounds/seasons") return Response.json([first, second]);
    if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: null });
    if (url.startsWith("/api/admin/rounds?season=")) {
      const season = url.endsWith(second.code) ? second : first;
      return Response.json({ season, nextNumber: 1, groups: [], rounds: [] });
    }
    if (url === `/api/admin/seasons/${first.code}/sync-status`) {
      return Response.json({
        lastSuccessfulAt: capturedAt,
        lastAttempt: {
          startedAt: "2026-11-24T19:15:00Z",
          finishedAt: "2026-11-24T19:16:00Z",
          outcome: "FAILED",
        },
      });
    }
    if (url === `/api/admin/seasons/${second.code}/sync-status`) {
      return secondStatus === 200
        ? Response.json({ lastSuccessfulAt: null, lastAttempt: null })
        : new Response(null, { status: secondStatus });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  const onSessionExpired = vi.fn();
  render(<TestRoundsWorkspace onSessionExpired={onSessionExpired} />);

  const panel = () => within(screen.getByRole("region", { name: "Synchronizacja wyników" }));
  await screen.findByRole("region", { name: "Synchronizacja wyników" });
  expect(await panel().findByText("Nieudana")).toBeInTheDocument();
  expect(panel().getAllByRole("time")[0]).toHaveAttribute("datetime", capturedAt);

  chooseOption(screen.getByRole("combobox", { name: "Sezon" }), second.name);
  expect(await panel().findByRole("alert")).toHaveTextContent("Nie udało się wczytać statusu");
  expect(panel().queryByText("Nieudana")).not.toBeInTheDocument();

  secondStatus = 200;
  fireEvent.click(panel().getByRole("button", { name: "Odśwież status" }));
  expect(await panel().findByText("Brak danych o pobraniu")).toBeInTheDocument();
  expect(panel().queryByText(/próba automatyczna/)).not.toBeInTheDocument();
  expect(
    fetchMock.mock.calls.filter(([url]) => url === `/api/admin/rounds?season=${second.code}`),
  ).toHaveLength(1);

  secondStatus = 401;
  fireEvent.click(panel().getByRole("button", { name: "Odśwież status" }));
  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
});

it("rejects round workspace data returned for a different season", async () => {
  const requested = { code: "first-2025", name: "Wybrany sezon" };
  const other = { code: "other-2026", name: "Inny sezon" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/admin/rounds/seasons") return Response.json([requested, other]);
      if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: null });
      if (url === "/api/admin/rounds?season=first-2025") {
        return Response.json({ season: other, nextNumber: 1, groups: [], rounds: [] });
      }
      if (url === "/api/admin/seasons/first-2025/sync-status") {
        return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
      }
      throw new Error("Unexpected request " + url);
    }),
  );
  render(<TestRoundsWorkspace onSessionExpired={vi.fn()} />);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Nie udało się wczytać bloków i kolejek.",
  );
  expect(screen.queryByRole("heading", { name: "Nowa runda" })).not.toBeInTheDocument();
});

it("recovers automatically when polling a pending sync hits a transient error", async () => {
  vi.useFakeTimers();
  try {
    const statusResponse = (state: ManualSyncState) =>
      Response.json({
        lastSuccessfulAt: null,
        lastAttempt: null,
        manual: {
          available: true,
          requests: [{ kind: ManualSyncKind.Results, state, changedAt: "2026-11-29T18:00:00Z" }],
        },
      });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse(ManualSyncState.Queued))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(statusResponse(ManualSyncState.Succeeded));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <SeasonSyncStatusPanel
        seasonCode="api-football-2-2026"
        csrfToken="test-csrf"
        onSessionExpired={vi.fn()}
      />,
    );
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText(/W kolejce/)).toBeInTheDocument();

    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByRole("alert")).toHaveTextContent("Pokazuję ostatni odczyt.");
    expect(screen.getByText(/W kolejce/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pobierz tabelę" })).toBeDisabled();

    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText(/Ukończono/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pobierz tabelę" })).toBeEnabled();

    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it("retries when the first status request after queue acceptance fails", async () => {
  vi.useFakeTimers();
  try {
    const statusResponse = (requests: unknown[]) =>
      Response.json({
        lastSuccessfulAt: null,
        lastAttempt: null,
        manual: { available: true, requests },
      });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse([]))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        statusResponse([
          {
            kind: ManualSyncKind.Standings,
            state: ManualSyncState.Queued,
            changedAt: "2026-11-29T18:00:00Z",
          },
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <SeasonSyncStatusPanel
        seasonCode="api-football-2-2026"
        csrfToken="test-csrf"
        onSessionExpired={vi.fn()}
      />,
    );
    await act(async () => vi.advanceTimersByTimeAsync(0));
    fireEvent.click(screen.getByRole("button", { name: "Pobierz tabelę" }));
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Dodano synchronizację do kolejki.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Pokazuję ostatni odczyt.");

    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText(/W kolejce/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } finally {
    vi.useRealTimers();
  }
});
