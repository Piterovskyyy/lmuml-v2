import { expect, it } from "vitest";
import { whomToSupport, type GoalOutcome } from "./next-goals";

const goal = (name: string, position: number): GoalOutcome => ({
  team: { id: name, name, logoUrl: null },
  position,
  points: 40,
});
const place = (position: number) => ({ position, points: 40 });

it("recommends every goal that gives the best place", () => {
  expect(whomToSupport(place(4), [goal("Arsenal", 3), goal("Milan", 5), goal("Porto", 3)])).toBe(
    "Gol jednej z drużyn: Arsenal lub Porto da Ci 3. miejsce.",
  );
});

it("does not promise a better place when no goal gives one", () => {
  expect(whomToSupport(place(4), [goal("Arsenal", 4), goal("Milan", 6)])).toBe(
    "Żaden następny gol nie poprawi Twojego miejsca.",
  );
});

it("tells the leader which goal takes the lead away", () => {
  expect(whomToSupport(place(1), [goal("Arsenal", 1), goal("Milan", 2)])).toBe(
    "Prowadzisz. Gol drużyny Milan zabierze Ci 1. miejsce.",
  );
  expect(whomToSupport(place(1), [goal("Arsenal", 1)])).toBe(
    "Prowadzisz i następny gol tego nie zmieni.",
  );
});

it("stays silent without live scores", () => {
  expect(whomToSupport(place(4), [])).toBeUndefined();
});
