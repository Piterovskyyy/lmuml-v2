import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PredictionScoreInputs } from "./PredictionScoreInputs";

const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView);
const elementFromPoint = vi.fn<(x: number, y: number) => Element | null>();

beforeEach(() => {
  scroll.mockClear();
  // This environment has no layout, so it does not implement the method.
  Object.defineProperty(document, "elementFromPoint", {
    configurable: true,
    value: elementFromPoint,
  });
});
afterEach(() => void Reflect.deleteProperty(document, "elementFromPoint"));

function showField() {
  const match = { id: "mecz", homeTeam: { name: "Bayern" }, awayTeam: { name: "Milan" } };
  render(
    <PredictionScoreInputs match={match} draft={{ home: "", away: "" }} onChange={() => {}} />,
  );
  return screen.getByRole("textbox", { name: /Gole: Bayern/ });
}

it("scrolls to a field reached with Tab only when the menu covers it", () => {
  const field = showField();
  elementFromPoint.mockReturnValue(field);
  fireEvent.keyUp(field, { key: "Tab" });
  expect(scroll).not.toHaveBeenCalled();

  elementFromPoint.mockReturnValue(document.body);
  fireEvent.keyUp(field, { key: "Tab" });
  expect(scroll.mock.contexts).toEqual([field]);
});

it("never scrolls while a score is typed or a field is tapped", () => {
  const field = showField();
  elementFromPoint.mockReturnValue(document.body);
  fireEvent.click(field);
  fireEvent.keyUp(field, { key: "2" });
  expect(scroll).not.toHaveBeenCalled();
});
