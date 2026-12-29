import { expect, it } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import { homeMatch } from "@/test/home-server";
import { resultsDelayed } from "./use-results-delay";

const kickoff = "2026-10-21T19:00:00Z";
const live = homeMatch(1, "Arsenal", kickoff, MatchState.Live, [1, 0]);
const halfTime = homeMatch(1, "Arsenal", kickoff, MatchState.Break, [1, 0]);
const waiting = homeMatch(1, "Arsenal", kickoff);
const finished = homeMatch(1, "Arsenal", kickoff, MatchState.Finished, [1, 0]);

it.each([
  ["an answer from the last minutes", live, "2026-10-21T19:40:00Z", "2026-10-21T19:44:00Z", false],
  ["no answer for six minutes", live, "2026-10-21T19:40:00Z", "2026-10-21T19:46:00Z", true],
  // The provider answers during the break too, so its length does not count as silence.
  ["a long half-time", halfTime, "2026-10-21T19:59:30Z", "2026-10-21T20:00:00Z", false],
  [
    "a match that has just kicked off",
    waiting,
    "2026-10-21T18:50:00Z",
    "2026-10-21T19:04:00Z",
    false,
  ],
  ["a kickoff without any result", waiting, "2026-10-21T18:50:00Z", "2026-10-21T19:06:00Z", true],
  ["a finished match", finished, "2026-10-21T21:00:00Z", "2026-10-21T22:00:00Z", false],
  ["a season without an import", live, null, "2026-10-21T19:46:00Z", false],
])("judges %s", (_, match, capturedAt, now, delayed) => {
  expect(resultsDelayed([match], capturedAt, Date.parse(now))).toBe(delayed);
});
