import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManualSyncState } from "../api/admin-rounds";
import { SeasonSyncStatusPanel } from "./SeasonSyncStatusPanel";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderStatus(skippedFixtures?: { count: number; matches: string[] }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        lastSuccessfulAt: "2026-12-08T03:00:00Z",
        lastAttempt: null,
        skippedFixtures,
        manual: {
          available: true,
          requests: [{ kind: "RESULTS", state: "SUCCEEDED", changedAt: "2026-12-08T03:00:01Z" }],
        },
      }),
    ),
  );
  render(
    <SeasonSyncStatusPanel
      seasonCode="api-football-2-2026"
      csrfToken="test-csrf"
      onSessionExpired={vi.fn()}
    />,
  );
}

it("says how many matches the last download skipped and what happens to them", async () => {
  renderStatus({ count: 2, matches: ["Bayern – Arsenal"] });
  expect(
    (await screen.findByText(/Mecze pominięte przy ostatnim pobraniu/)).closest("p"),
  ).toHaveTextContent(
    "Mecze pominięte przy ostatnim pobraniu terminarza: 2. Pozostałe zapisano. " +
      "Pominięte wrócą same przy następnym pobraniu, gdy dostawca poda poprawne dane. " +
      "Ostatnie pobranie nie potwierdziło: Bayern – Arsenal.",
  );
  expect(screen.getByText(/Ukończono/)).toBeInTheDocument();
});

it("does not name matches that the server could not recognise", async () => {
  renderStatus({ count: 1, matches: [] });
  expect(await screen.findByText(/terminarza: 1\./)).toBeInTheDocument();
  expect(screen.queryByText(/nie potwierdziło/)).not.toBeInTheDocument();
});

it.each([undefined, { count: 0, matches: [] }])(
  "says nothing after a complete download",
  async (skippedFixtures) => {
    renderStatus(skippedFixtures);
    expect(await screen.findByText(/Ukończono/)).toBeInTheDocument();
    expect(screen.queryByText(/pominięte/i)).not.toBeInTheDocument();
  },
);

describe("a manual download", () => {
  const changedAt = "2026-12-08T18:00:00Z";

  function renderManual(state: ManualSyncState, { available = true, manualReserved = 0 } = {}) {
    vi.useFakeTimers({ now: new Date("2026-12-08T18:05:00Z"), toFake: ["Date"] });
    const answer = {
      lastSuccessfulAt: null,
      lastAttempt: null,
      manual: { available, requests: [{ kind: "RESULTS", state, changedAt }] },
      monitor: {
        manualReserved,
        manualCap: 4,
        proReserved: 0,
        proCap: 1874,
        batchSize: 1,
        coverage: { finished: 0, lineups: 0, events: 0, statistics: 0, players: 0, eligible: 0 },
        account: null,
        days: [],
        forecast: null,
        incidents: [],
        endpoints: [],
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST" ? new Response(null, { status: 202 }) : Response.json(answer),
      ),
    );
    const onResultsImported = vi.fn();
    render(
      <SeasonSyncStatusPanel
        seasonCode="api-football-2-2026"
        csrfToken="test-csrf"
        onSessionExpired={vi.fn()}
        onResultsImported={onResultsImported}
      />,
    );
    return {
      onResultsImported,
      /** Returning to the tab reads the status again. */
      async change(next: ManualSyncState) {
        answer.manual.requests = [{ kind: "RESULTS", state: next, changedAt }];
        await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
      },
    };
  }

  it.each([
    { state: ManualSyncState.Failed, advice: /Pobranie nieudane.*Spróbuj ponownie\./ },
    { state: ManualSyncState.Limited, advice: /Dzienny limit odnowi się o 1:00\./ },
    {
      state: ManualSyncState.Queued,
      available: false,
      advice: /W kolejce.*Uruchom go na serwerze/,
    },
  ])("that is $state says what to do next", async ({ state, available, advice }) => {
    renderManual(state, { available });
    expect(await screen.findByText(advice)).toBeVisible();
  });

  it("cannot start above the daily limit", async () => {
    renderManual(ManualSyncState.Succeeded, { manualReserved: 4 });
    expect(await screen.findByText(/limit ręcznych pobrań\. Odnowi się o 1:00\./)).toBeVisible();
    expect(screen.getByRole("button", { name: "Pobierz wyniki" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pobierz tabelę" })).toBeDisabled();
  });

  it("reports new results once, when a download seen here ends", async () => {
    const panel = renderManual(ManualSyncState.Succeeded);
    fireEvent.click(await screen.findByRole("button", { name: "Pobierz wyniki" }));
    expect(panel.onResultsImported).not.toHaveBeenCalled();

    await panel.change(ManualSyncState.Running);
    expect(await screen.findByText(/Trwa pobieranie/)).toBeVisible();
    await panel.change(ManualSyncState.Succeeded);
    expect(await screen.findByText(/Ukończono/)).toBeVisible();
    expect(panel.onResultsImported).toHaveBeenCalledOnce();
    expect(screen.queryByText("Dodano synchronizację do kolejki.")).toBeNull();
    await panel.change(ManualSyncState.Succeeded);
    expect(panel.onResultsImported).toHaveBeenCalledOnce();
  });
});
