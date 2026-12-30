import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SeasonSyncStatusPanel } from "./SeasonSyncStatusPanel";

afterEach(() => vi.unstubAllGlobals());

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
      "Do tego czasu mogą mieć starą godzinę lub wynik: Bayern – Arsenal.",
  );
  expect(screen.getByText(/Ukończono/)).toBeInTheDocument();
});

it("does not name matches that the server could not recognise", async () => {
  renderStatus({ count: 1, matches: [] });
  expect(await screen.findByText(/terminarza: 1\./)).toBeInTheDocument();
  expect(screen.queryByText(/Do tego czasu/)).not.toBeInTheDocument();
});

it.each([undefined, { count: 0, matches: [] }])(
  "says nothing after a complete download",
  async (skippedFixtures) => {
    renderStatus(skippedFixtures);
    expect(await screen.findByText(/Ukończono/)).toBeInTheDocument();
    expect(screen.queryByText(/pominięte/i)).not.toBeInTheDocument();
  },
);
