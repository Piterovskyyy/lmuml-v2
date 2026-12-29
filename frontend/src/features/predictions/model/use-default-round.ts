import { useEffect, useState } from "react";
import { usePageLeave } from "@/lib/use-page-leave";
import type { PublishedRounds } from "../api/published-rounds";

/**
 * The round shown when the address names none. It is chosen again on every visit, from rounds read
 * for that visit, and stays while the player looks at it. Otherwise a kickoff would put another
 * round, with empty fields, in the place of the saved picks.
 */
export function useDefaultRound(
  data: PublishedRounds | undefined,
  closestRoundId: string | undefined,
  { active, chosen }: { active: boolean; chosen: boolean },
) {
  const [visit, setVisit] = useState<{ roundId?: string; before?: PublishedRounds }>({});
  const watching = active && !chosen;
  // Rounds read before the next visit can miss one that is published in the meantime.
  usePageLeave(active, () => setVisit({ before: data }));

  useEffect(() => {
    if (chosen) setVisit({});
  }, [chosen]);

  useEffect(() => {
    if (!watching || document.hidden || !data || !closestRoundId) return;
    setVisit((current) =>
      current.roundId || current.before === data ? current : { roundId: closestRoundId },
    );
  }, [watching, data, closestRoundId]);

  return data?.rounds.some(({ id }) => id === visit.roundId) ? visit.roundId : closestRoundId;
}
