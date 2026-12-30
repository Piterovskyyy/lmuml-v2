import { useId, useMemo, useState, type ReactNode } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldSelect } from "@/components/ui/field-select";
import { MatchState } from "@/features/matches/model/match-status";
import { useMatchdayRefresh } from "@/features/matches/model/use-matchday-refresh";
import { useSeasonUpdates } from "@/features/matches/model/use-season-updates";
import { PORTFOLIO_SEASON_CODE } from "@/features/matches/model/season-selection";
import { usePublishedRounds } from "@/features/predictions/api/use-published-rounds";
import { IncompleteRoundsNotice } from "@/features/predictions/components/IncompleteRoundsNotice";
import { canRevealPrediction } from "@/features/predictions/model/prediction-availability";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import { commonCopy } from "@/lib/common-copy";
import { normalizedSearch } from "@/lib/normalize-search";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import {
  AppPage,
  duelHash,
  PLAYER_PAGES,
  playerPredictionsHash,
  PlayersPredictionsView,
  readPlayerPredictionsOptions,
  readPlayerRouteId,
  roundHash,
} from "@/lib/player-routes";
import { PlayersPredictionsReadStatus, usePlayersPredictions } from "./api/use-players-predictions";
import { MatchPredictionDistributions } from "./components/MatchPredictionDistributions";
import { ModelComparison } from "./components/ModelComparison";
import { PlayerDuel } from "./components/PlayerDuel";
import { useDuelSelection } from "./model/use-duel-selection";
import { PlayerPredictionsCard } from "./components/PlayerPredictionsCard";
import "../ranking/ranking.css";
import "./players-predictions.css";

const viewLabels = {
  [PlayersPredictionsView.Players]: "Według gracza",
  [PlayersPredictionsView.Matches]: "Rozkład typów",
  [PlayersPredictionsView.ModelComparison]: "Gracze kontra model",
} satisfies Record<PlayersPredictionsView, string>;

const refreshStates = new Set([
  MatchState.Scheduled,
  MatchState.Live,
  MatchState.Break,
  MatchState.Suspended,
  MatchState.Finished,
  MatchState.Awarded,
]);

export function PlayersPredictionsPage({
  seasonCode,
  navigation,
  page = AppPage.PlayerPredictions,
}: {
  seasonCode: string;
  navigation?: ReactNode;
  page?: AppPage.PlayerPredictions | AppPage.PlayerDuel;
}) {
  const roundSelectId = useId();
  const searchId = useId();
  const playerDetailsId = useId();
  const {
    data: season,
    loading: loadingRounds,
    failed: roundsFailed,
    seasonMissing,
    reload: reloadRounds,
  } = usePublishedRounds(seasonCode);
  const hash = usePlayerHash();
  const selectedRoundId = readPlayerRouteId(hash, PLAYER_PAGES[page].href, "round");
  const { view, ownComparison } = readPlayerPredictionsOptions(hash);
  const [query, setQuery] = useState("");
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);
  const rounds = season?.rounds ?? [];
  // A round is published before its first match. Until then it has no picks to show.
  // Checked when the rounds are read, so typing or opening a card cannot switch the round.
  const latestStartedRound = useMemo(() => {
    const now = Date.now();
    return season?.rounds.find(({ matches }) =>
      matches.some((match) => canRevealPrediction(match, now)),
    );
  }, [season]);
  const selectedRound = rounds.find(({ id }) => id === selectedRoundId);
  const round = selectedRound ?? latestStartedRound ?? rounds[0];
  const { current, reload: reloadPicks } = usePlayersPredictions(round?.id);
  const data = current?.data;
  const loading = current?.status === PlayersPredictionsReadStatus.Loading;
  const isDuel = page === AppPage.PlayerDuel;
  const previousRound =
    isDuel &&
    round &&
    data &&
    data.players.filter((player) => player.predictions.length > 0).length < 2
      ? rounds.find(
          (candidate) =>
            candidate.number < round.number &&
            candidate.matches.some(
              (match) => match.kickoffAt && Date.parse(match.kickoffAt) <= Date.now(),
            ),
        )
      : undefined;
  const duel = useDuelSelection(seasonCode, isDuel ? data : undefined);
  const viewer = data?.players.find((player) => player.isCurrentPlayer);
  const linkedPlayerId = readPlayerRouteId(hash, PLAYER_PAGES[AppPage.PlayerDuel].href, "player");
  const linkedDuel = viewer && linkedPlayerId ? [viewer.id, linkedPlayerId] : undefined;

  // Another round keeps the pair that came with the link.
  function duelRoundHash(roundId: string) {
    return linkedPlayerId
      ? duelHash(roundId, linkedPlayerId)
      : roundHash(AppPage.PlayerDuel, roundId);
  }

  function reload() {
    reloadRounds();
    reloadPicks();
  }

  function refresh() {
    if (!loading) reload();
  }

  useSeasonUpdates(seasonCode, reload, {
    // New results do not bring back a missing round or a lost access.
    enabled:
      Boolean(season) &&
      current?.status !== PlayersPredictionsReadStatus.Missing &&
      current?.status !== PlayersPredictionsReadStatus.Unavailable,
    fixturesCapturedAt: season?.fixturesCapturedAt,
    fixturesRevision: season?.fixturesRevision,
  });

  // Without a chosen round the first kickoff of a later one changes the round on the page.
  const kickoffs = useMemo(
    () =>
      (selectedRound ? [selectedRound] : (season?.rounds ?? [])).flatMap(({ matches }) =>
        matches.flatMap((match) =>
          match.kickoffAt && refreshStates.has(match.status.state) ? [match.kickoffAt] : [],
        ),
      ),
    [season, selectedRound],
  );
  // Picks are revealed at the kickoff, also without a new result.
  useMatchdayRefresh(kickoffs, refresh, {
    enabled: Boolean(data) && !loading,
  });
  const normalizedQuery = normalizedSearch(query.trim());
  const players =
    data?.players.filter(({ displayName }) =>
      normalizedSearch(displayName.trim()).includes(normalizedQuery),
    ) ?? [];

  return (
    <main
      className="ranking-page page-container"
      tabIndex={-1}
      aria-labelledby="players-predictions-heading"
    >
      <header className="page-heading">
        <h1 id="players-predictions-heading">{PLAYER_PAGES[page].label}</h1>
        <p>
          {isDuel
            ? "Wybierz graczy i porównaj ich punkty mecz po meczu."
            : (season?.season.name ?? "Porównaj typy w swojej rundzie.")}
        </p>
      </header>
      {navigation}

      {loadingRounds && !season && (
        <p className="shared-predictions-message" role="status">
          {predictionCopy.loadingRounds}
        </p>
      )}
      {roundsFailed && (
        <div className="shared-predictions-message">
          <p role="alert">
            {seasonMissing
              ? "Ten sezon jest niedostępny."
              : season
                ? "Nie udało się odświeżyć rund. Pokazujemy poprzednio pobrane dane."
                : "Nie udało się wczytać rund."}
          </p>
          <Button variant="outline" onClick={reloadRounds}>
            {commonCopy.retry}
          </Button>
        </div>
      )}
      {season && rounds.length === 0 && (
        <p className="shared-predictions-message">
          {isDuel
            ? "Pojedynek będzie dostępny po opublikowaniu pierwszej rundy."
            : "Typy graczy pojawią się po opublikowaniu pierwszej rundy."}
        </p>
      )}
      {round && (
        <>
          <div className="players-predictions-controls">
            <div>
              <label htmlFor={roundSelectId}>{predictionCopy.selectRound}</label>
              <FieldSelect
                id={roundSelectId}
                value={round.id}
                onChange={(next) =>
                  writePlayerHash(
                    isDuel ? duelRoundHash(next) : playerPredictionsHash(next, view, ownComparison),
                  )
                }
                options={rounds.map((item) => ({ value: item.id, label: item.name }))}
              />
            </div>
            <Button variant="outline" aria-disabled={loading} onClick={refresh}>
              <RefreshCw aria-hidden="true" size={17} /> {commonCopy.refresh}
            </Button>
          </div>
          <IncompleteRoundsNotice rounds={[round]} />
          {isDuel && !!round.unavailableMatchCount && (
            <p className="shared-predictions-message">
              Wynik pojedynku obejmuje tylko dostępne mecze.
            </p>
          )}
          {(!current || (loading && !data)) && (
            <p className="shared-predictions-message" role="status">
              Wczytuję typy graczy…
            </p>
          )}
          {current?.status === PlayersPredictionsReadStatus.Unavailable && (
            <div className="shared-predictions-message">
              <p role="alert">Typy graczy są chwilowo niedostępne.</p>
              <Button variant="outline" onClick={refresh}>
                {commonCopy.retry}
              </Button>
            </div>
          )}
          {current?.status === PlayersPredictionsReadStatus.Missing && (
            <p className="shared-predictions-message" role="alert">
              Ta runda jest niedostępna. Wybierz inną rundę.
            </p>
          )}
          {current?.status === PlayersPredictionsReadStatus.Error && (
            <div className="shared-predictions-message">
              <p role="alert">
                {data
                  ? "Nie udało się odświeżyć typów. Pokazujemy poprzednio pobrane dane."
                  : "Nie udało się wczytać typów graczy."}
              </p>
              <Button variant="outline" onClick={refresh}>
                {commonCopy.retry}
              </Button>
            </div>
          )}
          {previousRound && (
            <Button asChild variant="outline">
              <a href={duelRoundHash(previousRound.id)}>
                Sprawdź poprzednią rundę · {previousRound.name}
              </a>
            </Button>
          )}
          {data && isDuel && (
            <PlayerDuel
              matches={round.matches}
              data={data}
              playerIds={linkedDuel ?? duel.playerIds}
              onPlayersChange={(ids) => {
                duel.choose(ids);
                if (linkedDuel) writePlayerHash(roundHash(AppPage.PlayerDuel, round.id));
              }}
            />
          )}
          {data && !isDuel && (
            <div
              className="players-predictions-views"
              role="group"
              aria-label="Sposób wyświetlania typów"
            >
              {Object.values(PlayersPredictionsView).map((option) => (
                <Button
                  key={option}
                  type="button"
                  variant={view === option ? "default" : "outline"}
                  aria-pressed={view === option}
                  onClick={() => {
                    if (option !== view) writePlayerHash(playerPredictionsHash(round.id, option));
                  }}
                >
                  {viewLabels[option]}
                </Button>
              ))}
            </div>
          )}
          {data && !isDuel && view === PlayersPredictionsView.Matches && (
            <MatchPredictionDistributions matches={round.matches} data={data} />
          )}
          {data && !isDuel && view === PlayersPredictionsView.ModelComparison && (
            <ModelComparison
              key={`${round.id}:${ownComparison}`}
              matches={round.matches}
              data={data}
              forecasts={round.modelForecasts ?? []}
              demo={seasonCode === "demo-2026" || seasonCode === PORTFOLIO_SEASON_CODE}
              ownComparison={ownComparison}
            />
          )}
          {data && !isDuel && view === PlayersPredictionsView.Players && (
            <>
              <div className="players-predictions-search">
                <label htmlFor={searchId}>{commonCopy.playerSearchLabel}</label>
                <div>
                  <Search aria-hidden="true" size={18} />
                  <Input
                    id={searchId}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={commonCopy.playerSearchPlaceholder}
                  />
                </div>
              </div>
              {players.length === 0 && (
                <p className="shared-predictions-message">
                  {data.players.length === 0
                    ? "W tej rundzie nie ma jeszcze ujawnionych typów."
                    : "Nie znaleziono gracza o tej nazwie."}
                </p>
              )}
              <div className="shared-players-list" aria-busy={loading}>
                {players.map((player) => (
                  <PlayerPredictionsCard
                    key={player.id}
                    player={player}
                    matches={round.matches}
                    seasonCode={seasonCode}
                    serverNow={data.serverNow}
                    expanded={expandedPlayerId === player.id}
                    detailsId={`${playerDetailsId}-${player.id}`}
                    onToggle={() =>
                      setExpandedPlayerId(expandedPlayerId === player.id ? null : player.id)
                    }
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
