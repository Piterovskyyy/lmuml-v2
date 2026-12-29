import type { FootballMatch } from "@/features/matches/api/season-matches";
import { countedScore, formatScore } from "@/features/matches/model/match-presentation";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import type {
  PlayersPredictions,
  SharedPrediction,
} from "@/features/players-predictions/api/players-predictions";
import type { NextGoalPlaces } from "@/features/ranking/api/player-ranking";
import { goalOutcomes, whomToSupport } from "../model/next-goals";
import { points, type StandingRow } from "../model/standing";
import { GoalOutcomes } from "./GoalOutcomes";
import { HomeFixtureRow } from "./HomeFixtureRow";

function PickNote({ match, pick }: { match: FootballMatch; pick: SharedPrediction }) {
  const counted = countedScore(match);
  const earned = pick.points ?? pick.provisionalPoints;
  return (
    <>
      Twój typ <b>{formatScore({ home: pick.homeGoals, away: pick.awayGoals })}</b>
      {earned !== undefined && (
        <>
          , <b>{points(earned)}</b>
          {counted && ` za wynik po 90 min (${formatScore(counted)})`}
        </>
      )}
    </>
  );
}

export function LiveMatches({
  matches,
  shared,
  player,
  nextGoals = [],
  shownAt,
  seasonCode,
  onOpenMatchChange,
}: {
  matches: readonly FootballMatch[];
  /** Picks of all players, revealed match by match at kickoff. */
  shared: PlayersPredictions | undefined;
  /** The player's row in the live ranking. */
  player: StandingRow | undefined;
  /** What one more goal would change in that ranking. */
  nextGoals: readonly NextGoalPlaces[] | undefined;
  /** The time of the last results when they are delayed. Advice needs the current score. */
  shownAt: string | undefined;
  seasonCode: string;
  onOpenMatchChange: (match: FootballMatch | null) => void;
}) {
  const picks = shared?.players.find((player) => player.isCurrentPlayer)?.predictions;

  function note(match: FootballMatch) {
    const { id, kickoffAt } = match;
    const pick = picks?.find(({ matchId }) => matchId === id);
    if (pick) return <PickNote match={match} pick={pick} />;
    // An answer from before the kickoff leaves the pick out, so it does not prove a missing one.
    const revealed = shared && kickoffAt && Date.parse(shared.serverNow) >= Date.parse(kickoffAt);
    return revealed ? predictionCopy.noPick : undefined;
  }

  const rows = matches.map((match) => ({
    match,
    outcomes: shownAt ? [] : goalOutcomes(match, nextGoals),
  }));
  const advice =
    player &&
    whomToSupport(
      player,
      rows.flatMap(({ outcomes }) => outcomes),
    );

  return (
    <section className="home-card" aria-labelledby="home-live-title">
      <h2 className="home-card-heading" id="home-live-title">
        {shownAt ? `Wyniki z ${shownAt}` : advice ? "Komu kibicować" : "Teraz grają"}
      </h2>
      {advice && <p>{advice}</p>}
      <div className="home-fixtures">
        {rows.map(({ match, outcomes }) => (
          <div key={match.id}>
            <HomeFixtureRow
              match={match}
              seasonCode={seasonCode}
              note={note(match)}
              shownAt={shownAt}
              onOpenMatchChange={onOpenMatchChange}
            />
            {player && outcomes.length > 0 && <GoalOutcomes outcomes={outcomes} player={player} />}
          </div>
        ))}
      </div>
    </section>
  );
}
