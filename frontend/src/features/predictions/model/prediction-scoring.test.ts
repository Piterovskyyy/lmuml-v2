import { expect, it } from "vitest";
import examples from "../../../../../backend/src/test/resources/scoring-examples.csv?raw";
import { scorePrediction } from "./prediction-scoring";

// The server settles picks. Its test examples keep the copy of the rule used on Start in step.
const rows = examples
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split(",").map(Number));

it.each(rows)("scores %i:%i for the result %i:%i like the server", (...row) => {
  const [home, away, actualHome, actualAway, points] = row;
  expect(scorePrediction({ home, away }, { home: actualHome, away: actualAway }).points).toBe(
    points,
  );
});

it("reads the shared examples", () => expect(rows.length).toBeGreaterThan(5));
