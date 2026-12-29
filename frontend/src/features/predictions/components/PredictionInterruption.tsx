import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { predictionCopy } from "../model/prediction-copy";
import { useRoundDrafts } from "../model/round-draft-store";

/** Follows a message when unsaved scores remain on this device but their editor is unavailable. */
export function KeptDraftsNote({ playerId, roundId }: { playerId: string; roundId: string }) {
  const { drafts } = useRoundDrafts(playerId, roundId);
  return Object.keys(drafts).length > 0 ? ` ${predictionCopy.draftsKept}` : null;
}

/** Stays in view in place of an open editor when the server cannot confirm the player's picks. */
export function PredictionInterruption({
  playerId,
  roundId,
  message,
  onRetry,
}: {
  playerId: string;
  roundId: string;
  message: string;
  onRetry: () => void;
}) {
  const notice = useRef<HTMLDivElement>(null);
  const retry = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Hiding the editor drops focus from its fields and Save button to the page or the view.
    if (!document.activeElement?.contains(retry.current)) return;
    retry.current?.focus({ preventScroll: true });
    // Scrolling to the button alone can leave the text above the screen.
    notice.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div ref={notice} className="published-message prediction-interruption">
      <p role="alert">
        {message}
        <KeptDraftsNote playerId={playerId} roundId={roundId} />
      </p>
      <Button ref={retry} type="button" variant="outline" onClick={onRetry}>
        {commonCopy.retry}
      </Button>
    </div>
  );
}
