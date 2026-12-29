import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import { homeMatch, homeRound, inExtraTime } from "@/test/home-server";
import { TryScoring } from "./TryScoring";

it("names the score after 90 minutes when a match went on", () => {
  const match = homeMatch(1, "Arsenal", "2026-10-21T17:00:00Z", MatchState.Live, [1, 0]);
  const { rerender } = render(<TryScoring rounds={[homeRound(1, [match])]} />);
  expect(screen.getByText("Trwa, 30. min")).toBeVisible();

  const extraTime = inExtraTime(match, [1, 1], [2, 1]);
  rerender(<TryScoring rounds={[homeRound(1, [extraTime])]} />);
  expect(screen.getByText("Trwa, wynik po 90 min")).toBeVisible();

  const status = {
    ...match.status,
    state: MatchState.Finished,
    finishType: FinishType.ExtraTime,
  };
  rerender(<TryScoring rounds={[homeRound(1, [{ ...extraTime, status }])]} />);
  expect(screen.getByText("Ostatni mecz, wynik po 90 min")).toBeVisible();
});

it("keeps the suggested goals selected after a tap so the next digit replaces them", async () => {
  render(<TryScoring rounds={[]} />);
  for (const goals of screen.getAllByRole<HTMLInputElement>("textbox", { name: /^Typ na próbę/ })) {
    goals.focus();
    fireEvent.click(goals);
    // WebKit moves the caret once more after the click handlers.
    goals.setSelectionRange(1, 1);
    await waitFor(() => expect([goals.selectionStart, goals.selectionEnd]).toEqual([0, 1]));
  }
});
