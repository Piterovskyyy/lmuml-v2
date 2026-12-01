import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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
