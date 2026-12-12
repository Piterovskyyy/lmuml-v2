import { useId, useMemo } from "react";
import { ChartNoAxesColumn, Clock, ListOrdered, RefreshCw, UserRound } from "lucide-react";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { commonCopy } from "@/lib/common-copy";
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
import {
  EMPTY_PREDICTION_ROUNDS,
  useOpenPredictionRound,
} from "../model/use-open-prediction-round";
import { useMatchdayRefresh } from "@/features/matches/model/use-matchday-refresh";
import { usePredictionSession } from "../api/use-prediction-session";
import { usePublishedRounds } from "../api/use-published-rounds";
import { PlayerRoundPredictions } from "./PlayerRoundPredictions";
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
  const { data, loading, failed, seasonMissing, reload } = usePublishedRounds(seasonCode);
  const rounds = useMemo(
    () => (data ? [...data.rounds].sort((a, b) => b.number - a.number) : EMPTY_PREDICTION_ROUNDS),
    [data],
  );
  const { next, now } = useOpenPredictionRound(rounds);
  const selectedRound = rounds.find(({ id }) => id === selectedId);
  const round = selectedRound ?? rounds.find(({ id }) => id === next?.round.id) ?? rounds[0];
  const { state: sessionState, player, refresh } = usePredictionSession(active && Boolean(round));
  const canShowPredictions = active && sessionState.status === "ready" && Boolean(player);
  const kickoffs = useMemo(
    () => round?.matches.flatMap(({ kickoffAt }) => (kickoffAt ? [kickoffAt] : [])),
    [round],
  );
  useMatchdayRefresh(kickoffs, reload, { active, enabled: Boolean(round) });

  return (
    <main
      tabIndex={-1}
      className="page-container published-rounds"
      aria-labelledby="published-rounds-title"
    >
      <header className="published-heading">
        <div>
          <div className="section-kicker">
            <span className="line-accent" /> {data?.competition.name ?? "Rundy typowania"}
          </div>
          <h1 id="published-rounds-title">
            Moje <span>typy</span>
          </h1>
          <p>Typuj wyniki meczów z opublikowanych rund.</p>
        </div>
        {data && <p className="published-season">{data.season.name}</p>}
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
          {selectedId !== undefined && !selectedRound && (
            <p className="published-message" role="status">
              Runda z linku jest niedostępna w tym sezonie.
            </p>
          )}
          <div className="published-controls">
            {round && (
              <div>
                <label htmlFor={roundSelectId}>{predictionCopy.selectRound}</label>
                <NativeSelect
                  id={roundSelectId}
                  value={round.id}
                  onChange={(event) =>
                    writePlayerHash(roundHash(AppPage.Predictions, event.target.value))
                  }
                >
                  {rounds.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.matches.some((match) => canEditPrediction(match, now))
                        ? " · Typowanie otwarte"
                        : ""}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {round && (
              <CopyLinkButton
                href={roundHref(AppPage.Predictions, seasonCode, round.id)}
                label="Kopiuj link do rundy"
              />
            )}
            <Button type="button" variant="outline" disabled={loading} onClick={reload}>
              <RefreshCw aria-hidden="true" /> {loading ? "Odświeżam…" : commonCopy.refresh}
            </Button>
          </div>
          {round ? (
            <>
              <div className="published-round-header">
                <h2 id="published-current-heading" className="published-round-title">
                  {round.name}
                </h2>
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
              {round.awaitingFinal && (
                <p className="published-message published-final">
                  <Clock size={18} aria-hidden="true" />
                  Mecz finałowy pojawi się w tej rundzie, gdy administrator potwierdzi spotkanie.
                </p>
              )}
              {!canShowPredictions && (
                <>
                  {sessionState.status === "ready" && (
                    <div className="published-sign-in">
                      <p>Zaloguj się, aby zapisywać i zmieniać swoje typy.</p>
                      <Button asChild>
                        <a href={predictionSignInHref(round.id)}>
                          <UserRound aria-hidden="true" /> {predictionCopy.signIn}
                        </a>
                      </Button>
                    </div>
                  )}
                  {sessionState.status === "checking" && (
                    <p className="published-message" role="status">
                      Sprawdzam sesję gracza…
                    </p>
                  )}
                  {sessionState.status === "error" && (
                    <div className="published-message">
                      <p role="alert">Nie udało się sprawdzić sesji gracza.</p>
                      <Button type="button" variant="outline" onClick={refresh}>
                        {commonCopy.retry}
                      </Button>
                    </div>
                  )}
                  <PublishedRoundMatches
                    key={round.id}
                    matches={round.matches}
                    seasonCode={seasonCode}
                  />
                </>
              )}
              {player && (
                <PlayerRoundPredictions
                  key={player.player.id}
                  playerId={player.player.id}
                  round={round}
                  seasonCode={seasonCode}
                  active={canShowPredictions}
                  csrfToken={player.csrfToken}
                  refreshSession={refresh}
                  refreshFixtures={reload}
                  onEdit={
                    selectedRound
                      ? undefined
                      : () => writePlayerHash(roundHash(AppPage.Predictions, round.id), true)
                  }
                />
              )}
            </>
          ) : (
            <div className="published-message published-empty">
              <ListOrdered size={24} aria-hidden="true" />
              <div>
                <h2 id="published-current-heading">Brak opublikowanych rund</h2>
                <p>Gdy administrator opublikuje rundę w tym sezonie, pojawi się tutaj.</p>
              </div>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
