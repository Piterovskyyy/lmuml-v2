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
  const retry = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Hiding the editor drops focus from its fields and Save button.
    if (document.activeElement === document.body) retry.current?.focus();
  }, []);

  return (
    <div className="published-message prediction-interruption">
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
