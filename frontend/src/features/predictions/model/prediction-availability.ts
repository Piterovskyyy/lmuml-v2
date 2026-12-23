import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";

const hiddenStates = new Set([
  MatchState.TimeUnconfirmed,
  MatchState.Postponed,
  MatchState.Cancelled,
  MatchState.Unknown,
]);

export function isExcludedFromScoring(match: FootballMatch) {
  return match.status.state === MatchState.Cancelled || match.status.state === MatchState.Awarded;
}

export function canEditPrediction(match: FootballMatch, serverTime: number) {
  return (
    !match.predictionsLocked &&
    match.status.state === MatchState.Scheduled &&
    match.kickoffAt !== null &&
    Date.parse(match.kickoffAt) > serverTime
  );
}

// The response supplies the clock and only the picks that the server has revealed.
export function canRevealPrediction(match: FootballMatch, serverNow: string | number) {
  const timestamp = typeof serverNow === "string" ? Date.parse(serverNow) : serverNow;
  return (
    match.kickoffAt !== null &&
    Date.parse(match.kickoffAt) <= timestamp &&
    !hiddenStates.has(match.status.state)
  );
}
