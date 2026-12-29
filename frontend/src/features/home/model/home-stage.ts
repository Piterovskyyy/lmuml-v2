import type { FootballMatch } from "@/features/matches/api/season-matches";
import { isResolvedMatch } from "@/features/matches/model/competition-stage";
import { isUnderway } from "@/features/matches/model/match-underway";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";

export { isLiveMatch, isUnderway } from "@/features/matches/model/match-underway";

export type HomeRound = PublishedRounds["rounds"][number];

export enum HomeStage {
  /** At least one match is being played. */
  Live = "live",
  /** Nothing is being played and some picks are still open. */
  Before = "before",
  /** Nothing to pick. Start sums up the latest round with results. */
  After = "after",
}

function latestRound(rounds: readonly HomeRound[], matches: (match: FootballMatch) => boolean) {
  return rounds
    .filter((round) => round.matches.some(matches))
    .sort((a, b) => b.number - a.number)
    .at(0);
}

/** Picks the moment of the matchday that Start describes, and the round it describes. */
export function homeStage(rounds: readonly HomeRound[], picksOpen: boolean, now: number) {
  const liveRound = latestRound(rounds, (match) => isUnderway(match, now));
  if (liveRound) return { stage: HomeStage.Live, round: liveRound };
  if (picksOpen) return { stage: HomeStage.Before, round: undefined };
  return { stage: HomeStage.After, round: latestRound(rounds, isResolvedMatch) };
}
