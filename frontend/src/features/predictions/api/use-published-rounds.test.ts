import { useEffect, useState } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMatchdayRefresh } from "@/features/matches/model/use-matchday-refresh";
import { usePublishedRounds } from "./use-published-rounds";

const seasonCode = "sample-2026";
const none = {
  season: {
    id: "10000000-0000-4000-8000-000000000001",
    code: seasonCode,
    name: "Sezon testowy",
    startYear: 2026,
  },
  competition: {
    id: "20000000-0000-4000-8000-000000000001",
    code: "sample",
    name: "Liga Mistrzów",
    logoUrl: null,
  },
  fixturesCapturedAt: null,
  fixturesRevision: 0,
  rounds: [],
};
const round = (number: number) => ({
  id: `40000000-0000-4000-8000-00000000000${number}`,
  number,
  name: `Runda ${number}`,
  publishedAt: "2026-10-01T10:00:00Z",
  awaitingFinal: false,
  matches: [],
});
const published = (...numbers: number[]) =>
  Response.json({ ...none, rounds: numbers.map((number) => round(number)) });

const read = vi.fn<(path: string, init: RequestInit) => Promise<Response>>();

async function changeVisibility(hidden: boolean) {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
}
async function leaveAndReturn() {
  await changeVisibility(true);
  await changeVisibility(false);
}

async function renderRounds(initial: Response, active = true) {
  read.mockResolvedValueOnce(initial);
  const hook = renderHook((props) => usePublishedRounds(seasonCode, 0, props.active), {
    initialProps: { active },
  });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return {
    ...hook,
    names: () => hook.result.current.data?.rounds.map(({ name }) => name),
  };
}

beforeEach(() => {
  read.mockReset();
  vi.stubGlobal("fetch", read);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ["an empty season", []],
  ["a season with rounds", [3]],
])("shows a round published in the meantime after returning to %s", async (_, before) => {
  const { names } = await renderRounds(published(...before));
  read.mockResolvedValueOnce(published(4, ...before));

  await changeVisibility(true);
  expect(read).toHaveBeenCalledTimes(1);
  await changeVisibility(false);

  expect(read).toHaveBeenCalledTimes(2);
  expect(names()).toEqual(["Runda 4", ...before.map((number) => `Runda ${number}`)]);
});

it("keeps the list on the page while it is read again", async () => {
  const { names } = await renderRounds(published(3));
  let answer!: (response: Response) => void;
  read.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));

  await leaveAndReturn();
  expect(names()).toEqual(["Runda 3"]);
  await act(async () => answer(published(4, 3)));
  expect(names()).toEqual(["Runda 4", "Runda 3"]);
});

it.each([
  ["the next return", leaveAndReturn],
  ["the connection", () => act(async () => window.dispatchEvent(new Event("online")))],
])("keeps the list without a message when that read fails, until %s", async (_, recover) => {
  const { names, result } = await renderRounds(published(3));
  read.mockRejectedValueOnce(new TypeError("Offline"));
  await leaveAndReturn();
  expect(read).toHaveBeenCalledTimes(2);
  expect(names()).toEqual(["Runda 3"]);
  expect(result.current).toMatchObject({ failed: false, loading: false });

  read.mockResolvedValueOnce(published(4, 3));
  await recover();
  expect(names()).toEqual(["Runda 4", "Runda 3"]);
});

it("still reports a refresh that the player asked for, also after a failed return", async () => {
  const { names, result } = await renderRounds(published(3));
  read.mockResolvedValue(new Response(null, { status: 503 }));
  await act(async () => result.current.reload());
  expect(result.current.failed).toBe(true);
  await leaveAndReturn();
  expect(result.current.failed).toBe(true);
  expect(names()).toEqual(["Runda 3"]);
});

it("reports a failed return at once during a match and reads only once", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-21T19:30:00Z"));
  const kickoffs = ["2026-10-21T19:00:00Z"];
  read.mockResolvedValueOnce(published(3));
  const { result } = renderHook(() => {
    const rounds = usePublishedRounds(seasonCode);
    useMatchdayRefresh(kickoffs, rounds.reload);
    return rounds;
  });
  await waitFor(() => expect(result.current.loading).toBe(false));
  vi.setSystemTime(new Date("2026-10-21T19:45:00Z"));
  read.mockRejectedValueOnce(new TypeError("Offline"));
  await leaveAndReturn();
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ failed: true, loading: false });
  expect(result.current.data?.rounds).toHaveLength(1);
});

it("reports a failure when the page is opened again with an older list", async () => {
  const { rerender, result, names } = await renderRounds(published(3));
  rerender({ active: false });
  read.mockRejectedValueOnce(new TypeError("Offline"));
  await act(async () => rerender({ active: true }));
  expect(result.current.failed).toBe(true);
  expect(names()).toEqual(["Runda 3"]);
});

it("reads once when the page also refreshes itself on return and reports that failure", async () => {
  read.mockResolvedValueOnce(published(3));
  const { result } = renderHook(() => {
    const [revision, setRevision] = useState(0);
    useEffect(() => {
      const resume = () => !document.hidden && setRevision((previous) => previous + 1);
      document.addEventListener("visibilitychange", resume);
      return () => document.removeEventListener("visibilitychange", resume);
    }, []);
    return usePublishedRounds(seasonCode, revision);
  });
  await waitFor(() => expect(result.current.loading).toBe(false));
  read.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await leaveAndReturn();
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ failed: true, loading: false });
  expect(result.current.data?.rounds).toHaveLength(1);
});

it("keeps reporting a failure once the season is gone", async () => {
  const { names, result } = await renderRounds(published(3));
  read.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await leaveAndReturn();
  expect(result.current).toMatchObject({ failed: true, seasonMissing: true });
  expect(names()).toBeUndefined();

  read.mockRejectedValueOnce(new TypeError("Offline"));
  await leaveAndReturn();
  expect(result.current).toMatchObject({ failed: true, seasonMissing: false });
});

it("does not read on return while another page is shown", async () => {
  const { rerender, names } = await renderRounds(published(3));
  rerender({ active: false });
  await leaveAndReturn();
  expect(read).toHaveBeenCalledTimes(1);

  read.mockResolvedValueOnce(published(4, 3));
  await act(async () => rerender({ active: true }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(names()).toEqual(["Runda 4", "Runda 3"]);
});

it("stops an unfinished read before starting the one on return", async () => {
  await renderRounds(published(3));
  read.mockReturnValueOnce(new Promise(() => {}));
  await leaveAndReturn();
  read.mockResolvedValueOnce(published(4, 3));
  await leaveAndReturn();
  expect(read).toHaveBeenCalledTimes(3);
  expect(read.mock.calls[1][1].signal?.aborted).toBe(true);
});
