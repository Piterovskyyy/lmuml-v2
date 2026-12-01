import { useEffect, useState } from "react";
import { fetchActiveSeason } from "@/features/matches/api/active-season";
import {
  DEFAULT_SEASON_CODE,
  readRequestedSeasonCode,
} from "@/features/matches/model/season-selection";

export enum ActiveSeasonStatus {
  Loading = "loading",
  Error = "error",
  Ready = "ready",
}

type Selection =
  | { status: ActiveSeasonStatus.Loading | ActiveSeasonStatus.Error }
  | { status: ActiveSeasonStatus.Ready; seasonCode: string };

export function useActiveSeason(required: boolean, showDemo: boolean) {
  const [selection, setSelection] = useState<Selection>(() => {
    const requested = readRequestedSeasonCode() ?? (showDemo ? DEFAULT_SEASON_CODE : null);
    return requested
      ? { status: ActiveSeasonStatus.Ready, seasonCode: requested }
      : { status: ActiveSeasonStatus.Loading };
  });

  useEffect(() => {
    if (!required || selection.status !== ActiveSeasonStatus.Loading) return;
    const controller = new AbortController();
    void fetchActiveSeason(controller.signal).then(
      ({ seasonCode }) => {
        if (controller.signal.aborted) return;
        setSelection({
          status: ActiveSeasonStatus.Ready,
          seasonCode: seasonCode ?? DEFAULT_SEASON_CODE,
        });
      },
      () => {
        if (!controller.signal.aborted) setSelection({ status: ActiveSeasonStatus.Error });
      },
    );
    return () => controller.abort();
  }, [required, selection.status]);

  return { selection, retry: () => setSelection({ status: ActiveSeasonStatus.Loading }) };
}
