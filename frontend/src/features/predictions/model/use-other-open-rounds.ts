import { useEffect, useMemo, useState } from "react";
import { fetchPlayerPredictions, type ScoredPlayerPrediction } from "../api/player-predictions";
import type { PublishedRounds } from "../api/published-rounds";
import { canEditPrediction } from "./prediction-availability";
import { readRoundDrafts } from "./round-draft-store";
import { compareWithSaved } from "./use-round-predictions";

export type OpenRound = { id: string; number: number; missing: number; unsaved: number };

/**
 * Open rounds other than the shown one with missing or unsaved picks. A postponed match can keep
 * an old round closer than the new one, and the pages show only the closest round.
 */
export function useOtherOpenRounds(
  rounds: readonly PublishedRounds["rounds"][number][],
  shownRoundId: string | undefined,
  now: number,
  { playerId, checking }: { playerId: string | undefined; checking: boolean },
): readonly OpenRound[] {
  const others = useMemo(
    () =>
      rounds
        .filter(({ id }) => id !== shownRoundId)
        .map(({ id, number, matches }) => ({
          id,
          number,
          matches: matches.filter((match) => canEditPrediction(match, now)),
        }))
        .filter(({ matches }) => matches.length > 0)
        .sort((a, b) => a.number - b.number),
    [rounds, shownRoundId, now],
  );
  const request =
    playerId && others.length > 0 ? [playerId, ...others.map(({ id }) => id)].join() : undefined;
  const [picks, setPicks] = useState<{
    request: string;
    byRound: Record<string, ScoredPlayerPrediction[]>;
  }>();

  useEffect(() => {
    if (!request || checking) return;
    const controller = new AbortController();
    const [playerId, ...roundIds] = request.split(",");
    for (const roundId of roundIds) {
      fetchPlayerPredictions(roundId, playerId, controller.signal).then(
        ({ predictions }) => {
          if (controller.signal.aborted) return;
          setPicks((previous) => ({
            request,
            byRound: {
              ...(previous?.request === request && previous.byRound),
              [roundId]: predictions,
            },
          }));
        },
        () => {
          // This is only a reminder. It waits for the next visit when the picks are unknown.
        },
      );
    }
    return () => controller.abort();
  }, [request, checking]);

  return useMemo(
    () =>
      others.flatMap(({ id, number, matches }) => {
        const saved = picks?.request === request ? picks?.byRound[id] : undefined;
        if (!playerId || !saved) return [];
        const { missing, unsaved } = compareWithSaved(
          saved,
          readRoundDrafts(playerId, id),
          matches,
        );
        if (missing.length === 0 && unsaved.length === 0) return [];
        return [{ id, number, missing: missing.length, unsaved: unsaved.length }];
      }),
    [others, picks, playerId, request],
  );
}
