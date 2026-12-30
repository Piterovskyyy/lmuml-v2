import { UserRound } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { predictionSignInHref } from "@/lib/player-routes";
import { predictionCopy } from "../model/prediction-copy";
import { useRoundDrafts } from "../model/round-draft-store";

/** Follows a message when unsaved scores remain on this device but their editor is unavailable. */
function KeptDraftsNote({ playerId, roundId }: { playerId: string; roundId: string }) {
  const { drafts } = useRoundDrafts(playerId, roundId);
  return Object.keys(drafts).length > 0 ? ` ${predictionCopy.draftsKept}` : null;
}

/** Shows the whole message that replaced the editor and moves focus to its only action. */
function useInterruption<Action extends HTMLElement>() {
  const notice = useRef<HTMLDivElement>(null);
  const action = useRef<Action>(null);

  useEffect(() => {
    // Hiding the editor drops focus from its fields and Save button to the page or the view.
    if (!document.activeElement?.contains(action.current)) return;
    action.current?.focus({ preventScroll: true });
    // Scrolling to the action alone can leave the text above the screen.
    notice.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return { notice, action };
}

/** Takes the editor's place when the player's session ended while the page was open. */
export function SessionEnded({ playerId, roundId }: { playerId: string; roundId?: string }) {
  const { notice, action } = useInterruption<HTMLAnchorElement>();
  return (
    <div ref={notice} className="published-sign-in prediction-interruption">
      <p role="alert">
        Sesja zakończona. Zaloguj się ponownie, aby wrócić do swoich typów.
        {roundId && <KeptDraftsNote playerId={playerId} roundId={roundId} />}
      </p>
      <Button asChild>
        <a ref={action} href={predictionSignInHref(roundId)}>
          <UserRound aria-hidden="true" /> {predictionCopy.signIn}
        </a>
      </Button>
    </div>
  );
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
  const { notice, action } = useInterruption<HTMLButtonElement>();
  return (
    <div ref={notice} className="published-message prediction-interruption">
      <p role="alert">
        {message}
        <KeptDraftsNote playerId={playerId} roundId={roundId} />
      </p>
      <Button ref={action} type="button" variant="outline" onClick={onRetry}>
        {commonCopy.retry}
      </Button>
    </div>
  );
}
