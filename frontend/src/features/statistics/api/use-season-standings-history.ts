import { useEffect, useState } from "react";
import { z } from "zod";
import { requestSignal } from "@/lib/request-signal";

const standingsHistorySchema = z.object({
  seasonCode: z.string().min(1),
  teamId: z.guid(),
  observations: z.array(
    z.object({
      capturedAt: z.iso.datetime({ offset: true }),
      position: z.number().int().positive(),
      played: z.number().int().nonnegative(),
      points: z.number().int(),
    }),
  ),
});

type StandingsHistory = z.infer<typeof standingsHistorySchema>;
type HistoryState = StandingsHistory & { failed: boolean };

export function useSeasonStandingsHistory(
  seasonCode: string,
  teamId: string | undefined,
  enabled: boolean,
  capturedAt: string | undefined,
) {
  const [state, setState] = useState<HistoryState>();
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!enabled || !teamId) return;
    const request = new AbortController();
    const params = new URLSearchParams({ teamId });
    const endpoint = `/api/v1/seasons/${encodeURIComponent(seasonCode)}/standings-history?${params}`;

    void fetch(endpoint, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: requestSignal(request.signal),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not read the standings history.");
        const history = standingsHistorySchema.parse(await response.json());
        if (history.teamId !== teamId || history.seasonCode !== seasonCode) {
          throw new Error("Unexpected season or team in standings history.");
        }
        if (!request.signal.aborted) setState({ ...history, failed: false });
      })
      .catch(() => {
        if (request.signal.aborted) return;
        setState((previous) => ({
          seasonCode,
          teamId,
          observations:
            previous?.seasonCode === seasonCode && previous.teamId === teamId
              ? previous.observations
              : [],
          failed: true,
        }));
      });

    return () => request.abort();
  }, [capturedAt, enabled, retry, seasonCode, teamId]);

  const history = state?.seasonCode === seasonCode && state.teamId === teamId ? state : undefined;
  return {
    history,
    reload: () => setRetry((previous) => previous + 1),
  };
}
