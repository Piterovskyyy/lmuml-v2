import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ConfirmPredictionWithdrawal } from "./ConfirmPredictionWithdrawal";

it("confirms only the versions shown when the withdrawal dialog was opened", () => {
  const initial = [{ matchId: "match", expectedRevision: "original" }];
  const updated = [{ matchId: "match", expectedRevision: "updated" }];
  const onWithdraw = vi.fn();
  const props = { label: "Wycofaj typ", busy: false, onWithdraw };
  const { rerender } = render(
    <ConfirmPredictionWithdrawal {...props} description="Zapis 2 : 1" withdrawals={initial} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Wycofaj typ" }));
  rerender(
    <ConfirmPredictionWithdrawal {...props} description="Zapis 3 : 1" withdrawals={updated} />,
  );

  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Zapis 2 : 1")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Wycofaj typ" }));
  expect(onWithdraw).toHaveBeenCalledExactlyOnceWith(initial);
});
