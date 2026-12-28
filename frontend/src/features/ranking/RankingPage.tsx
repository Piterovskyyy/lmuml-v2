import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, ListFilter, RefreshCw } from "lucide-react";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { commonCopy } from "@/lib/common-copy";
import { HttpStatus, isAccessDeniedStatus } from "@/lib/http-status";
import { normalizedSearch } from "@/lib/normalize-search";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import {
  AppPage,
  PLAYER_PAGES,
  readPlayerRouteId,
  readRankingSort,
  roundHash,
  roundHref,
} from "@/lib/player-routes";
import { useMatchdayRefresh } from "@/features/matches/model/use-matchday-refresh";
import { useSeasonUpdates } from "@/features/matches/model/use-season-updates";
import {
  fetchPlayerRanking,
  type PlayerRanking,
  type RankingScope,
  RankingSort,
} from "./api/player-ranking";
import { RankingScopeSelect } from "./components/RankingScopeSelect";
import { RankingScoringGuide } from "./components/RankingScoringGuide";
import { MyPlaces } from "./components/MyPlaces";
import { RankingTable } from "./components/RankingTable";
import { LiveRanking } from "./components/LiveRanking";
import { playerPlaces } from "./model/player-places";
import { rankingModes } from "./model/ranking-columns";
import "./ranking.css";

enum RankingLoadStatus {
  Loading = "loading",
  Error = "error",
  Missing = "missing",
  Ready = "ready",
}

const rankingSorts = Object.values(RankingSort);

type LoadState =
  | { status: RankingLoadStatus.Loading | RankingLoadStatus.Error; data?: PlayerRanking }
  | { status: RankingLoadStatus.Missing; data?: never }
  | { status: RankingLoadStatus.Ready; data: PlayerRanking };

type RankingPageProps = { seasonCode: string; navigation?: ReactNode };

export function RankingPage(props: RankingPageProps) {
  return <SeasonRanking key={props.seasonCode} {...props} />;
}

function SeasonRanking({ seasonCode, navigation }: RankingPageProps) {
  const hash = usePlayerHash();
  const rankingHash = PLAYER_PAGES[AppPage.Ranking].href;
  const roundId = readPlayerRouteId(hash, rankingHash, "round");
  const throughId = readPlayerRouteId(hash, rankingHash, "through");
  const invalidLink =
    roundId === null || throughId === null || (roundId !== undefined && throughId !== undefined);
  const scope = useMemo<RankingScope>(() => {
    if (invalidLink) return null;
    if (roundId) return { roundId };
    return throughId ? { throughRoundId: throughId } : null;
  }, [invalidLink, roundId, throughId]);
  const scopeId = useId();
  const searchId = useId();
  const filtersId = useId();
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const liveSection = useRef<HTMLElement>(null);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const playerRow = useRef<HTMLTableRowElement>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState(
    () => rankingSorts.find((option) => option === readRankingSort(hash)) ?? RankingSort.Points,
  );
  const [attempt, setAttempt] = useState(0);
  const scopeKey = `${scope?.roundId ?? ""}:${scope?.throughRoundId ?? ""}`;
  const requestKey = `${scopeKey}:${sort}`;
  const [snapshot, setSnapshot] = useState<{ key: string; state: LoadState }>();
  const state: LoadState =
    snapshot?.key === requestKey ? snapshot.state : { status: RankingLoadStatus.Loading };
  // The heading and the player's places do not depend on the sort, so they stay while it changes.
  const [latest, setLatest] = useState<{ scopeKey: string; data: PlayerRanking }>();
  const shown = state.data ?? (latest?.scopeKey === scopeKey ? latest.data : undefined);
  const [metadata, setMetadata] = useState<
    Pick<PlayerRanking, "seasonName" | "rounds" | "fixturesCapturedAt" | "fixturesRevision"> & {
      hasPlaces: boolean;
    }
  >();

  useEffect(() => {
    const controller = new AbortController();
    fetchPlayerRanking(seasonCode, scope, sort, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setMetadata({
          seasonName: data.seasonName,
          rounds: data.rounds,
          fixturesCapturedAt: data.fixturesCapturedAt,
          fixturesRevision: data.fixturesRevision,
          hasPlaces: playerPlaces(data.entries).length > 0,
        });
        setLatest({ scopeKey, data });
        setSnapshot({ key: requestKey, state: { status: RankingLoadStatus.Ready, data } });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const status = error instanceof PlayerAccountError ? error.status : undefined;
        if (isAccessDeniedStatus(status)) {
          setMetadata(undefined);
          setLatest(undefined);
          setSnapshot({ key: requestKey, state: { status: RankingLoadStatus.Error } });
        } else if (status === HttpStatus.NotFound) {
          setSnapshot({ key: requestKey, state: { status: RankingLoadStatus.Missing } });
        } else {
          setSnapshot((previous) => ({
            key: requestKey,
            state: {
              status: RankingLoadStatus.Error,
              data: previous?.key === requestKey ? previous.state.data : undefined,
            },
          }));
        }
      },
    );
    return () => controller.abort();
  }, [seasonCode, scope, scopeKey, sort, requestKey, attempt]);

  function reload() {
    setSnapshot({
      key: requestKey,
      state: { status: RankingLoadStatus.Loading, data: state.data },
    });
    setAttempt((previous) => previous + 1);
  }

  function refresh() {
    if (state.status !== RankingLoadStatus.Loading) reload();
  }

  const streaming = useSeasonUpdates(seasonCode, reload, {
    enabled: Boolean(metadata) && state.status !== RankingLoadStatus.Missing,
    fixturesCapturedAt: metadata?.fixturesCapturedAt,
    fixturesRevision: metadata?.fixturesRevision,
  });
  useMatchdayRefresh(state.data?.refreshKickoffs, refresh, {
    enabled: state.status !== RankingLoadStatus.Loading,
    active: !streaming || state.status === RankingLoadStatus.Error,
  });

  const selectedRoundId = scope?.roundId ?? scope?.throughRoundId;
  const selectedRound = metadata?.rounds.find((round) => round.id === selectedRoundId);
  const cumulative = scope?.throughRoundId !== undefined;
  const scopeTitle = selectedRound
    ? cumulative
      ? "Klasyfikacja do rundy " + selectedRound.number
      : selectedRound.name
    : "Klasyfikacja sezonu";
  const latestRound = shown?.roundId === null ? (shown.latestScoredRound ?? undefined) : undefined;
  const searchTerm = normalizedSearch(search.trim());
  const matchesSearch = ({ displayName }: { displayName: string }) =>
    normalizedSearch(displayName).includes(searchTerm);
  const entries = shown?.entries.filter(matchesSearch) ?? [];
  const liveEntries = shown?.liveEntries ?? [];
  const projectedEntries = shown?.projectedEntries;
  const showProjection = Boolean(projectedEntries?.length);
  const hasLive = showProjection || liveEntries.length > 0;
  // A player with settled picks sorts the table with the "Twoje miejsca" tiles.
  const sortsWithPlaces = shown
    ? playerPlaces(shown.entries).length > 0
    : metadata?.hasPlaces && state.status === RankingLoadStatus.Loading;

  return (
    <main tabIndex={-1} className="ranking-page page-container" aria-labelledby="ranking-title">
      <header className="page-heading">
        <h1 id="ranking-title">{PLAYER_PAGES[AppPage.Ranking].label}</h1>
        {metadata && <p>{metadata.seasonName}</p>}
      </header>
      {navigation}
      <section className="ranking-panel" aria-label="Klasyfikacja graczy">
        <div className="ranking-quick-controls">
          {metadata && (
            <Button
              type="button"
              variant="outline"
              className="ranking-filter-toggle"
              aria-controls={filtersId}
              aria-expanded={filtersExpanded}
              onClick={() => setFiltersExpanded((previous) => !previous)}
            >
              <ListFilter aria-hidden="true" />
              {searchTerm ? "Filtry · wyszukiwanie" : "Filtry rankingu"}
            </Button>
          )}
          <RankingScoringGuide />
        </div>
        {metadata && (
          <div className="ranking-filter-body" id={filtersId} data-expanded={filtersExpanded}>
            {!sortsWithPlaces && (
              <div className="ranking-modes" role="group" aria-label="Klasyfikacja rankingu">
                {rankingSorts.map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    variant={mode === sort ? "default" : "outline"}
                    aria-pressed={mode === sort}
                    onClick={() => setSort(mode)}
                  >
                    {rankingModes[mode].label}
                  </Button>
                ))}
              </div>
            )}
            <div className="ranking-controls">
              <div>
                <label htmlFor={scopeId}>Zakres rankingu</label>
                <RankingScopeSelect
                  id={scopeId}
                  scope={scope}
                  rounds={metadata.rounds}
                  onChange={(nextScope) =>
                    writePlayerHash(
                      roundHash(
                        AppPage.Ranking,
                        nextScope?.roundId ?? nextScope?.throughRoundId,
                        Boolean(nextScope?.throughRoundId),
                      ),
                    )
                  }
                />
              </div>
              <div>
                <div className="flex flex-wrap justify-between gap-1">
                  <label htmlFor={searchId}>{commonCopy.playerSearchLabel}</label>
                  <span className="text-sm text-muted-foreground" aria-live="polite">
                    {state.data &&
                      searchTerm &&
                      `Znaleziono: ${entries.length} z ${state.data.entries.length}`}
                  </span>
                </div>
                <Input
                  id={searchId}
                  type="search"
                  placeholder={commonCopy.playerSearchPlaceholder}
                  value={search}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                    resultsHeading.current?.focus({ preventScroll: true });
                    resultsHeading.current?.scrollIntoView?.({ block: "start" });
                  }}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={refresh}
                aria-disabled={state.status === RankingLoadStatus.Loading}
              >
                <RefreshCw aria-hidden="true" /> {commonCopy.refresh}
              </Button>
            </div>
          </div>
        )}
        {invalidLink && (
          <p className="ranking-status" role="status">
            Link do rundy jest nieprawidłowy. Pokazujemy klasyfikację sezonu.
          </p>
        )}
        {shown && (
          <>
            <div className="ranking-scope">
              <div className="ranking-scope-title">
                <h2 ref={resultsHeading} tabIndex={-1} id="ranking-scope-heading">
                  {scopeTitle}
                </h2>
                {hasLive && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      liveSection.current?.focus({ preventScroll: true });
                      liveSection.current?.scrollIntoView?.({
                        block: "start",
                        behavior: "instant",
                      });
                    }}
                  >
                    <Activity aria-hidden="true" /> Na żywo
                  </Button>
                )}
              </div>
              {latestRound && <p>W nawiasie punkty z rundy {latestRound.number}.</p>}
              {cumulative && (
                <p>
                  Suma punktów od początku sezonu do tej rundy, według aktualnych wyników meczów.
                </p>
              )}
              {selectedRound && (
                <CopyLinkButton
                  href={roundHref(AppPage.Ranking, seasonCode, selectedRound.id, cumulative)}
                  label="Kopiuj link do rankingu"
                />
              )}
            </div>
            {state.status === RankingLoadStatus.Error && state.data && (
              <p className="ranking-status" role="status">
                Nie udało się odświeżyć rankingu. Pokazujemy poprzednie wyniki.
              </p>
            )}
            <MyPlaces
              ranking={state.data ?? { ...shown, projectedEntries: undefined }}
              sort={sort}
              onSort={setSort}
              filtered={Boolean(searchTerm)}
              tableReady={Boolean(state.data)}
              onShowPlayer={() => {
                setSearch("");
                requestAnimationFrame(() => {
                  playerRow.current?.focus({ preventScroll: true });
                  playerRow.current?.scrollIntoView?.({ block: "center" });
                });
              }}
            />
          </>
        )}
        {state.status === RankingLoadStatus.Loading && !state.data && (
          <p className="ranking-status" role="status">
            Wczytuję ranking…
          </p>
        )}
        {((state.status === RankingLoadStatus.Error && !state.data) ||
          state.status === RankingLoadStatus.Missing) && (
          <div className="ranking-status">
            <p role="alert">
              {state.status === RankingLoadStatus.Missing
                ? scope
                  ? "Ta runda jest niedostępna."
                  : "Ranking tego sezonu jest niedostępny."
                : "Nie udało się wczytać rankingu."}
            </p>
            {state.status === RankingLoadStatus.Missing && scope ? (
              <Button asChild variant="outline">
                <a href={rankingHash}>Pokaż cały sezon</a>
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={refresh}>
                {commonCopy.retry}
              </Button>
            )}
          </div>
        )}
        {state.data && (
          <>
            {entries.length > 0 ? (
              <>
                <RankingTable
                  playerRow={playerRow}
                  entries={entries}
                  sort={sort}
                  latestRound={latestRound}
                />
                <p className="ranking-order" id="ranking-order">
                  {rankingModes[sort].order} Pełny remis oznacza wspólne miejsce.
                  {sort === RankingSort.Outcomes &&
                    " 1 to wygrana gospodarzy, X to remis, 2 to wygrana gości."}
                </p>
              </>
            ) : (
              <p className="ranking-status">
                {state.data.entries.length > 0
                  ? "Brak rozliczonych wyników dla tej nazwy."
                  : "Ranking pojawi się po rozliczeniu pierwszych typów."}
              </p>
            )}
            {hasLive && (
              <LiveRanking
                entries={liveEntries.filter(matchesSearch)}
                projected={showProjection ? projectedEntries?.filter(matchesSearch) : undefined}
                sort={sort}
                sectionRef={liveSection}
              />
            )}
          </>
        )}
      </section>
    </main>
  );
}
