import { useEffect, useState } from "react";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { fetchPlayersPredictions, type PlayersPredictions } from "./players-predictions";

export enum PlayersPredictionsReadStatus {
  Loading = "loading",
  Ready = "ready",
  Error = "error",
  Unavailable = "unavailable",
  Missing = "missing",
}

type ReadState = { roundId: string } & (
  | {
      status: PlayersPredictionsReadStatus.Loading | PlayersPredictionsReadStatus.Error;
      data?: PlayersPredictions;
    }
  | { status: PlayersPredictionsReadStatus.Ready; data: PlayersPredictions }
  | {
      status: PlayersPredictionsReadStatus.Unavailable | PlayersPredictionsReadStatus.Missing;
      data?: never;
    }
);

export function usePlayersPredictions(roundId: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<ReadState>();

  useEffect(() => {
    if (!roundId) return;
    const controller = new AbortController();
    setState((previous) => ({
      roundId,
      status: PlayersPredictionsReadStatus.Loading,
      data: previous?.roundId === roundId ? previous.data : undefined,
    }));
    void fetchPlayersPredictions(roundId, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setState({ roundId, status: PlayersPredictionsReadStatus.Ready, data });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const status = error instanceof PlayerAccountError ? error.status : undefined;
        if (status === 401 || status === 403) {
          setState({ roundId, status: PlayersPredictionsReadStatus.Unavailable });
        } else if (status === 400 || status === 404) {
          setState({ roundId, status: PlayersPredictionsReadStatus.Missing });
        } else {
          setState((previous) => ({
            roundId,
            status: PlayersPredictionsReadStatus.Error,
            data: previous?.roundId === roundId ? previous.data : undefined,
          }));
        }
      },
    );
    return () => controller.abort();
  }, [roundId, attempt]);

  // The rounds are read again on return, and a new result needs its points beside it.
  useEffect(() => {
    function resume() {
      if (!document.hidden) setAttempt((value) => value + 1);
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, []);

  return {
    current: state?.roundId === roundId ? state : undefined,
    reload: () => setAttempt((value) => value + 1),
  };
}
