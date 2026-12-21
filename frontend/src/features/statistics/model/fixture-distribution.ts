import { validHalfTime, type TeamGame } from "./team-statistics";

export enum Period {
  Full = "Cały mecz",
  First = "I połowa",
  Second = "II połowa",
}
export enum Outcome {
  Home = "Gospodarze",
  Draw = "Remis",
  Away = "Goście",
}

function outcome(home: number, away: number) {
  if (home > away) return Outcome.Home;
  return home === away ? Outcome.Draw : Outcome.Away;
}
function emptyOutcomes() {
  return { [Outcome.Home]: 0, [Outcome.Draw]: 0, [Outcome.Away]: 0 };
}

// Each fixture occurs once, from the home side's perspective.
export function fixtureDistribution(fixtures: TeamGame[], period: Period) {
  const scores = new Map<string, number>();
  const margins = [0, 0, 0, 0, 0, 0, 0];
  const outcomes = emptyOutcomes();
  const over = [0, 0, 0, 0, 0];
  let played = 0,
    homeGoals = 0,
    awayGoals = 0,
    both = 0;
  for (const { scored, conceded, match } of fixtures) {
    let home = scored,
      away = conceded;
    if (period !== Period.Full) {
      const half = validHalfTime(match);
      if (!half) continue;
      home = period === Period.First ? half.home : scored - half.home;
      away = period === Period.First ? half.away : conceded - half.away;
    }
    played++;
    homeGoals += home;
    awayGoals += away;
    if (home && away) both++;
    const score = home + " : " + away;
    scores.set(score, (scores.get(score) ?? 0) + 1);
    outcomes[outcome(home, away)]++;
    // Home wins by 3+, 2, 1, draw, away wins by 1, 2, 3+.
    margins[3 + Math.max(-3, Math.min(3, away - home))]++;
    for (let index = 0; index < Math.min(over.length, home + away); index++) over[index]++;
  }
  const common = [...scores].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  return { played, homeGoals, awayGoals, both, outcomes, over, margins, common };
}

export function halfTimeMatrix(fixtures: TeamGame[]) {
  const counts = {
    [Outcome.Home]: emptyOutcomes(),
    [Outcome.Draw]: emptyOutcomes(),
    [Outcome.Away]: emptyOutcomes(),
  };
  let sample = 0;
  for (const { match, scored, conceded } of fixtures) {
    const half = validHalfTime(match);
    if (!half) continue;
    const { home, away } = half;
    counts[outcome(home, away)][outcome(scored, conceded)]++;
    sample++;
  }
  return { counts, sample };
}
