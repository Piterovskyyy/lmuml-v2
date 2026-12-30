import type { FootballMatch } from "../api/season-matches";
import { isFinal, isResolvedMatch, tournamentStage } from "./competition-stage";
import { DISPLAY_TIME_ZONE } from "./match-presentation";
import { MatchState } from "./match-status";
import { isUnderway } from "./match-underway";

/** The provider adds each stage after its draw, so only the final closes a season. */
export function seasonEnded(matches: readonly FootballMatch[]) {
  return matches.some((match) => isFinal(match) && isResolvedMatch(match));
}

// The 2027 final is played 31 days after the semi-finals. No other stage waits longer for its
// dates. The winter break is longer, but the draw in August already gives the dates after it.
const LONGEST_WAIT_MS = 35 * 24 * 60 * 60_000;

/** Whether the last result is older than any wait for the dates of the next stage. */
function longSilence(played: readonly FootballMatch[], now: number) {
  return played.every(
    ({ kickoffAt }) => kickoffAt === null || now - Date.parse(kickoffAt) > LONGEST_WAIT_MS,
  );
}

const canStillBePlayed = (match: FootballMatch) =>
  !isResolvedMatch(match) &&
  ![MatchState.Cancelled, MatchState.Abandoned].includes(match.status.state);

/**
 * Whether the season belongs to the archive. An import can lack the final or its result, and such
 * a season must not go on for ever. A postponed match without a date leaves the question open.
 */
export function seasonOver(matches: readonly FootballMatch[], now: number) {
  if (seasonEnded(matches)) return true;
  const played = matches.filter(isResolvedMatch);
  return played.length > 0 && !matches.some(canStillBePlayed) && longSilence(played, now);
}

const stageKey = ({ tournamentRound }: FootballMatch) =>
  tournamentStage(tournamentRound) ?? tournamentRound;

/** The time after one stage and before the next. Its first match is unknown until the draw. */
export function stageBreak(
  matches: readonly FootballMatch[],
  now: number,
): { nextMatch: FootballMatch | undefined } | undefined {
  const played = matches.filter(isResolvedMatch);
  if (played.length === 0 || seasonEnded(matches)) return;
  if (matches.some((match) => isUnderway(match, now))) return;

  const nextMatch = matches
    .filter(
      ({ kickoffAt, status }) =>
        kickoffAt !== null &&
        Date.parse(kickoffAt) > now &&
        [MatchState.Scheduled, MatchState.TimeUnconfirmed].includes(status.state),
    )
    .sort((a, b) => Date.parse(a.kickoffAt!) - Date.parse(b.kickoffAt!))
    .at(0);
  if (nextMatch && played.some((match) => stageKey(match) === stageKey(nextMatch))) return;
  if (!nextMatch && longSilence(played, now)) return;
  return { nextMatch };
}

const dayAndMonth = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "long",
});

export function nextMatchesLabel(nextMatch: FootballMatch | undefined) {
  if (!nextMatch?.kickoffAt) return "Terminów następnych meczów jeszcze nie ma.";
  const day = dayAndMonth.format(new Date(nextMatch.kickoffAt));
  const provisional = nextMatch.status.state === MatchState.TimeUnconfirmed ? "wstępnie " : "";
  return `${isFinal(nextMatch) ? "Finał" : "Następne mecze"} ${provisional}${day}.`;
}
