import { useEffect, useState } from "react";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { isUnderway } from "@/features/matches/model/match-underway";

// Live results arrive about every 30 seconds. The admin panel warns after the same time.
const DELAY_MS = 5 * 60_000;
const CHECK_INTERVAL_MS = 30_000;

/** Whether a match is on, but the last answer of the results provider is too old for it. */
export function resultsDelayed(
  matches: readonly FootballMatch[],
  capturedAt: string | null | undefined,
  now: number,
) {
  if (!capturedAt || now - Date.parse(capturedAt) <= DELAY_MS) return false;
  return matches.some(
    (match) =>
      match.kickoffAt !== null &&
      now - Date.parse(match.kickoffAt) > DELAY_MS &&
      isUnderway(match, now),
  );
}

/** Our server still answers when the provider is silent, so only the time tells about it. */
export function useResultsDelay(
  matches: readonly FootballMatch[],
  capturedAt: string | null | undefined,
  /** The server sets the time of the results, so their age is counted on its clock. */
  serverClockOffset = 0,
) {
  const [now, setNow] = useState(Date.now);
  const watching = Boolean(capturedAt) && matches.length > 0;
  useEffect(() => {
    if (!watching) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [watching]);
  return resultsDelayed(matches, capturedAt, now + serverClockOffset);
}
