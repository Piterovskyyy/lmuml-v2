import { useLayoutEffect, useRef } from "react";
import { hasPlayerDrafts } from "@/features/predictions/model/round-draft-store";

/**
 * A lost connection replaces the picks with a message and scrolls to it. When the server answers,
 * the page keeps that position, and the note about unsaved picks would stay above the screen.
 */
export function useTopAfterInterruption(
  playerId: string | undefined,
  status: "checking" | "error" | "ready",
) {
  const interrupted = useRef(false);

  useLayoutEffect(() => {
    if (status === "error") interrupted.current = playerId !== undefined;
    if (status !== "ready" || !interrupted.current) return;
    interrupted.current = false;
    // The picks are read again only now, so there is no field yet that this could move.
    // A player who has scrolled further is reading something else.
    if (playerId && hasPlayerDrafts(playerId) && window.scrollY < window.innerHeight) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [playerId, status]);
}
