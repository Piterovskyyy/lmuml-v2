import { useEffect, useEffectEvent, useRef } from "react";

const minute = 60_000;
const beforeKickoff = 15 * minute;
const afterKickoff = (3 * 60 + 5) * minute;
const day = 24 * 60 * minute;
export const matchdayRefreshIntervalMs = minute;

function nextRefreshAt(
  kickoffs: readonly number[],
  earliest: number,
  before: number,
  after: number,
): number {
  let next = Infinity;
  for (const kickoff of kickoffs) {
    const candidate = Math.max(earliest, kickoff - before);
    if (candidate <= kickoff + after) next = Math.min(next, candidate);
  }
  return next;
}

export function useMatchdayRefresh(
  kickoffs: readonly string[] | undefined,
  refresh: () => void,
  {
    enabled = true,
    active = true,
    before = beforeKickoff,
    after = afterKickoff,
    initialRefreshAt,
  }: {
    enabled?: boolean;
    active?: boolean;
    before?: number;
    after?: number;
    initialRefreshAt?: number;
  } = {},
) {
  const refreshLatest = useEffectEvent(refresh);
  const lastRefreshAt = useRef<number | null>(initialRefreshAt ?? null);

  useEffect(() => {
    if (!enabled) {
      lastRefreshAt.current = null;
      return;
    }
    lastRefreshAt.current ??= Date.now();
    if (!active || !kickoffs?.length) return;
    const kickoffTimes = kickoffs.map(Date.parse).filter(Number.isFinite);
    let timer: number | undefined;
    function check() {
      window.clearTimeout(timer);
      if (document.hidden) return;

      const now = Date.now();
      const earliest = (lastRefreshAt.current ?? now) + matchdayRefreshIntervalMs;
      let next = nextRefreshAt(kickoffTimes, earliest, before, after);
      if (next <= now) {
        lastRefreshAt.current = now;
        refreshLatest();
        next = nextRefreshAt(kickoffTimes, now + matchdayRefreshIntervalMs, before, after);
      }
      if (Number.isFinite(next)) {
        // Check long waits daily to stay within browser timer limits.
        timer = window.setTimeout(check, Math.min(next - now, day));
      }
    }

    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [active, after, before, enabled, kickoffs]);
}
