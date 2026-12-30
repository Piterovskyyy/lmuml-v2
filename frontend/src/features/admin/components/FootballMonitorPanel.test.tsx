import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SeasonSyncStatusPanel } from "./SeasonSyncStatusPanel";
import type { FootballMonitor } from "../api/football-monitor";

afterEach(() => vi.unstubAllGlobals());
const path = "/api/admin/seasons/api-football-2-2024/sync-status";
function setup(overrides: Partial<FootballMonitor>) {
  let queued = false;
  const monitor: FootballMonitor = {
    manualReserved: 0,
    manualCap: 4,
    proReserved: 24,
    proCap: 1874,
    batchSize: 1,
    coverage: { finished: 279, lineups: 30, events: 27, statistics: 7, players: 7, eligible: 272 },
    account: null,
    days: [],
    forecast: null,
    incidents: [],
    endpoints: [],
    ...overrides,
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === path)
      return Response.json({
        lastSuccessfulAt: null,
        lastAttempt: null,
        monitor,
        manual: {
          available: true,
          requests: queued
            ? [{ kind: "DETAILS", state: "QUEUED", changedAt: "2026-11-29T18:00:00Z" }]
            : [],
        },
      });
    if (url === path + "/DETAILS" && init?.method === "POST") {
      expect(new Headers(init.headers).get("X-CSRF-TOKEN")).toBe("test-csrf");
      queued = true;
      return new Response(null, { status: 202 });
    }
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <SeasonSyncStatusPanel
      seasonCode="api-football-2-2024"
      csrfToken="test-csrf"
      onSessionExpired={vi.fn()}
    />,
  );
  return fetchMock;
}

it("separates unknown account usage from empty local counters and queues one details job", async () => {
  const request = setup({});
  fireEvent.click(await screen.findByText("Centrum API-Football"));
  expect(screen.getByText(/Brak dzisiejszego odczytu/)).toBeInTheDocument();
  expect(screen.getAllByText("7 z 279")).toHaveLength(2);
  const button = screen.getByRole("button", { name: "Uzupełnij braki" });
  fireEvent.click(button);
  expect(await screen.findByText(/W kolejce/)).toBeInTheDocument();
  expect(button).toBeDisabled();
  expect(request.mock.calls.filter(([url]) => url.endsWith("/DETAILS"))).toHaveLength(1);
});

it("shows a real quota and disables backfill when the manual budget is exhausted", async () => {
  setup({
    account: { limit: 100, remaining: 79, observedAt: "2026-11-29T18:00:00Z" },
    manualReserved: 4,
  });
  fireEvent.click(await screen.findByText("Centrum API-Football"));
  expect(screen.getByText("21 z 100")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Uzupełnij braki" })).toBeDisabled();
});

it("names the live match details that the provider import rejected", async () => {
  setup({
    incidents: [
      {
        at: "2026-11-29T18:00:00Z",
        endpoint: "fixture_details",
        source: "PRO",
        outcome: "IMPORT_ERROR",
        httpStatus: null,
        retry: false,
      },
    ],
  });
  fireEvent.click(await screen.findByText("Centrum API-Football"));
  expect(screen.getByRole("listitem")).toHaveTextContent("Szczegóły meczuOdrzucony import");
});

it("tells a schedule with skipped matches apart from a rejected schedule", async () => {
  const incident = {
    at: "2026-11-29T18:00:00Z",
    source: "PRO",
    outcome: "IMPORT_ERROR",
    httpStatus: null,
    retry: false,
  } as const;
  setup({
    incidents: [
      { ...incident, endpoint: "skipped_fixtures" },
      { ...incident, endpoint: "fixtures" },
    ],
  });
  fireEvent.click(await screen.findByText("Centrum API-Football"));
  const [skipped, rejected] = screen.getAllByRole("listitem");
  expect(skipped).toHaveTextContent("Pominięte mecze w terminarzuPozostałe zapisano");
  expect(rejected).toHaveTextContent("TerminarzOdrzucony import");
});
