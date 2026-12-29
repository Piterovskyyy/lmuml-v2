import { useId, useMemo, useState } from "react";
import { ChartNoAxesColumn, Clock, RefreshCw, UserRound } from "lucide-react";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { Button } from "@/components/ui/button";
import { FieldSelect } from "@/components/ui/field-select";
import { commonCopy } from "@/lib/common-copy";
import { cn } from "@/lib/utils";
import { useFrozen } from "@/lib/use-frozen";
import { usePageLeave } from "@/lib/use-page-leave";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import {
  AppPage,
  PLAYER_PAGES,
  PlayersPredictionsView,
  playerPredictionsHash,
  predictionSignInHref,
  readPlayerRouteId,
  roundHash,
  roundHref,
} from "@/lib/player-routes";
import { predictionCopy } from "../model/prediction-copy";
import { canEditPrediction } from "../model/prediction-availability";
import { useDefaultRound } from "../model/use-default-round";
import {
  EMPTY_PREDICTION_ROUNDS,
  useOpenPredictionRound,
} from "../model/use-open-prediction-round";
import { useOtherOpenRounds } from "../model/use-other-open-rounds";
import { useMatchdayRefresh } from "@/features/matches/model/use-matchday-refresh";
import { useSeasonUpdates } from "@/features/matches/model/use-season-updates";
import { usePredictionSession } from "../api/use-prediction-session";
import { usePublishedRounds } from "../api/use-published-rounds";
import { IncompleteRoundsNotice } from "./IncompleteRoundsNotice";
import { OtherOpenRounds } from "./OtherOpenRounds";
import { PracticeNotice } from "@/features/account/components/PracticeNotice";
import { PredictionHistoryDialog } from "./PredictionHistoryDialog";
import { PlayerRoundPredictions } from "./PlayerRoundPredictions";
import { PredictionInterruption, SessionEnded } from "./PredictionInterruption";
import { PublishedRoundMatches } from "./PublishedRoundMatches";
import "../published-rounds.css";

export function PublishedPredictionsPage({
  seasonCode,
  active = true,
}: {
  seasonCode: string;
  active?: boolean;
}) {
  const hash = usePlayerHash();
  const selectedId = readPlayerRouteId(hash, PLAYER_PAGES[AppPage.Predictions].href, "round");
  const roundSelectId = useId();
  const { data, loading, failed, seasonMissing, reload } = usePublishedRounds(
    seasonCode,
    0,
    active,
  );
  const rounds = useMemo(
    () => (data ? [...data.rounds].sort((a, b) => b.number - a.number) : EMPTY_PREDICTION_ROUNDS),
    [data],
  );
  const { next, now } = useOpenPredictionRound(rounds);
  const selectedRound = rounds.find(({ id }) => id === selectedId);
  const defaultRoundId = useDefaultRound(data, next?.round.id ?? rounds[0]?.id, {
    active,
    chosen: Boolean(selectedRound),
  });
  const round = selectedRound ?? rounds.find(({ id }) => id === defaultRoundId);
  const { state: sessionState, player, refresh } = usePredictionSession(active && Boolean(round));
  const canShowPredictions = active && sessionState.status === "ready" && Boolean(player);
  const checkingSession = active && sessionState.status === "checking" && Boolean(player);
  const otherRounds = useOtherOpenRounds(rounds, round?.id, now, {
    playerId: player?.player.id,
    checking: !canShowPredictions,
  });
  const [editedRoundId, setEditedRoundId] = useState<string>();
  usePageLeave(active, () => setEditedRoundId(undefined));
  if (editedRoundId !== undefined && editedRoundId !== round?.id) setEditedRoundId(undefined);
  const listedRounds = useFrozen(otherRounds, editedRoundId !== undefined);
  const kickoffs = useMemo(
    () => round?.matches.flatMap(({ kickoffAt }) => (kickoffAt ? [kickoffAt] : [])),
    [round],
  );
  useSeasonUpdates(seasonCode, reload, {
    enabled: active && Boolean(round),
    fixturesCapturedAt: data?.fixturesCapturedAt,
    fixturesRevision: data?.fixturesRevision,
  });
  // Availability and forecasts can change independently of the fixture revision.
  useMatchdayRefresh(kickoffs, reload, { active, enabled: Boolean(round) });

  return (
    <main
      tabIndex={-1}
      className="page-container published-rounds"
      aria-labelledby="published-rounds-title"
    >
      <header className="page-heading">
        <h1 id="published-rounds-title">Moje typy</h1>
        <p>{data ? `${data.competition.name} · ${data.season.name}` : "Rundy typowania"}</p>
      </header>

      {loading && !data && (
        <p className="published-message" role="status">
          {predictionCopy.loadingRounds}
        </p>
      )}
      {failed && (
        <div className="published-message">
          <p role="alert">
            {seasonMissing
              ? "Nie znaleziono tego sezonu."
              : data
                ? "Nie udało się odświeżyć danych. Pokazujemy ostatnio pobrane rundy."
                : "Nie udało się pobrać rund. Spróbuj ponownie."}
          </p>
          {!data && (
            <Button type="button" variant="outline" onClick={reload}>
              {commonCopy.retry}
            </Button>
          )}
        </div>
      )}

      {data && (
        <section aria-labelledby="published-current-heading">
          {selectedId !== undefined && !selectedRound && !failed && (
            <p className="published-message" role="status">
              {loading
                ? predictionCopy.loadingRounds
                : "Runda z linku jest niedostępna w tym sezonie."}
            </p>
          )}
          <div className="published-controls">
            {round && (
              <div>
                <label htmlFor={roundSelectId}>{predictionCopy.selectRound}</label>
                <FieldSelect
                  id={roundSelectId}
                  value={round.id}
                  onChange={(next) => writePlayerHash(roundHash(AppPage.Predictions, next))}
                  options={rounds.map((item) => ({
                    value: item.id,
                    label:
                      item.name +
                      (item.matches.some((match) => canEditPrediction(match, now))
                        ? " · Typowanie otwarte"
                        : ""),
                  }))}
                />
              </div>
            )}
            {round && (
              <div className="published-share">
                <CopyLinkButton
                  href={roundHref(AppPage.Predictions, seasonCode, round.id)}
                  label="Kopiuj link do rundy"
                />
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              className="published-refresh"
              disabled={loading}
              onClick={reload}
            >
              <RefreshCw
                aria-hidden="true"
                className={loading ? "motion-safe:animate-spin" : undefined}
              />{" "}
              {loading ? "Odświeżam…" : commonCopy.refresh}
            </Button>
          </div>
          {round ? (
            <>
              <div className="published-round-header">
                <h2 id="published-current-heading" className="published-round-title">
                  {round.name}
                </h2>
                {canShowPredictions && player && (
                  <PredictionHistoryDialog
                    refreshSession={refresh}
                    key={`${player.player.id}-${round.id}`}
                    playerId={player.player.id}
                    roundId={round.id}
                    roundName={round.name}
                  />
                )}
                {canShowPredictions && Boolean(round.modelForecasts?.length) && (
                  <Button asChild variant="ghost" className="published-model-link">
                    <a
                      href={playerPredictionsHash(
                        round.id,
                        PlayersPredictionsView.ModelComparison,
                        true,
                      )}
                    >
                      <ChartNoAxesColumn aria-hidden="true" /> Porównaj z modelem
                    </a>
                  </Button>
                )}
              </div>
              <IncompleteRoundsNotice rounds={rounds} />
              {(canShowPredictions || checkingSession) && listedRounds.length > 0 && (
                <div className="published-other-rounds">
                  <OtherOpenRounds rounds={listedRounds} />
                </div>
              )}
              {round.awaitingFinal && (
                <p className="published-message published-final">
                  <Clock size={18} aria-hidden="true" />
                  Mecz finałowy pojawi się w tej rundzie, gdy administrator potwierdzi spotkanie.
                </p>
              )}
              {!canShowPredictions && round.matches.length > 0 && (
                <>
                  {sessionState.status === "ready" && sessionState.session.readOnly && (
                    <PracticeNotice />
                  )}
                  {sessionState.status === "ready" &&
                    !sessionState.session.readOnly &&
                    (sessionState.endedPlayerId ? (
                      <SessionEnded playerId={sessionState.endedPlayerId} roundId={round.id} />
                    ) : (
                      <div className="published-sign-in">
                        <p>Zaloguj się, aby zapisywać i zmieniać swoje typy.</p>
                        <Button asChild>
                          <a href={predictionSignInHref(round.id)}>
                            <UserRound aria-hidden="true" /> {predictionCopy.signIn}
                          </a>
                        </Button>
                      </div>
                    ))}
                  {sessionState.status === "checking" && (
                    <p
                      className={cn("published-message", player && "prediction-interruption")}
                      role="status"
                    >
                      Sprawdzam sesję gracza…
                    </p>
                  )}
                  {sessionState.status === "error" && player && (
                    <PredictionInterruption
                      playerId={player.player.id}
                      roundId={round.id}
                      message={predictionCopy.serverUnavailable}
                      onRetry={refresh}
                    />
                  )}
                  {sessionState.status === "error" && !player && (
                    <div className="published-message">
                      <p role="alert">Nie udało się sprawdzić sesji gracza.</p>
                      <Button type="button" variant="outline" onClick={refresh}>
                        {commonCopy.retry}
                      </Button>
                    </div>
                  )}
                  {!checkingSession && (
                    <PublishedRoundMatches
                      key={round.id}
                      matches={round.matches}
                      seasonCode={seasonCode}
                    />
                  )}
                </>
              )}
              {player && round.matches.length > 0 && (
                <PlayerRoundPredictions
                  key={player.player.id}
                  playerId={player.player.id}
                  round={round}
                  seasonCode={seasonCode}
                  active={canShowPredictions}
                  checkingSession={checkingSession}
                  csrfToken={player.csrfToken}
                  refreshSession={refresh}
                  refreshFixtures={reload}
                  onEdit={() => {
                    setEditedRoundId(round.id);
                    if (!selectedRound) {
                      writePlayerHash(roundHash(AppPage.Predictions, round.id), true);
                    }
                  }}
                />
              )}
            </>
          ) : (
            <div className="published-message published-empty">
              <h2 id="published-current-heading">Brak opublikowanych rund</h2>
              <p>Gdy administrator opublikuje rundę w tym sezonie, pojawi się tutaj.</p>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
