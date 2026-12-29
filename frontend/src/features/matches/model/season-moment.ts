import type { FootballMatch } from "../api/season-matches";
import { isResolvedMatch, tournamentStage, TournamentStage } from "./competition-stage";
import { DISPLAY_TIME_ZONE } from "./match-presentation";
import { MatchState } from "./match-status";
import { isUnderway } from "./match-underway";

/** The provider adds each stage after its draw, so only the final closes a season. */
export function seasonEnded(matches: readonly FootballMatch[]) {
  return matches.some(
    (match) =>
      tournamentStage(match.tournamentRound) === TournamentStage.Final && isResolvedMatch(match),
  );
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
  return { nextMatch };
}

const dayAndMonth = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "long",
});

export function nextMatchesLabel(nextMatch: FootballMatch | undefined) {
  if (!nextMatch?.kickoffAt) return "Terminów następnych meczów jeszcze nie ma.";
  const isFinal = tournamentStage(nextMatch.tournamentRound) === TournamentStage.Final;
  const day = dayAndMonth.format(new Date(nextMatch.kickoffAt));
  const provisional = nextMatch.status.state === MatchState.TimeUnconfirmed ? "wstępnie " : "";
  return `${isFinal ? "Finał" : "Następne mecze"} ${provisional}${day}.`;
}
