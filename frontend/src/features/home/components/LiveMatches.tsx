import type { FootballMatch } from "@/features/matches/api/season-matches";
import { formatScore } from "@/features/matches/model/match-presentation";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import type {
  PlayersPredictions,
  SharedPrediction,
} from "@/features/players-predictions/api/players-predictions";
import { points } from "../model/standing";
import { HomeFixtureRow } from "./HomeFixtureRow";

function PickNote({ pick }: { pick: SharedPrediction }) {
  const earned = pick.points ?? pick.provisionalPoints;
  return (
    <>
      Twój typ <b>{formatScore({ home: pick.homeGoals, away: pick.awayGoals })}</b>
      {earned !== undefined && (
        <>
          , <b>{points(earned)}</b>
        </>
      )}
    </>
  );
}

export function LiveMatches({
  matches,
  shared,
  seasonCode,
}: {
  matches: readonly FootballMatch[];
  /** Picks of all players, revealed match by match at kickoff. */
  shared: PlayersPredictions | undefined;
  seasonCode: string;
}) {
  const picks = shared?.players.find((player) => player.isCurrentPlayer)?.predictions;

  function note({ id, kickoffAt }: FootballMatch) {
    const pick = picks?.find(({ matchId }) => matchId === id);
    if (pick) return <PickNote pick={pick} />;
    // An answer from before the kickoff leaves the pick out, so it does not prove a missing one.
    const revealed = shared && kickoffAt && Date.parse(shared.serverNow) >= Date.parse(kickoffAt);
    return revealed ? predictionCopy.noPick : undefined;
  }

  return (
    <section className="home-card" aria-labelledby="home-live-title">
      <h2 className="home-card-heading" id="home-live-title">
        Teraz grają
      </h2>
      <div className="home-fixtures">
        {matches.map((match) => (
          <HomeFixtureRow key={match.id} match={match} seasonCode={seasonCode} note={note(match)} />
        ))}
      </div>
    </section>
  );
}
