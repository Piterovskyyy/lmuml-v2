import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PredictionHistoryDialog } from "./PredictionHistoryDialog";

afterEach(() => vi.unstubAllGlobals());

it("lets the keyboard reach the list, so the arrows can scroll a long history", async () => {
  const change = {
    homeName: "FC Północ",
    awayName: "Goście",
    homeGoals: 2,
    awayGoals: 1,
    action: "SAVED",
    recordedAt: "2026-10-21T18:00:00Z",
  };
  vi.stubGlobal("fetch", async () => Response.json([change, change]));
  render(
    <PredictionHistoryDialog
      refreshSession={() => {}}
      playerId="gracz"
      roundId="runda"
      roundName="Runda 1"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Historia typów" }));
  const list = await screen.findByRole("list", { name: "Zmiany typów" });
  expect(list).toHaveAttribute("tabindex", "0");
});
