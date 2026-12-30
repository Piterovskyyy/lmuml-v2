import { lazy, useRef, useState, type ReactNode } from "react";
import { DeferredContent } from "@/components/DeferredContent";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import type { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { ScoreAnnouncement } from "@/features/matches/components/ScoreAnnouncement";
import { IncompleteRoundsNotice } from "@/features/predictions/components/IncompleteRoundsNotice";
import { canEditPrediction } from "@/features/predictions/model/prediction-availability";
import { hasMatchDraft } from "@/features/predictions/model/round-draft-store";
import { useOtherOpenRounds } from "@/features/predictions/model/use-other-open-rounds";
import { RankingSort } from "@/features/ranking/api/player-ranking";
import { playerPlaces } from "@/features/ranking/model/player-places";
import { useKeptFocus } from "@/lib/use-kept-focus";
import { HomeStage, isUnderway } from "../model/home-stage";
import { sinceLastVisit, useLastVisit, type VisitSnapshot } from "../model/last-visit";
import { playerStanding, standingRows } from "../model/standing";
import type { HomeData } from "../model/use-home-data";
import { HomeRanking } from "./HomeRanking";
import { HomeRoundRecap } from "./HomeRoundRecap";
import { LiveMatches } from "./LiveMatches";
import { MissingPicksShortcut } from "./MissingPicksShortcut";
import { PickSpread } from "./PickSpread";
import { PlayerHeader } from "./PlayerHeader";
import type { MissingPicks, QuickPicksHandle } from "./QuickPicks";

const QuickPicks = lazy(() =>
  import("./QuickPicks").then(({ QuickPicks }) => ({ default: QuickPicks })),
);

type Session = ReturnType<typeof usePredictionSession>;

export function PlayerHome({
  data,
  notice,
  player,
  confirmed,
  refreshSession,
}: {
  data: HomeData;
  notice: ReactNode;
  player: NonNullable<Session["player"]>;
  /** False while the session is checked again, for example after returning to the tab. */
  confirmed: boolean;
  refreshSession: () => void;
}) {
  const { seasonCode, stage, round, rounds, now, shownAt } = data;
  const playerId = player.player.id;
  const ranking = data.ranking.data;
  const live = stage === HomeStage.Live;
  const rows = ranking && standingRows(ranking, live);
  const standing = rows && playerStanding(rows);

  const visitSnapshot: VisitSnapshot | undefined =
    live && round && standing
      ? {
          roundId: round.id,
          points: standing.player.points,
          goals: round.matches.reduce(
            (goals, { scores }) => goals + (scores.total.home ?? 0) + (scores.total.away ?? 0),
            0,
          ),
        }
      : undefined;
  const visit = useLastVisit(playerId, visitSnapshot);

  const page = useRef<HTMLDivElement>(null);
  useKeptFocus(page, confirmed);
  const quickPicks = useRef<QuickPicksHandle>(null);
  const [missing, setMissing] = useState<MissingPicks>();
  // Another round can become the closest one while the player is still typing in this one.
  const [editedRoundIds, setEditedRoundIds] = useState<readonly string[]>([]);
  const editedRound = rounds.find(({ id }) => id === editedRoundIds[0]);
  const picksRound = editedRound?.matches.some((match) => canEditPrediction(match, now))
    ? editedRound
    : // After the last kickoff the edited round stays, to report picks that were not saved in time.
      (rounds.find(({ id }) => id === data.openRoundId) ?? editedRound ?? findMissedRound());

  /** A reload forgets the edited round, but not the scores that this device still keeps. */
  function findMissedRound() {
    return rounds.find(({ id, matches }) =>
      matches.some((match) => isUnderway(match, now) && hasMatchDraft(playerId, id, match.id)),
    );
  }

  const otherRounds = useOtherOpenRounds(rounds, picksRound?.id, now, {
    playerId,
    checking: !confirmed,
  });

  const [openedMatch, setOpenedMatch] = useState<FootballMatch | null>(null);

  const { recap, picks } = data;
  const recapCard = data.loadingRecap ? (
    <p key="recap" className="published-message home-recap home-loading-recap" role="status">
      Wczytuję podsumowanie rundy…
    </p>
  ) : (
    recap && (
      <HomeRoundRecap
        key="recap"
        recap={recap}
        showResult={!(stage === HomeStage.After && recap.round.id === round?.id)}
      />
    )
  );
  const picksCard = picksRound && (
    <DeferredContent
      key="picks"
      fallback={
        <p className="published-message home-loading-picks" role="status">
          Wczytuję Twoje typy…
        </p>
      }
    >
      <QuickPicks
        ref={quickPicks}
        playerId={playerId}
        round={picksRound}
        closedRounds={rounds.filter(
          ({ id, matches }) =>
            id !== picksRound.id &&
            editedRoundIds.includes(id) &&
            matches.some((match) => isUnderway(match, now)),
        )}
        otherRounds={otherRounds}
        active={confirmed}
        csrfToken={player.csrfToken}
        refreshSession={refreshSession}
        refreshFixtures={data.refresh}
        onEdit={(id) => setEditedRoundIds((ids) => (ids[0] === id ? ids : [id, ...ids]))}
        onMissingChange={setMissing}
      />
    </DeferredContent>
  );
  const side = (
    <div className="home-side" key="side">
      {(rows || !data.ranking.failed) && (
        <HomeRanking
          rows={rows}
          live={live ? { shownAt } : undefined}
          duelRoundId={ranking?.latestScoredRound?.id}
          places={playerPlaces(ranking?.entries ?? []).filter(
            ({ sort }) => sort !== RankingSort.Points,
          )}
        />
      )}
      {live && recapCard}
    </div>
  );
  // The details close with their row, so a finished match stays until the player closes them.
  const underway = rounds.flatMap(({ id, matches }) =>
    matches.filter(
      (match) =>
        match.id === openedMatch?.id || (live && id === round?.id && isUnderway(match, now)),
    ),
  );
  const liveCard = underway.length > 0 && (
    <LiveMatches
      key="live"
      matches={underway}
      shared={picks}
      player={standing?.player}
      nextGoals={ranking?.nextGoals}
      shownAt={shownAt}
      seasonCode={seasonCode}
      onOpenMatchChange={setOpenedMatch}
    />
  );
  const spreadCard = round && picks && (
    <PickSpread
      key="spread"
      round={round}
      players={picks.players}
      preferredMatchId={recap?.personal?.bestMatch.matchId}
    />
  );
  // What the player can do now comes first. Keys keep typed scores in place when the stage changes.
  const cards = {
    [HomeStage.Live]: [liveCard, side, picksCard],
    [HomeStage.Before]: [liveCard, picksCard, side, recapCard],
    [HomeStage.After]: [liveCard, recapCard, side, spreadCard],
  }[stage];

  return (
    <div
      ref={page}
      className="home-start"
      // Hide personal data until the session is confirmed, but keep the player's place on the page.
      inert={!confirmed}
      style={{ visibility: confirmed ? undefined : "hidden" }}
    >
      <div className="home-top">
        <PlayerHeader
          stage={stage}
          round={round}
          ranking={ranking}
          rankingFailed={data.ranking.failed}
          standing={standing}
          recap={recap}
          shownAt={shownAt}
          seasonResult={data.seasonResult}
          sinceLastVisit={visitSnapshot ? sinceLastVisit(visit, visitSnapshot, Date.now()) : ""}
        />
        {notice}
        <IncompleteRoundsNotice rounds={rounds} />
        {live && picksRound && missing && (
          <MissingPicksShortcut
            missing={missing}
            onOpen={() => quickPicks.current?.showMissing()}
          />
        )}
      </div>
      {cards}
      <ScoreAnnouncement matches={rounds.flatMap(({ matches }) => matches)} />
    </div>
  );
}
