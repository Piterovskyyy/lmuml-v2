import { act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import page from "../index.html?raw";
// Loads the whole app before the test starts, so a busy machine does not use up its time limit.
import "./app/App";

afterEach(() => vi.unstubAllGlobals());

it("tells an old phone what to update until the app replaces the message", async () => {
  // A browser that cannot read the app runs no script, so the message is a part of the page.
  const { body } = new DOMParser().parseFromString(page, "text/html");
  document.body.innerHTML = body.innerHTML;
  const root = document.getElementById("root")!;
  expect(root).toHaveTextContent("Wczytuję LMuML…");
  expect(root).toHaveTextContent("iOS 16.4");

  vi.stubGlobal("fetch", () => new Promise(() => {}));
  await act(() => import("./main"));
  expect(root).toHaveTextContent("Niezależna aplikacja kibiców");
  expect(root).not.toHaveTextContent("iOS 16.4");
});
