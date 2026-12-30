import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDialogHistory } from "./use-dialog-history";

const start = { page: "start" };

function TestDialog({ name, children }: { name: string; children?: ReactNode }) {
  const { open, changeOpen } = useDialogHistory();
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger>Open {name}</DialogTrigger>
      <DialogContent>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>Details</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const openDialog = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name: `Open ${name}` }));
  expect(screen.getByRole("dialog", { name })).toBeVisible();
};
const shown = (name: string) => screen.queryByRole("dialog", { name });

// jsdom moves through the history asynchronously, like a browser.
async function travel(steps: number) {
  await act(async () => {
    const arrived = new Promise((resolve) =>
      window.addEventListener("popstate", resolve, { once: true }),
    );
    window.history.go(steps);
    await arrived;
  });
}

beforeEach(() => {
  window.history.pushState({ page: "before" }, "", "/#start");
  window.history.pushState(start, "", "/#tabela");
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

it("closes the dialog on Back, reopens it on Forward and keeps the address", async () => {
  render(<TestDialog name="Club" />);
  openDialog("Club");
  expect(window.location.hash).toBe("#tabela");

  await travel(-1);
  expect(shown("Club")).toBeNull();
  expect(window.location.hash).toBe("#tabela");
  expect(window.history.state).toEqual(start);

  await travel(1);
  expect(shown("Club")).toBeVisible();
  await travel(-1);
  expect(shown("Club")).toBeNull();
  await travel(-1);
  expect(window.location.hash).toBe("#start");
});

it.each([
  ["the close button", () => fireEvent.click(screen.getByRole("button", { name: "Zamknij" }))],
  ["Escape", () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })],
  [
    "the backdrop",
    () => {
      const backdrop = document.querySelector('[data-slot="dialog-overlay"]')!;
      fireEvent.pointerDown(backdrop, { button: 0, pointerType: "mouse" });
      fireEvent.click(backdrop);
    },
  ],
])("leaves no extra history entry after closing with %s", async (_, close) => {
  render(<TestDialog name="Club" />);
  openDialog("Club");
  // Radix starts to listen for presses outside after the click that opened the dialog.
  await act(async () => new Promise((resolve) => setTimeout(resolve)));

  close();
  expect(shown("Club")).toBeNull();
  await waitFor(() => expect(window.history.state).toEqual(start));
  await travel(-1);
  expect(window.location.hash).toBe("#start");
  expect(shown("Club")).toBeNull();
});

it("closes a dialog opened from another dialog one at a time", async () => {
  render(
    <TestDialog name="Club">
      <TestDialog name="Match" />
    </TestDialog>,
  );
  openDialog("Club");
  openDialog("Match");

  await travel(-1);
  expect(shown("Match")).toBeNull();
  expect(shown("Club")).toBeVisible();

  openDialog("Match");
  fireEvent.keyDown(screen.getByRole("dialog", { name: "Match" }), { key: "Escape" });
  expect(shown("Match")).toBeNull();
  await waitFor(() => expect(window.history.state.dialogs).toHaveLength(1));
  expect(shown("Club")).toBeVisible();

  await travel(-1);
  expect(shown("Club")).toBeNull();
  expect(window.history.state).toEqual(start);

  // Forward all the way must not leave the page without the dialog that the entry stands for.
  await travel(1);
  await travel(1);
  expect(shown("Club")).toBeVisible();
});

it.each(["Club", "Match"])("closes %s at once after a reload with Club open", async (name) => {
  const dialogs = () => (
    <>
      <TestDialog name="Club" />
      <TestDialog name="Match" />
    </>
  );
  const load = vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(1000);
  const { rerender } = render(dialogs());
  openDialog("Club");
  const open = window.history.state;
  await travel(-1);
  // A reload keeps the entry and closes the dialog. Triggers get the same ids from useId again.
  window.history.pushState(open, "");
  load.mockReturnValue(2000);
  rerender(dialogs());

  openDialog(name);
  fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
  await waitFor(() => expect(window.history.state).toEqual(open));
  expect(screen.queryByRole("dialog")).toBeNull();

  openDialog(name);
  await travel(-1);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(window.location.hash).toBe("#tabela");

  // The entry from before the reload shows nothing. The page itself is one step further back.
  await travel(-1);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(window.history.state).toEqual(start);
  expect(window.location.hash).toBe("#tabela");
});

it("closes the dialog when the page changes under it", async () => {
  render(<TestDialog name="Club" />);
  openDialog("Club");
  await travel(-2);
  expect(window.location.hash).toBe("#start");
  expect(shown("Club")).toBeNull();
});

it("still opens and closes when the browser refuses to write the history", () => {
  vi.spyOn(window.history, "pushState").mockImplementation(() => {
    throw new DOMException("Too many calls", "SecurityError");
  });
  const back = vi.spyOn(window.history, "back");
  render(<TestDialog name="Club" />);
  openDialog("Club");
  fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
  expect(shown("Club")).toBeNull();
  expect(back).not.toHaveBeenCalled();
});
