import { afterEach, expect, it, vi } from "vitest";
import { fetchPlayerRanking, RankingSort } from "./player-ranking";

const nativeSize = Object.getOwnPropertyDescriptor(URLSearchParams.prototype, "size")!;

afterEach(() => {
  Object.defineProperty(URLSearchParams.prototype, "size", nativeSize);
  vi.unstubAllGlobals();
});

it("asks for the chosen round and order in a browser without URLSearchParams.size", async () => {
  Reflect.deleteProperty(URLSearchParams.prototype, "size");
  const fetchMock = vi.fn(async (_path: string) => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  const roundId = "40000000-0000-4000-8000-000000000001";
  const { signal } = new AbortController();

  await expect(
    fetchPlayerRanking("demo-2026", { roundId }, RankingSort.ExactScores, signal),
  ).rejects.toMatchObject({ status: 503 });
  await expect(
    fetchPlayerRanking("demo-2026", null, RankingSort.Points, signal),
  ).rejects.toMatchObject({ status: 503 });

  const ranking = "/api/v1/player/seasons/demo-2026/ranking";
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    `${ranking}?roundId=${roundId}&sort=EXACT_SCORES`,
    ranking,
  ]);
});
