import { useEffect, useState } from "react";
import { ApiError } from "@/features/matches/api/season-matches";
import { fetchPublishedRounds, type PublishedRounds } from "./published-rounds";

type ReadState = {
  seasonCode: string;
  data?: PublishedRounds;
  /** The request that this data has answered. */
  answered?: string;
} & (
  | { status: "loading" }
  | { status: "ready"; data: PublishedRounds }
  | { status: "error"; seasonMissing: boolean; reported: boolean }
);

export function usePublishedRounds(seasonCode: string, resultsRevision = 0, active = true) {
  const [state, setState] = useState<ReadState>({ seasonCode, status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [checks, setChecks] = useState(0);
  // New results, a refresh and opening the page ask for a list, so their failure is reported.
  // A check only looks for a new round. When it fails, a list that answered the request stays.
  const request = `${resultsRevision}/${attempt}`;

  useEffect(() => {
    setState((previous) => ({
      seasonCode,
      status: "loading",
      ...(previous.seasonCode === seasonCode && {
        data: previous.data,
        answered: active ? previous.answered : undefined,
      }),
    }));
    // Publishing a round does not change the fixture revision, so read again after every return.
    if (!active) return;

    const controller = new AbortController();
    fetchPublishedRounds(seasonCode, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ seasonCode, status: "ready", data, answered: request });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const seasonMissing = error instanceof ApiError && error.status === 404;
          setState((previous) => ({
            seasonCode,
            status: "error",
            ...(!seasonMissing && { data: previous.data, answered: previous.answered }),
            seasonMissing,
            reported: seasonMissing || previous.answered !== request,
          }));
        }
      });
    return () => controller.abort();
  }, [active, checks, request, seasonCode]);

  // The session recovers by itself once the connection is back, so the rounds must too.
  useEffect(() => {
    if (!active || state.status !== "error") return;
    const check = () => setChecks((previous) => previous + 1);
    window.addEventListener("online", check);
    return () => window.removeEventListener("online", check);
  }, [active, state.status]);

  // A round can be published while the page waits in the background.
  useEffect(() => {
    if (!active) return;
    function check() {
      if (!document.hidden) setChecks((previous) => previous + 1);
    }
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [active]);

  const current = state.seasonCode === seasonCode ? state : undefined;
  return {
    data: current?.data,
    loading: !current || current.status === "loading",
    failed: current?.status === "error" && current.reported,
    seasonMissing: current?.status === "error" && current.seasonMissing,
    reload: () => setAttempt((previous) => previous + 1),
  };
}
