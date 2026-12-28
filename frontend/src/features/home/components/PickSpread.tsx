import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldSelect } from "@/components/ui/field-select";
import { formatScore } from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import type { PlayersPredictions } from "@/features/players-predictions/api/players-predictions";
import { playerPredictionsHash, PlayersPredictionsView } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import type { HomeRound } from "../model/home-stage";
import { pickSpread } from "../model/pick-spread";

const people = (count: number) => polishCount(count, "osoba", "osoby", "osób");

export function PickSpread({
  round,
  players,
  preferredMatchId,
}: {
  round: HomeRound;
  players: PlayersPredictions["players"];
  preferredMatchId?: string;
}) {
  const [chosenId, setChosenId] = useState<string>();
  const matches = round.matches.filter(
    (match) =>
      match.status.state === MatchState.Finished &&
      players.some(({ predictions }) => predictions.some(({ matchId }) => matchId === match.id)),
  );
  const match =
    matches.find(({ id }) => id === chosenId) ??
    matches.find(({ id }) => id === preferredMatchId) ??
    matches.at(0);
  if (!match) return null;
  const { total, exact, highest, shown, others } = pickSpread(match, players);

  return (
    <section className="home-card" aria-labelledby="home-spread-title">
      <h2 className="home-card-heading" id="home-spread-title">
        Jak typowali gracze
      </h2>
      <FieldSelect
        label="Mecz"
        value={match.id}
        onChange={setChosenId}
        options={matches.map(({ id, homeTeam, awayTeam }) => ({
          value: id,
          label: `${homeTeam.name} – ${awayTeam.name}`,
        }))}
      />
      <p>
        Dokładny wynik {formatScore(match.scores.regulationTime)} trafiło {exact} z {total} osób.
      </p>
      <ul className="home-spread">
        {shown.map(({ score, count, isResult, isOwn }) => (
          <li key={score} data-result={isResult}>
            <strong>{score}</strong>
            <span className="home-spread-bar" aria-hidden="true">
              <span style={{ width: `${(100 * count) / highest}%` }} />
            </span>
            <span>{people(count)}</span>
            {(isResult || isOwn) && (
              <small>
                {[isResult && "wynik meczu", isOwn && "Twój typ"].filter(Boolean).join(", ")}
              </small>
            )}
          </li>
        ))}
      </ul>
      {others > 0 && <p>Inne wyniki: {people(others)}.</p>}
      <Button asChild variant="link">
        <a href={playerPredictionsHash(round.id, PlayersPredictionsView.Matches)}>
          Wszystkie typy graczy
        </a>
      </Button>
    </section>
  );
}
