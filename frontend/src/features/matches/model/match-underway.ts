import type { FootballMatch } from "../api/season-matches";
import { MatchState } from "./match-status";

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
