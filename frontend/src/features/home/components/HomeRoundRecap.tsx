import { Button } from "@/components/ui/button";
import { AppPage, matchHash, roundHash } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import type { RoundRecap } from "../api/round-recap";
import { points } from "../model/standing";

const VISIBLE_NAMES = 2;

function names(players: readonly { displayName: string }[]) {
  const visible = players.slice(0, VISIBLE_NAMES).map(({ displayName }) => displayName);
  const others = players.length - visible.length;
  return visible.join(", ") + (others > 0 ? ` i jeszcze ${others}` : "");
}

// No-break spaces keep the number together with its word.
function placesUp(count: number) {
  return `o ${polishCount(count, "miejsce", "miejsca", "miejsc")}`.replaceAll(" ", "\u00a0");
}

export function HomeRoundRecap({
  recap,
  showResult,
}: {
  recap: RoundRecap;
  /** The header already gives the player's result when it describes the same round. */
  showResult: boolean;
}) {
  const { round, winners, biggestClimbers, personal } = recap;
  const best = personal?.bestMatch;
  return (
    <section className="home-card home-recap" aria-labelledby="home-recap-title">
      <h2 className="home-card-heading" id="home-recap-title">
        {round.name}, podsumowanie
      </h2>
      <dl className="home-facts">
        {personal && showResult && (
          <div>
            <dt>Twój wynik</dt>
            <dd>
              {points(personal.points)}
              {personal.position && `, ${personal.position}. miejsce`}
            </dd>
          </div>
        )}
        {best && (
          <div>
            <dt>Twój najlepszy typ</dt>
            <dd>
              <a href={matchHash(best.matchId)}>
                {best.homeTeamName} – {best.awayTeamName}, {points(best.points)}
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt>Najwięcej punktów</dt>
          <dd>
            {winners.length > 0
              ? `${names(winners)}, ${points(winners[0].points)}`
              : "Brak rozliczonych typów"}
          </dd>
        </div>
        {biggestClimbers.length > 0 && (
          <div>
            <dt>Największy awans</dt>
            <dd>
              {names(biggestClimbers)}, {placesUp(biggestClimbers[0].placesGained)}
            </dd>
          </div>
        )}
      </dl>
      <Button asChild variant="link">
        <a href={roundHash(AppPage.Ranking, round.id)}>Ranking rundy</a>
      </Button>
    </section>
  );
}
