import { Button } from "@/components/ui/button";
import { AppPage, roundHash } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import type { OpenRound } from "../model/use-other-open-rounds";

/** Leads to rounds with missing or unsaved picks that the page does not show. */
export function OtherOpenRounds({ rounds }: { rounds: readonly OpenRound[] }) {
  return rounds.map(({ id, number, missing, unsaved }) => (
    <Button key={id} asChild variant="link">
      <a href={roundHash(AppPage.Predictions, id)}>
        W rundzie {number}{" "}
        {unsaved > 0
          ? `masz ${polishCount(unsaved, "niezapisany typ", "niezapisane typy", "niezapisanych typów")}`
          : `brakuje ${polishCount(missing, "typu", "typów", "typów")}`}
      </a>
    </Button>
  ));
}
