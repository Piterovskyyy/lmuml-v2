import type { MatchStatistics } from "@/features/matches/api/match-statistics";
import { PerformanceLeaders } from "./PerformanceLeaders";
import { TeamMetricsTable, useWideRanking } from "./TeamMetricsTable";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeftRight, ChevronRight, Search } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { FieldSelect } from "@/components/ui/field-select";
import { Input } from "@/components/ui/input";
import type { SeasonMatchesResponse } from "@/features/matches/api/season-matches";
import { normalizedSearch } from "@/lib/normalize-search";
import {
  atVenue,
  gameResult,
  rankTeams,
  StageFilter,
  TeamMetric,
  teamRecords,
  Venue,
} from "../model/team-statistics";
import {
  displayMeasure,
  metrics,
  sampleLabel,
  scopeLabel,
  stages,
  teamSearchLabel,
  venues,
} from "../model/team-statistics-copy";
import { FixtureSummary } from "./FixtureSummary";
import { TeamComparison } from "./TeamComparison";
import "./team-rankings.css";

const previewCount = 8;
const metricOptions = Object.values(TeamMetric).map((value) => ({ value, label: metrics[value] }));

export function TeamRankings({
  data,
  matchStats,
  matchStatsError,
}: {
  data: SeasonMatchesResponse;
  matchStats?: ReadonlyMap<string, MatchStatistics>;
  matchStatsError?: ReactNode;
}) {
  const wide = useWideRanking();
  const [ascending, setAscending] = useState(false);
  const [chosen, setChosen] = useState<StageFilter>();
  const [venue, setVenue] = useState(Venue.All);
  const [metric, setMetric] = useState(TeamMetric.Attack);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const samples = useMemo(
    () =>
      Object.values(StageFilter)
        .map((value) => ({ value, label: stages[value], ...teamRecords(data.matches, value) }))
        .filter((item) => item.fixtures.length),
    [data.matches],
  );
  const stage = samples.find((item) => item.value === chosen) ?? samples[0];
  if (!stage)
    return (
      <div className="ranking-panel statistics-panel">
        Rankingi pojawią się po pierwszym meczu z wynikiem po 90 minutach.
      </div>
    );
  const clubs = atVenue(stage.teams, venue);
  const sortBy = (next: TeamMetric) => {
    setAscending(next === metric ? !ascending : next === TeamMetric.Defence);
    setMetric(next);
  };
  const ranking = rankTeams(clubs, metric, ascending).filter(
    (item) => wide || item.average !== null,
  );
  const term = normalizedSearch(query.trim());
  const filtered = term
    ? ranking.filter(({ team }) => normalizedSearch(team.name).includes(term))
    : ranking;
  const rows = expanded || term ? filtered : filtered.slice(0, previewCount);
  const max = Math.max(...ranking.map((item) => item.average ?? 0), 1);
  const comparison = {
    seasonCode: data.season.code,
    teams: clubs,
    preferredOpponent: ranking[0]?.team.id,
    scope: scopeLabel(stage.label, venue),
  };
  return (
    <>
      <section
        className="ranking-panel statistics-panel team-overview"
        aria-label="Podsumowanie etapu"
      >
        <div className="club-heading">
          <h2>Rozgrywki w liczbach</h2>
          {samples.length > 1 ? (
            <FieldSelect
              label="Etap rozgrywek"
              value={stage.value}
              options={samples}
              onChange={setChosen}
            />
          ) : (
            <span>{stage.label}</span>
          )}
        </div>
        <FixtureSummary fixtures={stage.fixtures} />
      </section>
      <section
        className="ranking-panel statistics-panel team-ranking"
        aria-labelledby="team-ranking-title"
      >
        <div className="club-heading">
          <h2 id="team-ranking-title">Ranking drużyn</h2>
          {clubs.length > 1 && (
            <TeamComparison
              {...comparison}
              initial={ranking[0] ?? clubs[0]}
              preferredOpponent={ranking[1]?.team.id}
            >
              <Button variant="outline">
                <ArrowLeftRight aria-hidden="true" />
                Porównaj drużyny
              </Button>
            </TeamComparison>
          )}
        </div>
        <div className={wide ? "club-filters club-filters-wide" : "club-filters"}>
          {!wide && (
            <FieldSelect
              label="Statystyka drużyny"
              value={metric}
              options={metricOptions}
              onChange={sortBy}
            />
          )}
          <div role="group" aria-label="Miejsce meczu" className="venue-picker">
            {Object.values(Venue).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={venue === value}
                onClick={() => setVenue(value)}
              >
                {venues[value]}
              </button>
            ))}
          </div>
          <div className="club-search">
            <Search aria-hidden="true" size={18} />
            <Input
              aria-label={teamSearchLabel}
              type="search"
              placeholder={teamSearchLabel}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
        <p className="team-method">
          {stage.label}. Wyniki po 90 minutach z doliczonym czasem. Pomijamy walkowery.
          {wide
            ? " Wybierz nagłówek kolumny, żeby zmienić sortowanie."
            : " " + (ascending ? "Od najmniejszej wartości." : "Od największej wartości.")}
        </p>
        {rows.length ? (
          <>
            {wide ? (
              <TeamMetricsTable
                comparison={comparison}
                rows={rows}
                metric={metric}
                ascending={ascending}
                onSort={sortBy}
              />
            ) : (
              <>
                <div className="club-row club-head" aria-hidden="true">
                  <span>#</span>
                  <span>Drużyna</span>
                  <span className="club-form">Ostatnie mecze</span>
                  <span>
                    <span className="club-full-metric">{metrics[metric]}</span>
                    <span className="club-brief-metric">Wynik</span>
                  </span>
                  <span />
                </div>
                <ol>
                  {rows.map((item) => (
                    <li key={item.team.id}>
                      <TeamComparison {...comparison} initial={item}>
                        <button
                          type="button"
                          className="club-row"
                          aria-label={`${item.rank}. ${item.team.name}, ${metrics[metric]}: ${displayMeasure(metric, item)}, ${sampleLabel(metric, item)}. Zobacz statystyki`}
                        >
                          <span className="club-place">{item.rank}</span>
                          <span className="club-name">
                            <TeamCrest {...item.team} />
                            <span>{item.team.name}</span>
                          </span>
                          <span className="club-form">
                            {item.games.slice(-5).map((game) => (
                              <span
                                data-result={gameResult(game)}
                                key={game.match.id}
                                title={
                                  game.opponent.name + " · " + game.scored + " : " + game.conceded
                                }
                              >
                                {gameResult(game)}
                              </span>
                            ))}
                          </span>
                          <span className="club-value">
                            <strong>{displayMeasure(metric, item)}</strong>
                            <small>{sampleLabel(metric, item)}</small>
                            <span className="frequency-track">
                              <span style={{ width: (100 * (item.average ?? 0)) / max + "%" }} />
                            </span>
                          </span>
                          <ChevronRight size={17} aria-hidden="true" />
                        </button>
                      </TeamComparison>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {!term && ranking.length > previewCount && (
              <Button
                variant="outline"
                className="show-clubs"
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? "Pokaż mniej" : "Wszystkie drużyny (" + ranking.length + ")"}
              </Button>
            )}
          </>
        ) : (
          <p className="statistics-message" role="status">
            {ranking.length
              ? "Nie znaleziono drużyny. Spróbuj innej nazwy."
              : "Brakuje wyników dla tej statystyki."}
          </p>
        )}
      </section>
      {matchStatsError && <div className="ranking-panel statistics-panel">{matchStatsError}</div>}
      <PerformanceLeaders
        clubs={clubs}
        stage={stage.label}
        venue={venue}
        snapshots={matchStats}
        games={stage.fixtures.length}
      />
    </>
  );
}
