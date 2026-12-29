import { Button } from "@/components/ui/button";
import { IncompleteRoundsNotice } from "@/features/predictions/components/IncompleteRoundsNotice";
import { canEditPrediction } from "@/features/predictions/model/prediction-availability";
import { AppPage, PLAYER_PAGES } from "@/lib/player-routes";
import type { ReactNode } from "react";
import { HomeStage, isUnderway } from "../model/home-stage";
import { byKickoff } from "../model/kickoff-groups";
import { standingRows } from "../model/standing";
import type { HomeData } from "../model/use-home-data";
import { GuestHeader } from "./GuestHeader";
import { HomeFixtureRow } from "./HomeFixtureRow";
import { HomeRanking } from "./HomeRanking";
import { HomeRoundRecap } from "./HomeRoundRecap";
import { PickSpread } from "./PickSpread";
import { TryScoring } from "./TryScoring";

const VISIBLE_FIXTURES = 4;

export function GuestHome({
  data,
  notice,
  offerAccount,
}: {
  data: HomeData;
  notice: ReactNode;
  /** False when the server could not say who is signed in, or the notice asks to sign in again. */
  offerAccount: boolean;
}) {
  const { seasonCode, stage, round, rounds, now, picks, shownAt } = data;
  const live = stage === HomeStage.Live;
  const matches = rounds.flatMap((item) => item.matches).sort(byKickoff);
  const underway = matches.filter((match) => isUnderway(match, now));
  const open = matches.filter((match) => canEditPrediction(match, now));
  const fixtures = [...underway, ...open].slice(0, VISIBLE_FIXTURES);
  const rows =
    data.ranking.data &&
    standingRows(data.ranking.data, live).map((row) => ({ ...row, isCurrentPlayer: false }));

  return (
    <div className="home-start">
      <div className="home-top">
        <GuestHeader
          seasonCode={seasonCode}
          roundId={data.openRoundId}
          offerAccount={offerAccount}
        />
        {notice}
        <IncompleteRoundsNotice rounds={rounds} />
      </div>
      {data.published && <TryScoring rounds={rounds} shownAt={shownAt} />}
      <div className="home-side">
        {(rows || !data.ranking.failed) && (
          <HomeRanking rows={rows} live={live ? { shownAt } : undefined} places={[]} />
        )}
        {data.recap && (
          <HomeRoundRecap recap={{ ...data.recap, personal: null }} showResult={false} />
        )}
      </div>
      {stage === HomeStage.After && round && picks && (
        <PickSpread
          round={round}
          players={picks.players.map((player) => ({ ...player, isCurrentPlayer: false }))}
        />
      )}
      {fixtures.length > 0 && (
        <section className="home-card" aria-labelledby="home-fixtures-title">
          <header className="home-card-title">
            <h2 className="home-card-heading" id="home-fixtures-title">
              {underway.length === 0
                ? "Najbliższe mecze"
                : shownAt
                  ? `Wyniki z ${shownAt}`
                  : "Teraz i wkrótce"}
            </h2>
            <Button asChild variant="link">
              <a href={PLAYER_PAGES[AppPage.Competitions].href}>Wszystkie</a>
            </Button>
          </header>
          <div className="home-fixtures">
            {fixtures.map((match) => (
              <HomeFixtureRow
                key={match.id}
                match={match}
                seasonCode={seasonCode}
                shownAt={underway.includes(match) ? shownAt : undefined}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
