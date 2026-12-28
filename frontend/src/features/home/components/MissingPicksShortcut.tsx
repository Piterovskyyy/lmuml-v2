import { Button } from "@/components/ui/button";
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
    <div className="home-shortcut">
      <p>
        <strong>Brakuje {polishCount(missing.count, "typu", "typów", "typów")}</strong>
        <span>
          <Deadline kickoff={missing.kickoff} />
        </span>
      </p>
      <Button type="button" onClick={onOpen}>
        Wpisz typy
      </Button>
    </div>
  );
}
