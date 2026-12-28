import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { cn } from "@/lib/utils";
import { predictionCopy } from "../model/prediction-copy";
import type { useRoundPredictions } from "../model/use-round-predictions";
import { PredictionInterruption } from "./PredictionInterruption";

type Editor = ReturnType<typeof useRoundPredictions>["editor"];

export function picksPending(editor: Editor) {
  return !editor.clock || Boolean(editor.recovering && editor.loadError);
}

/** Takes the editor's place until the server confirms the player's picks. */
export function RoundPicksPending({
  editor,
  playerId,
  roundId,
  onRetry,
}: {
  editor: Editor;
  playerId: string;
  roundId: string;
  onRetry: () => void;
}) {
  const interrupted = editor.outcomesCheckedAt !== null;
  if (editor.loadError && interrupted) {
    return (
      <PredictionInterruption
        playerId={playerId}
        roundId={roundId}
        message={predictionCopy.picksUnavailable}
        onRetry={onRetry}
      />
    );
  }
  if (editor.loadError) {
    return (
      <div className="published-message">
        <p role="alert">{predictionCopy.picksUnavailable}</p>
        <Button type="button" variant="outline" onClick={onRetry}>
          {commonCopy.retry}
        </Button>
      </div>
    );
  }
  return (
    <p className={cn("published-message", interrupted && "prediction-interruption")} role="status">
      Wczytuję Twoje typy…
    </p>
  );
}
