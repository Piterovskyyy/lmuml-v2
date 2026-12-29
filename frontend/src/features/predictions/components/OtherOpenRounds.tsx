import { Button } from "@/components/ui/button";
import { AppPage, roundHash } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import type { OpenRound } from "../model/use-other-open-rounds";

/** Leads to rounds with missing picks that the page does not show. */
export function OtherOpenRounds({ rounds }: { rounds: readonly OpenRound[] }) {
  return rounds.map(({ id, number, missing }) => (
    <Button key={id} asChild variant="link">
      <a href={roundHash(AppPage.Predictions, id)}>
        W rundzie {number} brakuje {polishCount(missing, "typu", "typów", "typów")}
      </a>
    </Button>
  ));
}
