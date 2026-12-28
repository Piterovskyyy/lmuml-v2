import { expect, it } from "vitest";
import {
  closestRival,
  distanceSentence,
  playerStanding,
  rowsAroundPlayer,
  type StandingRow,
} from "./standing";

function row(position: number, displayName: string, points: number): StandingRow {
  return {
    key: displayName,
    position,
    displayName,
    points,
    exactScores: 0,
    livePoints: 0,
    isCurrentPlayer: displayName === "Ala",
  };
}

function standing(...rows: StandingRow[]) {
  const result = playerStanding(rows);
  if (!result) throw new Error("The player has no place");
  return result;
}

it("measures the distance to the next different place, also when players share one", () => {
  const shared = standing(row(1, "Daria", 50), row(2, "Bartek", 41), row(2, "Ala", 41));
  expect(distanceSentence(shared)).toBe("Do 1. miejsca brakuje Ci 9\u00a0pkt.");
  expect(closestRival(shared)?.displayName).toBe("Daria");
});

it("explains a place lost on exact scores and praises the leader", () => {
  expect(distanceSentence(standing(row(1, "Daria", 41), row(2, "Ala", 41)))).toBe(
    "1. miejsce ma tyle samo punktów, ale więcej dokładnych wyników.",
  );
  const leader = standing(row(1, "Ala", 50), row(2, "Daria", 41));
  expect(distanceSentence(leader)).toBe("Masz 9\u00a0pkt przewagi nad 2. miejscem.");
  expect(closestRival(leader)?.displayName).toBe("Daria");
  expect(distanceSentence(standing(row(1, "Ala", 50)))).toBe("");
});

it("keeps the player in the middle of the visible rows, or at an edge of the ranking", () => {
  const names = (player: number) =>
    rowsAroundPlayer(
      Array.from({ length: 9 }, (_, index) =>
        row(index + 1, index === player ? "Ala" : `${index + 1}`, 50 - index),
      ),
      5,
    ).map(({ position }) => position);
  expect(names(0)).toEqual([1, 2, 3, 4, 5]);
  expect(names(4)).toEqual([3, 4, 5, 6, 7]);
  expect(names(8)).toEqual([5, 6, 7, 8, 9]);
});
