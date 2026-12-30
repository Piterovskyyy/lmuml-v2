import { useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownUp,
  Check,
  Clock3,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { commonCopy } from "@/lib/common-copy";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import {
  COMPETITION_HREFS,
  CompetitionView,
  readCompetitionView,
  readPlayerRouteId,
} from "@/lib/player-routes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiError, type FootballMatch, type SeasonMatchesResponse } from "../api/season-matches";
import { SeasonMatchesStatus, useSeasonMatches } from "../api/use-season-matches";
import { competitionPhase, CompetitionPhase } from "../model/competition-stage";
import { buildKnockoutBracket } from "../model/knockout-bracket";
import { buildLeagueTable } from "../model/league-table";
import {
  DISPLAY_TIME_ZONE,
  filterMatches,
  formatMatchCount,
  groupMatchesByDate,
  MatchFilter,
  MatchOrder,
  orderMatchDays,
} from "../model/match-presentation";
import { roundLabel } from "../model/round-label";
import { nextMatchesLabel, seasonOver, stageBreak } from "../model/season-moment";
import { readSeasonCode } from "../model/season-selection";
import { ALL_MATCH_DAYS, useMatchDayFilter } from "../model/use-match-day-filter";
import { MatchDaySelect } from "./MatchDaySelect";
import { MatchDetailsDialog } from "./MatchDetailsDialog";
import { MatchRow } from "./MatchRow";
import { KnockoutBracket } from "./KnockoutBracket";
import { LeagueTable } from "./LeagueTable";
import { SeasonOverview } from "./SeasonOverview";
import "../competition.css";

const PAGE_SIZE = 24;
const captureDateTime = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

const competitionViews = [
  { view: CompetitionView.Fixtures, label: "Mecze i wyniki" },
  { view: CompetitionView.Bracket, label: "Drabinka" },
  { view: CompetitionView.Standings, label: "Tabela" },
];
const statusOptions = [
  { value: MatchFilter.All, label: "Wszystkie" },
  { value: MatchFilter.Finished, label: "Zakończone" },
  { value: MatchFilter.Upcoming, label: "Nadchodzące" },
  { value: MatchFilter.Live, label: "Na żywo" },
];

const orderOptions = [
  { value: MatchOrder.Nearest, label: "Najbliżej dziś" },
  { value: MatchOrder.Descending, label: "Od najnowszych" },
  { value: MatchOrder.Ascending, label: "Od najstarszych" },
];
const ALL_TOURNAMENT_ROUNDS = "all";
const allTournamentRoundsLabel = "Wszystkie rundy";

export function MatchesPage({
  active = true,
  seasonCode = readSeasonCode(),
}: {
  active?: boolean;
  seasonCode?: string;
}) {
  const { state, reload } = useSeasonMatches(seasonCode, active, { streamUpdates: true });
  const data = state.data;
  const fixturesCapturedAt = data?.fixturesCapturedAt;
  const hash = usePlayerHash();
  const requestedView = readCompetitionView(hash) ?? CompetitionView.Overview;
  const fixturesHash = COMPETITION_HREFS[CompetitionView.Fixtures];
  const requestedMatchId = readPlayerRouteId(hash, fixturesHash, "match");
  const linkedMatch = active && data?.matches.find(({ id }) => id === requestedMatchId);
  const matchesHeading = useRef<HTMLHeadingElement>(null);
  const competition = useMemo(() => {
    const matches = data?.matches ?? [];
    const phase = competitionPhase(matches);
    return {
      table: buildLeagueTable(matches, data?.standings),
      bracket: phase === CompetitionPhase.Knockout ? buildKnockoutBracket(matches) : [],
    };
  }, [data]);
  const availableViews = competitionViews.filter(({ view }) => {
    if (view === CompetitionView.Standings) return competition.table.rows.length > 0;
    if (view === CompetitionView.Bracket) return competition.bracket.length > 0;
    return true;
  });
  const view = availableViews.some((item) => item.view === requestedView)
    ? requestedView
    : competition.bracket.length > 0
      ? CompetitionView.Bracket
      : competition.table.rows.length > 0
        ? CompetitionView.Standings
        : CompetitionView.Fixtures;
  const seasonLabel = data
    ? `${data.season.startYear}/${String(data.season.startYear + 1).slice(-2)}`
    : "Sezon";
  const ended = data !== undefined && seasonOver(data.matches, Date.now());
  const pause = data && stageBreak(data.matches, Date.now());
  const refreshButton = (
    <Button
      variant="ghost"
      className="refresh-button"
      onClick={() => {
        if (state.status !== SeasonMatchesStatus.Loading) reload();
      }}
      aria-disabled={state.status === SeasonMatchesStatus.Loading}
      aria-label="Odśwież mecze"
    >
      <RefreshCw aria-hidden="true" size={17} />
      <span>{commonCopy.refresh}</span>
    </Button>
  );

  return (
    <main tabIndex={-1}>
      <header className="page-heading page-container">
        <h1 id="page-heading">Rozgrywki</h1>
        <p>{data ? `${data.competition.name} · sezon ${seasonLabel}` : "Terminarz i wyniki"}</p>
        {fixturesCapturedAt && (
          <p>
            Dane meczów pobrano{" "}
            <time dateTime={fixturesCapturedAt}>
              {captureDateTime.format(new Date(fixturesCapturedAt))}
            </time>
          </p>
        )}
      </header>

      <div className="page-container">
        {(ended || pause) && (
          <div className="archive-notice">
            <span className="archive-icon">
              <Clock3 aria-hidden="true" size={17} />
            </span>
            {pause ? (
              <p>
                <strong>Sezon {seasonLabel} trwa.</strong> {nextMatchesLabel(pause.nextMatch)}
              </p>
            ) : (
              <>
                <p>
                  <strong>Sezon {seasonLabel} — archiwum.</strong> Przeglądasz historyczne mecze i
                  wyniki.
                </p>
                <Badge variant="outline">
                  <Check aria-hidden="true" size={12} /> Zakończony sezon
                </Badge>
              </>
            )}
          </div>
        )}
        {availableViews.length > 1 && (
          <div className="competition-views">
            <nav aria-label="Widoki rozgrywek">
              {availableViews.map((item) => (
                <a
                  key={item.view}
                  href={COMPETITION_HREFS[item.view]}
                  aria-current={view === item.view ? "page" : undefined}
                >
                  {item.label}
                </a>
              ))}
            </nav>
            {view !== CompetitionView.Fixtures && refreshButton}
          </div>
        )}
        {state.status === SeasonMatchesStatus.Error && data && (
          <div className="refresh-notice" role="alert">
            <p>Nie udało się odświeżyć meczów. Pokazujemy poprzednio wczytane dane.</p>
            <Button variant="outline" onClick={reload}>
              {commonCopy.retry}
            </Button>
          </div>
        )}
        {view === CompetitionView.Standings && data && (
          <LeagueTable
            table={competition.table}
            seasonCode={data.season.code}
            competitionLabel={`${data.competition.name} · ${seasonLabel}`}
          />
        )}
        {view === CompetitionView.Bracket && (
          <KnockoutBracket rounds={competition.bracket} seasonCode={seasonCode} />
        )}
        <div hidden={view !== CompetitionView.Fixtures}>
          <div className="content-layout">
            <section
              className="matches-section"
              id="mecze"
              aria-labelledby="matches-heading"
              aria-busy={state.status === SeasonMatchesStatus.Loading}
            >
              <div className="matches-heading-row">
                <h2 id="matches-heading" ref={matchesHeading} tabIndex={-1}>
                  Mecze sezonu
                </h2>
                {view === CompetitionView.Fixtures && refreshButton}
              </div>
              {state.status === SeasonMatchesStatus.Loading && !data && <LoadingMatches />}
              {state.status === SeasonMatchesStatus.Error && !data && (
                <LoadError error={state.error} retry={reload} />
              )}
              {active && data && requestedMatchId !== undefined && !linkedMatch && (
                <p className="refresh-notice" role="status">
                  Mecz z linku jest niedostępny w tym sezonie. Poniżej znajdziesz terminarz.
                </p>
              )}
              {data && <MatchBrowser data={data} />}
            </section>
            {data && (
              <aside className="season-sidebar" aria-label="Informacje o sezonie">
                <SeasonOverview data={data} />
              </aside>
            )}
          </div>
        </div>
      </div>
      {linkedMatch && (
        <MatchDetailsDialog
          key={linkedMatch.id}
          match={linkedMatch}
          seasonCode={seasonCode}
          onClose={() => writePlayerHash(fixturesHash, true)}
          restoreFocus={() => {
            if (window.location.hash === fixturesHash) {
              matchesHeading.current?.focus();
            }
          }}
        />
      )}
    </main>
  );
}

export function MatchBrowser({ data }: { data: SeasonMatchesResponse }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(MatchFilter.All);
  const [round, setRound] = useState(ALL_TOURNAMENT_ROUNDS);
  const [order, setOrder] = useState(MatchOrder.Nearest);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [openedMatch, setOpenedMatch] = useState<FootballMatch | null>(null);
  const rounds = [
    ...new Set(
      data.matches
        .map((match) => match.tournamentRound)
        .filter((value): value is string => value !== null),
    ),
  ];
  const filtered = useMemo(() => {
    const result = filterMatches(data.matches, query, status).filter(
      (match) => round === ALL_TOURNAMENT_ROUNDS || match.tournamentRound === round,
    );
    const opened = data.matches.find(({ id }) => id === openedMatch?.id);
    if (opened && !result.includes(opened)) result.push(opened);
    return result.sort((a, b) => {
      if (a.kickoffAt === null) return b.kickoffAt === null ? a.id.localeCompare(b.id) : 1;
      if (b.kickoffAt === null) return -1;
      return (
        (order === MatchOrder.Ascending ? 1 : -1) *
          (Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt)) || a.id.localeCompare(b.id)
      );
    });
  }, [data.matches, query, status, round, order, openedMatch]);
  const allDays = useMemo(() => groupMatchesByDate(filtered, openedMatch), [filtered, openedMatch]);
  const { day, selectDay, visibleDays } = useMatchDayFilter(allDays);
  const matchCount = visibleDays.reduce((count, group) => count + group.matches.length, 0);
  const orderedDays = orderMatchDays(visibleDays, order, new Date());
  const openIndex = orderedDays
    .flatMap((group) => group.matches)
    .findIndex((match) => match.id === openedMatch?.id);
  // Newly finished matches must not push the open one off the visible page.
  const shownCount = Math.max(visibleCount, openIndex + 1);
  const groups = [];
  let remaining = shownCount;
  for (const group of orderedDays) {
    if (remaining <= 0) break;
    groups.push({ ...group, matches: group.matches.slice(0, remaining) });
    remaining -= group.matches.length;
  }
  const activeFilters =
    query !== "" ||
    status !== MatchFilter.All ||
    round !== ALL_TOURNAMENT_ROUNDS ||
    day !== ALL_MATCH_DAYS;
  const hasLive = filterMatches(data.matches, "", MatchFilter.Live).length > 0;
  const onlyLiveFilter =
    status === MatchFilter.Live &&
    query === "" &&
    round === ALL_TOURNAMENT_ROUNDS &&
    day === ALL_MATCH_DAYS;
  const reset = () => {
    setQuery("");
    setStatus(MatchFilter.All);
    setRound(ALL_TOURNAMENT_ROUNDS);
    setOrder(MatchOrder.Nearest);
    selectDay(ALL_MATCH_DAYS);
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <>
      <div className="match-toolbar">
        <div className="search-field">
          <Search aria-hidden="true" size={18} />
          <label htmlFor="team-search" className="sr-only">
            Szukaj drużyny lub rundy
          </label>
          <Input
            id="team-search"
            type="search"
            placeholder="Szukaj drużyny…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            autoComplete="off"
          />
          {query && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setQuery("");
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Wyczyść wyszukiwanie"
            >
              <X aria-hidden="true" size={16} />
            </Button>
          )}
        </div>
        <Select
          value={round}
          onValueChange={(value) => {
            setRound(value);
            setVisibleCount(PAGE_SIZE);
          }}
        >
          <SelectTrigger className="round-select" aria-label="Runda turnieju">
            <SlidersHorizontal aria-hidden="true" size={15} />
            <SelectValue placeholder={allTournamentRoundsLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TOURNAMENT_ROUNDS}>{allTournamentRoundsLabel}</SelectItem>
            {rounds.map((value) => (
              <SelectItem key={value} value={value}>
                {roundLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <MatchDaySelect
          groups={allDays}
          value={day}
          onChange={(value) => {
            selectDay(value);
            setVisibleCount(PAGE_SIZE);
          }}
        />
      </div>
      <div className="filter-and-sort">
        <div className="status-filters" role="group" aria-label="Status meczów">
          {statusOptions.map((filter) => (
            <Button
              key={filter.value}
              variant="ghost"
              className={status === filter.value ? "filter-active" : ""}
              aria-pressed={status === filter.value}
              onClick={() => {
                setStatus(filter.value);
                setOrder(
                  filter.value === MatchFilter.All
                    ? MatchOrder.Nearest
                    : filter.value === MatchFilter.Upcoming
                      ? MatchOrder.Ascending
                      : MatchOrder.Descending,
                );
                setVisibleCount(PAGE_SIZE);
              }}
            >
              {filter.value === MatchFilter.Live && hasLive && (
                <span className="live-dot" aria-hidden="true" />
              )}
              {filter.label}
            </Button>
          ))}
        </div>
        <Select
          value={order}
          onValueChange={(value) => {
            const order = orderOptions.find((option) => option.value === value);
            if (!order) return;
            setOrder(order.value);
            setVisibleCount(PAGE_SIZE);
          }}
        >
          <SelectTrigger className="order-select" aria-label="Kolejność meczów">
            <ArrowDownUp aria-hidden="true" size={14} />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {orderOptions.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="filter-summary" aria-live="polite" aria-atomic="true">
        <span>
          {formatMatchCount(matchCount)}
          {activeFilters ? " po filtrowaniu" : " w tym sezonie"}
        </span>
        {activeFilters && matchCount > 0 && (
          <button type="button" onClick={reset}>
            Wyczyść filtry <X aria-hidden="true" size={13} />
          </button>
        )}
      </div>

      {matchCount === 0 ? (
        <div className="empty-state">
          <h3>
            {data.matches.length === 0
              ? "Ten sezon jeszcze czeka na mecze"
              : onlyLiveFilter
                ? "Teraz nie trwa żaden mecz"
                : "Nie znaleźliśmy takich meczów"}
          </h3>
          {!(onlyLiveFilter && data.matches.length > 0) && (
            <p>
              {data.matches.length === 0
                ? "Wróć tutaj po uzupełnieniu terminarza."
                : "Spróbuj innej nazwy drużyny lub zmień wybrane filtry."}
            </p>
          )}
          {activeFilters && (
            <Button variant="outline" onClick={reset}>
              Pokaż wszystkie mecze
            </Button>
          )}
        </div>
      ) : (
        <div className="match-groups">
          {groups.map((group) => (
            <section className="match-group" key={group.key} aria-labelledby={`date-${group.key}`}>
              <div className="date-heading">
                <h3 id={`date-${group.key}`}>{group.label}</h3>
              </div>
              <div className="match-day-list">
                {group.matches.map((match) => (
                  <MatchRow
                    key={match.id}
                    match={match}
                    seasonCode={data.season.code}
                    onOpenMatchChange={setOpenedMatch}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {matchCount > 0 && (
        <div className="load-more">
          <p>
            Wyświetlono {Math.min(shownCount, matchCount)} z {matchCount}{" "}
            {matchCount === 1 ? "meczu" : "meczów"}
          </p>
          {shownCount < matchCount && (
            <Button variant="outline" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
              Pokaż kolejne mecze <ArrowDown aria-hidden="true" size={16} />
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function LoadingMatches() {
  return (
    <div className="loading-state" role="status" aria-label="Wczytywanie meczów">
      <p>Wczytujemy mecze sezonu…</p>
      {[1, 2, 3, 4].map((item) => (
        <div key={item} className="skeleton-row">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

function LoadError({ error, retry }: { error: ApiError; retry: () => void }) {
  const missing = error.status === 404;
  return (
    <div className="error-state" role="alert">
      <h3>{missing ? "Nie znaleźliśmy tego sezonu" : "Nie udało się wczytać meczów"}</h3>
      <p>
        {missing
          ? "Sprawdź adres sezonu i spróbuj ponownie."
          : "Dane są chwilowo niedostępne. Możesz spróbować ponownie za moment."}
      </p>
      <Button onClick={retry}>
        <RefreshCw aria-hidden="true" /> {commonCopy.retry}
      </Button>
    </div>
  );
}
