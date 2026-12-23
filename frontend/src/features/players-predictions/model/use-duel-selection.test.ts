import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PlayersPredictions } from "../api/players-predictions";
import { useDuelSelection } from "./use-duel-selection";

const first = "50000000-0000-4000-8000-000000000001";
const second = "50000000-0000-4000-8000-000000000002";
const ids = [1, 2, 3].map((n) => `70000000-0000-4000-8000-00000000000${n}`);

function roster(roundId: string, viewer?: string): PlayersPredictions {
  return {
    roundId,
    serverNow: "2030-01-10T20:00:00Z",
    players: ids.map((id) => ({
      id,
      isCurrentPlayer: id === viewer,
      displayName: "Alex",
      predictions: [],
    })),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

it("keeps guest rounds and signed-in accounts separate even with identical names", () => {
  const { result, rerender } = renderHook((data) => useDuelSelection("cup", data), {
    initialProps: roster(first),
  });
  act(() => result.current.choose(ids));
  rerender(roster(second));
  expect(result.current.playerIds).toEqual([]);
  rerender(roster(first));
  expect(result.current.playerIds).toEqual(ids);
  rerender(roster(first, ids[0]));
  expect(result.current.playerIds).toEqual([]);
  act(() => result.current.choose(ids));
  rerender(roster(first, ids[1]));
  expect(result.current.playerIds).toEqual([]);
});

it("keeps the selection in memory when the stored value is corrupt and writes are blocked", () => {
  sessionStorage.setItem("lmuml.duel.v1.cup", "invalid");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("storage disabled");
  });
  const { result, rerender } = renderHook((data) => useDuelSelection("cup", data), {
    initialProps: roster(first, ids[0]),
  });
  expect(result.current.playerIds).toEqual([]);
  act(() => result.current.choose(ids));
  rerender(roster(second, ids[0]));
  expect(result.current.playerIds).toEqual(ids);
});
