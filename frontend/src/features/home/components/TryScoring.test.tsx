import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { TryScoring } from "./TryScoring";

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
