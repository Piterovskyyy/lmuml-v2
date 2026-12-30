import { Check } from "lucide-react";
import { useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { predictionCopy } from "../model/prediction-copy";

/**
 * After a save there is nothing left to send. `disabled` would drop the focus of the player who has
 * just pressed the button, so until they move on it only says that it is unavailable.
 */
export function SavePicksButton({
  ref,
  saving,
  readyCount,
}: {
  ref?: Ref<HTMLButtonElement>;
  saving: boolean;
  readyCount: number;
}) {
  const [focused, setFocused] = useState(false);
  const unavailable = saving || readyCount === 0;

  return (
    <Button
      ref={ref}
      type="submit"
      className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
      disabled={unavailable && !focused}
      aria-disabled={unavailable || undefined}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onClick={(event) => {
        if (unavailable) event.preventDefault();
      }}
    >
      <Check aria-hidden="true" /> {predictionCopy.save}
      {readyCount > 0 && ` (${readyCount})`}
    </Button>
  );
}
