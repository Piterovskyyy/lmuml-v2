import type { FootballMatch } from "@/features/matches/api/season-matches";
import type { NextGoalPlaces } from "@/features/ranking/api/player-ranking";
import type { StandingRow } from "./standing";

export type GoalOutcome = {
  team: FootballMatch["homeTeam"];
  position: number;
  points: number;
};

type Place = Pick<StandingRow, "position" | "points">;

/** Empty until the ranking and the match agree on the score, for example right after a goal. */
export function goalOutcomes(
  match: FootballMatch,
  nextGoals: readonly NextGoalPlaces[],
): GoalOutcome[] {
  const goal = nextGoals.find(({ matchId }) => matchId === match.id);
  const { home, away } = match.scores.total;
  if (!goal || goal.homeGoals !== home || goal.awayGoals !== away) return [];
  return [
    { team: match.homeTeam, ...goal.home },
    { team: match.awayTeam, ...goal.away },
  ];
}

const teamList = new Intl.ListFormat("pl-PL", { type: "disjunction" });

function goalOf(outcomes: readonly GoalOutcome[]) {
  const names = teamList.format(outcomes.map(({ team }) => team.name));
  return outcomes.length === 1 ? `Gol drużyny ${names}` : `Gol jednej z drużyn: ${names}`;
}

/** Says which goal helps the most. The place decides, because rivals get points too. */
export function whomToSupport(player: Place, outcomes: readonly GoalOutcome[]) {
  if (outcomes.length === 0) return undefined;
  if (player.position === 1) {
    const losing = outcomes.filter(({ position }) => position > 1);
    return losing.length > 0
      ? `Prowadzisz. ${goalOf(losing)} zabierze Ci 1. miejsce.`
      : "Prowadzisz i następny gol tego nie zmieni.";
  }
  const best = Math.min(...outcomes.map(({ position }) => position));
  if (best >= player.position) return "Żaden następny gol nie poprawi Twojego miejsca.";
  return `${goalOf(outcomes.filter(({ position }) => position === best))} da Ci ${best}. miejsce.`;
}
