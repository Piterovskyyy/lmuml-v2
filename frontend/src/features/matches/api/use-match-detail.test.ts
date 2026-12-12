import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { matchdayRefreshIntervalMs } from "../model/use-matchday-refresh";
import { MatchDetailStatus, useMatchDetail } from "./use-match-detail";

it("scopes match details to the active fixture and ignores an abandoned response", async () => {
  let finishSecond: (data: string | null) => void = () => {
    throw new Error("The second request has not started");
  };
  const secondResponse = new Promise<string | null>((resolve) => {
    finishSecond = resolve;
  });
  const load = vi.fn(async (matchId: string, _signal: AbortSignal) => {
    if (matchId === "first-match") return "First match data";
    if (matchId === "second-match") return secondResponse;
    return "Third match data";
  });
  const { result, rerender } = renderHook(({ matchId }) => useMatchDetail(matchId, load), {
    initialProps: { matchId: "first-match" },
  });
  await waitFor(() =>
    expect(result.current.state).toEqual({
      status: MatchDetailStatus.Ready,
      data: "First match data",
    }),
  );

  rerender({ matchId: "second-match" });
  expect(result.current.state).toEqual({ status: MatchDetailStatus.Loading });

  rerender({ matchId: "third-match" });
  expect(load.mock.calls[1][1].aborted).toBe(true);
  await waitFor(() =>
    expect(result.current.state).toEqual({
      status: MatchDetailStatus.Ready,
      data: "Third match data",
    }),
  );
  await act(async () => finishSecond("Late match data"));
  expect(result.current.state).toEqual({
    status: MatchDetailStatus.Ready,
    data: "Third match data",
  });
});

it("keeps details visible while a background refresh waits or fails and shows the next update", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-11-17T19:30:00Z"));
  const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const kickoffAt = "2026-11-17T20:00:00Z";
  let rejectRefresh!: (reason: Error) => void;
  const waitingRefresh = new Promise<string | null>((_, reject) => {
    rejectRefresh = reject;
  });
  const load = vi
    .fn<(matchId: string, signal: AbortSignal) => Promise<string | null>>()
    .mockResolvedValueOnce("Saved lineup")
    .mockReturnValueOnce(waitingRefresh)
    .mockResolvedValueOnce("Updated lineup");
  const { result, unmount } = renderHook(() => useMatchDetail("fixture", load, kickoffAt));

  try {
    const savedState = { status: MatchDetailStatus.Ready, data: "Saved lineup" };
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual(savedState);

    await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual(savedState);

    await act(async () => rejectRefresh(new Error("Temporary request failure")));
    expect(result.current.state).toEqual(savedState);

    await act(async () => vi.advanceTimersByTimeAsync(matchdayRefreshIntervalMs));
    expect(load).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({
      status: MatchDetailStatus.Ready,
      data: "Updated lineup",
    });
  } finally {
    unmount();
    visibility.mockRestore();
    vi.useRealTimers();
  }
});
