import { Button } from "@/components/ui/button";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import { polishCount } from "@/lib/polish-count";
import { Deadline } from "./Deadline";
import type { MissingPicks } from "./QuickPicks";

/** During matches the picks sit below the ranking, so the page starts with a way to reach them. */
export function MissingPicksShortcut({
  missing,
  onOpen,
}: {
  missing: MissingPicks;
  onOpen: () => void;
}) {
  return (
    <div className="home-shortcut" style={{ visibility: missing.count > 0 ? undefined : "hidden" }}>
      <p>
        <strong>
          {missing.unsaved
            ? predictionCopy.unsavedCount(missing.count)
            : `Brakuje ${polishCount(missing.count, "typu", "typów", "typów")}`}
        </strong>
        <span>
          <Deadline kickoff={missing.kickoff} />
        </span>
      </p>
      <Button type="button" onClick={onOpen}>
        {missing.unsaved ? "Przejdź do zapisu" : "Wpisz typy"}
      </Button>
    </div>
  );
}
