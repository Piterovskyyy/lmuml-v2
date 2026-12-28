import type { FootballMatch } from "@/features/matches/api/season-matches";
import { DISPLAY_TIME_ZONE, formatKickoffTime } from "@/features/matches/model/match-presentation";

const shortDay = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

const kickoffTime = ({ kickoffAt }: FootballMatch) => (kickoffAt ? Date.parse(kickoffAt) : 0);

export function byKickoff(a: FootballMatch, b: FootballMatch) {
  return kickoffTime(a) - kickoffTime(b);
}

/** Open matches by kickoff, in order. The day appears only when the picks span several days. */
export function kickoffGroups(matches: readonly FootballMatch[]) {
  const groups = new Map<string, FootballMatch[]>();
  for (const match of matches) {
    if (!match.kickoffAt) continue;
    const group = groups.get(match.kickoffAt);
    if (group) group.push(match);
    else groups.set(match.kickoffAt, [match]);
  }
  const days = new Set([...groups.keys()].map((kickoff) => shortDay.format(new Date(kickoff))));
  return [...groups]
    .sort(([a], [b]) => Date.parse(a) - Date.parse(b))
    .map(([kickoff, group]) => {
      const time = formatKickoffTime(kickoff);
      const label = days.size > 1 ? `${shortDay.format(new Date(kickoff))}, ${time}` : time;
      return { kickoff, label, matches: group };
    });
}

const MINUTE_MS = 60_000;
const DAYS_FROM_HOURS = 48;

export function timeLeft(kickoff: string, now: number) {
  const minutes = Math.max(0, Math.ceil((Date.parse(kickoff) - now) / MINUTE_MS));
  const hours = Math.floor(minutes / 60);
  if (hours >= DAYS_FROM_HOURS) return `${Math.floor(hours / 24)} dni`;
  const rest = minutes % 60;
  return [hours > 0 && `${hours} godz.`, (rest > 0 || hours === 0) && `${rest} min`]
    .filter(Boolean)
    .join(" ");
}
