import { expect, it } from "vitest";
import { timeLeft } from "./kickoff-groups";

const now = Date.parse("2026-10-21T17:30:00Z");

it.each([
  ["2026-10-21T17:30:20Z", "1 min"],
  ["2026-10-21T18:30:00Z", "1 godz."],
  ["2026-10-21T18:45:00Z", "1 godz. 15 min"],
  ["2026-10-24T18:45:00Z", "3 dni"],
])("counts the time left until %s", (kickoff, left) => {
  expect(timeLeft(kickoff, now)).toBe(left);
});
