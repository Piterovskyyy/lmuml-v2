import { useEffect, useEffectEvent, useState } from "react";
import { z } from "zod";
import { formatKickoffTime } from "@/features/matches/model/match-presentation";
import { polishCount } from "@/lib/polish-count";
import { points } from "./standing";

const snapshotSchema = z.object({
  at: z.number(),
  roundId: z.guid(),
  goals: z.number().int().nonnegative(),
  points: z.number().int(),
});
const recordSchema = z.object({ baseline: snapshotSchema.optional(), latest: snapshotSchema });

export type VisitSnapshot = Omit<z.infer<typeof snapshotSchema>, "at">;
type StoredVisit = z.infer<typeof snapshotSchema>;

// Switching tabs or opening another page for a moment is still the same visit.
const NEW_VISIT_AFTER_MS = 10 * 60_000;
const SAME_MATCHDAY_MS = 6 * 60 * 60_000;
const prefix = "lmuml.last-visit.v1.";

function readRecord(key: string) {
  try {
    return recordSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? "")).data;
  } catch {
    return undefined;
  }
}

function previousVisit(key: string, now: number): StoredVisit | undefined {
  const record = readRecord(key);
  if (!record) return undefined;
  return now - record.latest.at >= NEW_VISIT_AFTER_MS ? record.latest : record.baseline;
}

export function clearLastVisit(playerId: string) {
  try {
    localStorage.removeItem(prefix + playerId);
  } catch {
    // Storage access can be revoked while the page is open.
  }
}

/** Remembers in this browser what the player last saw during live matches. */
export function useLastVisit(playerId: string, current: VisitSnapshot | undefined) {
  const key = prefix + playerId;
  const [visit, setVisit] = useState(() => previousVisit(key, Date.now()));
  const leave = useEffectEvent(() => {
    if (!current) return;
    try {
      const latest = { ...current, at: Date.now() };
      localStorage.setItem(key, JSON.stringify({ baseline: visit, latest }));
    } catch {
      // Without storage the next visit simply has nothing to compare with.
    }
  });
  const returnToPage = useEffectEvent(() => setVisit(previousVisit(key, Date.now())));

  useEffect(() => {
    function changeVisibility() {
      if (document.hidden) leave();
      else returnToPage();
    }
    document.addEventListener("visibilitychange", changeVisibility);
    return () => {
      document.removeEventListener("visibilitychange", changeVisibility);
      leave();
    };
  }, []);
  return visit;
}

export function sinceLastVisit(
  visit: StoredVisit | undefined,
  current: VisitSnapshot,
  now: number,
): string {
  if (!visit || visit.roundId !== current.roundId || now - visit.at > SAME_MATCHDAY_MS) return "";
  const goals = current.goals - visit.goals;
  const time = formatKickoffTime(new Date(visit.at).toISOString());
  if (goals < 0) return "";
  if (goals === 0) return `Od Twojej wizyty o ${time} nie było goli.`;
  const difference = current.points - visit.points;
  const change =
    difference === 0
      ? "tyle samo punktów"
      : `${points(Math.abs(difference))} ${difference > 0 ? "więcej" : "mniej"}`;
  return `Od Twojej wizyty o ${time}: ${polishCount(goals, "gol", "gole", "goli")}, ${change}.`;
}
