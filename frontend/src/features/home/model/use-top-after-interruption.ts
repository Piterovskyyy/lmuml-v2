import { useLayoutEffect, useRef } from "react";
import { canEditPrediction } from "@/features/predictions/model/prediction-availability";
import { hasMatchDraft } from "@/features/predictions/model/round-draft-store";
import { isUnderway, type HomeRound } from "./home-stage";

/**
 * A lost connection replaces the picks with a message and scrolls to it. When the server answers,
 * the page keeps that position, and the note about unsaved picks would stay above the screen.
 */
export function useTopAfterInterruption(
  playerId: string | undefined,
  status: "checking" | "error" | "ready",
  { rounds, now }: { rounds: readonly HomeRound[]; now: number },
) {
  const interrupted = useRef(false);

  useLayoutEffect(() => {
    if (status === "error") interrupted.current = playerId !== undefined;
    if (status !== "ready" || !interrupted.current) return;
    interrupted.current = false;
    // The picks are read again only now, so there is no field yet that this could move.
    // A player who has scrolled further is reading something else.
    if (!playerId || window.scrollY >= window.innerHeight) return;
    // A draft of an older match stays on the device, but Start no longer says anything about it.
    const reported = rounds.some(({ id, matches }) =>
      matches.some(
        (match) =>
          (canEditPrediction(match, now) || isUnderway(match, now)) &&
          hasMatchDraft(playerId, id, match.id),
      ),
    );
    if (reported) window.scrollTo({ top: 0, behavior: "instant" });
  }, [now, playerId, rounds, status]);
}
