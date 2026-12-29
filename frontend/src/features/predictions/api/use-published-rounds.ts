import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/features/matches/api/season-matches";
import { fetchPublishedRounds, type PublishedRounds } from "./published-rounds";

type ReadState = { seasonCode: string } & (
  | { status: "loading"; data?: PublishedRounds }
  | { status: "ready"; data: PublishedRounds }
  | { status: "error"; data?: PublishedRounds; seasonMissing: boolean; quiet: boolean }
);

export function usePublishedRounds(seasonCode: string, resultsRevision = 0, active = true) {
  const [state, setState] = useState<ReadState>({ seasonCode, status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const quietRevision = useRef<number | null>(null);

  useEffect(() => {
    const quiet = quietRevision.current === resultsRevision;
    quietRevision.current = null;
    setState((previous) => ({
      seasonCode,
      status: "loading",
      data: previous.seasonCode === seasonCode ? previous.data : undefined,
    }));
    // Publishing a round does not change the fixture revision, so read again after every return.
    if (!active) return;

    const controller = new AbortController();
    fetchPublishedRounds(seasonCode, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ seasonCode, status: "ready", data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          const seasonMissing = error instanceof ApiError && error.status === 404;
          setState((previous) => ({
            seasonCode,
            status: "error",
            data: seasonMissing ? undefined : previous.data,
            seasonMissing,
            quiet: quiet && !seasonMissing,
          }));
        }
      });
    return () => controller.abort();
  }, [active, attempt, seasonCode, resultsRevision]);

  // The session recovers by itself once the connection is back, so the rounds must too.
  useEffect(() => {
    if (!active || state.status !== "error") return;
    const retry = () => setAttempt((previous) => previous + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [active, state.status]);

  const current = state.seasonCode === seasonCode ? state : undefined;
  const failed = current?.status === "error" && !current.quiet;
  const listShown = Boolean(current?.data) && !failed;

  // A round can be published while the page waits in the background. Nobody asked for this read,
  // so when it fails the list simply stays. A caller with a new revision did ask for one.
  useEffect(() => {
    if (!active) return;
    function resume() {
      if (document.hidden) return;
      quietRevision.current = listShown ? resultsRevision : null;
      setAttempt((previous) => previous + 1);
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [active, listShown, resultsRevision]);

  return {
    data: current?.data,
    loading: !current || current.status === "loading",
    failed,
    seasonMissing: current?.status === "error" && current.seasonMissing,
    reload: () => setAttempt((previous) => previous + 1),
  };
}
