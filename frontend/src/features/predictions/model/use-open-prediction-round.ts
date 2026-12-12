import { useEffect, useMemo, useState } from "react";
import type { PublishedRounds } from "../api/published-rounds";
import { canEditPrediction } from "./prediction-availability";

type Round = PublishedRounds["rounds"][number];

const MAX_TIMEOUT_MS = 2_147_483_647;
export const EMPTY_PREDICTION_ROUNDS: readonly Round[] = [];

export function nextOpenPredictionRound(rounds: readonly Round[], now: number) {
  let next: { round: Round; kickoff: number } | undefined;
  for (const round of rounds) {
    const matches = round.matches.filter((match) => canEditPrediction(match, now));
    if (!matches.length) continue;
    const kickoff = Math.min(
      ...matches.map((match) =>
        match.kickoffAt === null ? Number.POSITIVE_INFINITY : Date.parse(match.kickoffAt),
      ),
    );
    if (
      !next ||
      kickoff < next.kickoff ||
      (kickoff === next.kickoff && round.number < next.round.number)
    ) {
      next = { round: { ...round, matches }, kickoff };
    }
  }
  return next;
}

export function useOpenPredictionRound(rounds: readonly Round[]) {
  const initial = useMemo(() => {
    const now = Date.now();
    return { rounds, now, next: nextOpenPredictionRound(rounds, now) };
  }, [rounds]);
  const [snapshot, setSnapshot] = useState(initial);

  useEffect(() => {
    let timer: number | undefined;
    function update() {
      window.clearTimeout(timer);
      const now = Date.now();
      const next = nextOpenPredictionRound(rounds, now);
      setSnapshot({ rounds, now, next });
      if (next) timer = window.setTimeout(update, Math.min(MAX_TIMEOUT_MS, next.kickoff - now));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.clearTimeout(timer);
    };
  }, [rounds]);

  return snapshot.rounds === rounds ? snapshot : initial;
}
