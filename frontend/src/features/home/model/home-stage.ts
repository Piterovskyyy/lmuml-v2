import type { FootballMatch } from "@/features/matches/api/season-matches";
import { isResolvedMatch } from "@/features/matches/model/competition-stage";
import { MatchState } from "@/features/matches/model/match-status";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";

export type HomeRound = PublishedRounds["rounds"][number];

export enum HomeStage {
  /** At least one match is being played. */
  Live = "live",
  /** Nothing is being played and some picks are still open. */
  Before = "before",
  /** Nothing to pick. Start sums up the latest round with results. */
  After = "after",
}

// A kickoff passes before the first live result arrives. Later the status alone decides.
const AWAITING_RESULT_MS = 3 * 60 * 60_000;

export function isLiveMatch({ status }: FootballMatch) {
  return status.state === MatchState.Live || status.state === MatchState.Break;
}

export function isUnderway(match: FootballMatch, now: number) {
  if (isLiveMatch(match)) return true;
  if (match.status.state !== MatchState.Scheduled || match.kickoffAt === null) return false;
  const sinceKickoff = now - Date.parse(match.kickoffAt);
  return sinceKickoff >= 0 && sinceKickoff < AWAITING_RESULT_MS;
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
