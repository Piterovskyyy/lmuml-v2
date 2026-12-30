import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClubProfileDialog } from "./ClubProfileDialog";

const row = {
  position: 1,
  team: { id: "10000000-0000-4000-8000-000000000001", name: "FC Północ", logoUrl: null },
  played: 3,
  won: 3,
  drawn: 0,
  lost: 0,
  goalsFor: 7,
  goalsAgainst: 1,
  goalDifference: 6,
  points: 9,
};

function openProfile() {
  const { container } = render(
    <div id="main-content">
      <main tabIndex={-1}>
        <ClubProfileDialog row={row} seasonCode="demo-2026" competitionLabel="Liga" />
      </main>
    </div>,
  );
  const trigger = screen.getByRole("button", { name: "Profil: FC Północ" });
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "FC Północ" })).toBeVisible();
  return { trigger, page: container.querySelector("main")! };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 503 })),
  );
  window.history.pushState(null, "", "/#start");
  window.history.pushState(null, "", "/#tabela");
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("closes the club on Back and stays on the table", async () => {
  const { trigger } = openProfile();
  act(() => window.history.back());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(window.location.hash).toBe("#tabela");
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("closes the club when the page changes and focuses the new page", async () => {
  const { page } = openProfile();
  act(() => window.history.go(-2));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(window.location.hash).toBe("#start");
  await waitFor(() => expect(page).toHaveFocus());
});
