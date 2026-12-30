import { normalizedSearch } from "@/lib/normalize-search";
import type { FootballMatch, ScorePair } from "../api/season-matches";
import { FinishType, MatchState } from "./match-status";

export const DISPLAY_TIME_ZONE = "Europe/Warsaw";

export enum MatchFilter {
  All = "all",
  Finished = "finished",
  Upcoming = "upcoming",
  Live = "live",
}

export const UNKNOWN_MATCH_DAY = "unknown";

export enum MatchOrder {
  Nearest = "nearest",
  Ascending = "oldest",
  Descending = "newest",
}

export interface MatchDateGroup {
  key: string;
  label: string;
  matches: FootballMatch[];
}

export interface ScoreDetail {
  label: string;
  score: string;
}

const emptyScore: ScorePair = { home: null, away: null };
const statusLabels: Record<MatchState, string> = {
  [MatchState.TimeUnconfirmed]: "Termin niepotwierdzony",
  [MatchState.Scheduled]: "Zaplanowany",
  [MatchState.Live]: "Na żywo",
  [MatchState.Break]: "Przerwa",
  [MatchState.Suspended]: "Wstrzymany",
  [MatchState.Finished]: "Zakończony",
  [MatchState.Postponed]: "Przełożony",
  [MatchState.Cancelled]: "Odwołany",
  [MatchState.Abandoned]: "Niedokończony",
  [MatchState.Awarded]: "Wynik administracyjny",
  [MatchState.Unknown]: "Status nieznany",
};

export function statusLabel(match: FootballMatch): string {
  return statusLabels[match.status.state];
}

export function formatScore(score: ScorePair): string {
  return `${score.home ?? "—"} : ${score.away ?? "—"}`;
}

const totalScoreStates = [
  MatchState.Live,
  MatchState.Break,
  MatchState.Suspended,
  MatchState.Awarded,
];

export function primaryScore(match: FootballMatch): ScorePair {
  const { state } = match.status;
  if (state === MatchState.Finished) return match.scores.regulationTime;
  return totalScoreStates.includes(state) ? match.scores.total : emptyScore;
}

/** Postponed, cancelled and unconfirmed matches have no score to show. */
export function showsScore({ status: { state } }: FootballMatch): boolean {
  return state === MatchState.Finished || totalScoreStates.includes(state);
}

const correctionDate = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

export function scoreCorrectionLabel(match: FootballMatch) {
  const change = match.scoreCorrection;
  if (!change || match.status.state !== MatchState.Finished) return;
  return `Korekta wyniku po 90 minutach (${correctionDate.format(new Date(change.correctedAt))}): ${formatScore(change.previous)} → ${formatScore(match.scores.regulationTime)}. Punkty uwzględniają nowy wynik.`;
}

export function primaryScoreLabel(match: FootballMatch): string {
  return match.status.state === MatchState.Finished ? "Po 90 min" : "Wynik meczu";
}

export function scoreDetails(match: FootballMatch): ScoreDetail[] {
  if (match.status.state !== MatchState.Finished) return [];
  const details: ScoreDetail[] = [];
  const finishType = match.status.finishType;
  if (finishType === FinishType.ExtraTime || finishType === FinishType.Penalties) {
    details.push({ label: "Po dogrywce", score: formatScore(match.scores.total) });
  }
  if (finishType === FinishType.Penalties) {
    details.push({ label: "Karne", score: formatScore(match.scores.penalties) });
  }
  return details;
}

/**
 * The score predictions count while the running total already includes extra time or penalties.
 * The minute has to agree, because providers may send the regulation score early.
 */
export function countedScore({ status, scores }: FootballMatch): ScorePair | undefined {
  const { regulationTime } = scores;
  const minute = status.elapsedMinutes ?? 0;
  const past90 =
    (status.state === MatchState.Live && minute > 90) ||
    (status.state === MatchState.Break && minute >= 90);
  if (!past90 || regulationTime.home === null || regulationTime.away === null) return;
  return regulationTime;
}

export function countedScoreNote(match: FootballMatch) {
  const score = countedScore(match);
  return score && `Punkty liczymy za wynik po 90 minutach: ${formatScore(score)}.`;
}

export function formatKickoffTime(kickoffAt: string | null, timeZone = DISPLAY_TIME_ZONE): string {
  if (!kickoffAt || !Number.isFinite(Date.parse(kickoffAt))) return "—";
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(kickoffAt));
}

function dayKeyFormatter(timeZone: string) {
  const dayFormatter = new Intl.DateTimeFormat("pl-PL", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (date: Date) => {
    const parts = dayFormatter.formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((item) => item.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  };
}

const deadlineDay = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "long",
});
const localDay = dayKeyFormatter(DISPLAY_TIME_ZONE);

export function predictionDeadline(kickoff: string | null, now: number) {
  const time = formatKickoffTime(kickoff);
  if (!kickoff || !Number.isFinite(Date.parse(kickoff)) || !Number.isFinite(now)) return time;
  const date = new Date(kickoff);
  return localDay(date) === localDay(new Date(now)) ? time : `${deadlineDay.format(date)}, ${time}`;
}

/** A match with open details stays on the day it was opened on, also after its date moves. */
export function groupMatchesByDate(
  matches: readonly FootballMatch[],
  openedMatch?: FootballMatch | null,
): MatchDateGroup[] {
  const timeZone = DISPLAY_TIME_ZONE;
  const dayKey = dayKeyFormatter(timeZone);
  const labelFormatter = new Intl.DateTimeFormat("pl-PL", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const groups = new Map<string, MatchDateGroup>();
  for (const match of matches) {
    const { kickoffAt } = match.id === openedMatch?.id ? openedMatch : match;
    const date = kickoffAt ? new Date(kickoffAt) : null;
    const hasDate = date !== null && Number.isFinite(date.getTime());
    const key = hasDate ? dayKey(date) : UNKNOWN_MATCH_DAY;
    const group = groups.get(key) ?? {
      key,
      label: hasDate ? labelFormatter.format(date) : "Termin do ustalenia",
      matches: [],
    };
    group.matches.push(match);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === UNKNOWN_MATCH_DAY) return b.key === UNKNOWN_MATCH_DAY ? 0 : 1;
    if (b.key === UNKNOWN_MATCH_DAY) return -1;
    return a.key.localeCompare(b.key);
  });
}

export function orderMatchDays(days: readonly MatchDateGroup[], order: MatchOrder, now: Date) {
  // Compare calendar dates in Warsaw. A match after midnight UTC may belong to a different day.
  const today = Date.parse(dayKeyFormatter(DISPLAY_TIME_ZONE)(now));
  return [...days].sort((a, b) => {
    if (a.key === UNKNOWN_MATCH_DAY) return b.key === UNKNOWN_MATCH_DAY ? 0 : 1;
    if (b.key === UNKNOWN_MATCH_DAY) return -1;
    const left = Date.parse(a.key);
    const right = Date.parse(b.key);
    if (order === MatchOrder.Ascending) return left - right;
    if (order === MatchOrder.Descending) return right - left;
    return Math.abs(left - today) - Math.abs(right - today) || right - left;
  });
}

export function filterMatches(
  matches: readonly FootballMatch[],
  query: string,
  filter: MatchFilter = MatchFilter.All,
): FootballMatch[] {
  const terms = normalizedSearch(query.trim()).split(/\s+/).filter(Boolean);
  return matches.filter((match) => {
    const { state } = match.status;
    const matchesFilter =
      filter === MatchFilter.All ||
      (filter === MatchFilter.Finished && state === MatchState.Finished) ||
      (filter === MatchFilter.Upcoming &&
        [MatchState.Scheduled, MatchState.TimeUnconfirmed].includes(state)) ||
      (filter === MatchFilter.Live && [MatchState.Live, MatchState.Break].includes(state));
    const searchable = normalizedSearch(
      `${match.homeTeam.name} ${match.awayTeam.name} ${match.tournamentRound ?? ""}`,
    );
    return matchesFilter && terms.every((term) => searchable.includes(term));
  });
}

const matchPlural = new Intl.PluralRules("pl-PL");

export function formatMatchCount(count: number): string {
  const form = matchPlural.select(count);
  return `${count} ${form === "one" ? "mecz" : form === "few" ? "mecze" : "meczów"}`;
}
