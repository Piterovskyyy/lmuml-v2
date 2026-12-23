import { LeagueForm } from "./LeagueForm";
import { LeagueRecords } from "./LeagueRecords";
import { raceSteps } from "../model/league-race";
import { LeagueRace } from "./LeagueRace";
import { teamSearchLabel } from "../model/team-statistics-copy";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Chart } from "chart.js";
import { ArrowRight, ChartNoAxesColumnIncreasing, RefreshCw } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { SearchSelect } from "@/components/ui/search-select";
import { commonCopy } from "@/lib/common-copy";
import { COMPETITION_HREFS, CompetitionView } from "@/lib/player-routes";
import { Button } from "@/components/ui/button";
import type { SeasonMatchesResponse } from "@/features/matches/api/season-matches";
import { LEAGUE_TEAM_COUNT } from "@/features/matches/model/competition-stage";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { useSeasonStandingsHistory } from "../api/use-season-standings-history";
import { buildLeaguePlacementHistory } from "../model/league-placement-history";
import {
  collectLeagueProgress,
  resultsByMatchday,
  type ClubProgress,
} from "../model/league-progress";
import { statisticsLabels } from "../model/statistics-labels";
import "./team-league-progress.css";

type PlacementPoint = { key: string; axisLabel: string; position: number; shared?: boolean };

enum ProgressView {
  Race = "race",
  Form = "form",
  Records = "records",
  Club = "club",
}
const views: Record<ProgressView, string> = {
  [ProgressView.Race]: "Wyścig drużyn",
  [ProgressView.Form]: "Forma",
  [ProgressView.Records]: "Rekordy",
  [ProgressView.Club]: "Jedna drużyna",
};

enum ChartMode {
  Points = "points",
  Goals = "goals",
  Placement = "placement",
  OfficialPlacement = "official-placement",
}

function isPlacementMode(mode: ChartMode): boolean {
  return mode === ChartMode.Placement || mode === ChartMode.OfficialPlacement;
}

const chartModes = [
  { id: ChartMode.Points, label: statisticsLabels.points },
  { id: ChartMode.Goals, label: statisticsLabels.goals },
  { id: ChartMode.Placement, label: statisticsLabels.placement },
  { id: ChartMode.OfficialPlacement, label: statisticsLabels.officialPlacement },
] as const;

const observationDay = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "short",
});
const observationTime = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function ClubProgressChart({
  club,
  matchdays,
  placements,
  mode,
  reduceMotion,
}: {
  club: ClubProgress;
  matchdays: number[];
  placements: readonly PlacementPoint[];
  mode: ChartMode;
  reduceMotion: boolean;
}) {
  const results = useMemo(() => resultsByMatchday(club, matchdays), [club, matchdays]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const isPlacement = isPlacementMode(mode);
  const official = mode === ChartMode.OfficialPlacement;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;

    let cancelled = false;
    let chart: Chart<"line", (number | null)[], string> | undefined;
    void import("chart.js")
      .then(
        ({
          Chart,
          CategoryScale,
          LinearScale,
          LineController,
          LineElement,
          PointElement,
          Tooltip,
          Filler,
        }) => {
          if (cancelled) return;

          Chart.register(
            CategoryScale,
            LinearScale,
            LineController,
            LineElement,
            PointElement,
            Tooltip,
            Filler,
          );
          const theme = getComputedStyle(element);
          const color = (token: string) => theme.getPropertyValue(token).trim();
          const primary = color("--primary");
          const warning = color("--warning");
          const muted = color("--muted-foreground");
          const grid = `color-mix(in srgb, ${muted} 18%, transparent)`;
          const lineStyle = {
            cubicInterpolationMode: "monotone" as const,
            borderWidth: 2,
            pointRadius: 3.5,
            pointHoverRadius: 5,
            pointBackgroundColor: color("--card"),
          };
          const series =
            mode === ChartMode.Points
              ? [
                  {
                    ...lineStyle,
                    label: statisticsLabels.points,
                    data: results.map(({ result }) => result?.points ?? null),
                    borderColor: primary,
                    backgroundColor: `color-mix(in srgb, ${primary} 13%, transparent)`,
                    fill: "origin",
                  },
                ]
              : isPlacement
                ? [
                    {
                      ...lineStyle,
                      cubicInterpolationMode: "default" as const,
                      label: official
                        ? statisticsLabels.officialPlacement
                        : statisticsLabels.placement,
                      data: placements.map(({ position }) => position),
                      borderColor: primary,
                    },
                  ]
                : [
                    {
                      ...lineStyle,
                      label: "Zdobyte",
                      data: results.map(({ result }) => result?.goalsFor ?? null),
                      borderColor: primary,
                    },
                    {
                      ...lineStyle,
                      label: "Stracone",
                      data: results.map(({ result }) => result?.goalsAgainst ?? null),
                      borderColor: warning,
                      borderDash: [6, 4],
                      pointStyle: "rectRot" as const,
                    },
                  ];
          chart = new Chart(element, {
            type: "line",
            data: {
              labels: isPlacement
                ? placements.map(({ axisLabel }) => axisLabel)
                : results.map(({ matchday }) => String(matchday)),
              datasets: series,
            },
            options: {
              animation: reduceMotion ? false : { duration: 360 },
              maintainAspectRatio: false,
              interaction: { mode: "index", intersect: false },
              scales: {
                x: { grid: { display: false }, ticks: { color: muted } },
                y: {
                  min: isPlacement ? 1 : 0,
                  max: isPlacement ? LEAGUE_TEAM_COUNT : undefined,
                  reverse: isPlacement,
                  suggestedMax:
                    mode === ChartMode.Points ? matchdays.length * 3 : isPlacement ? undefined : 3,
                  grid: { color: grid },
                  ticks: { color: muted, precision: 0, maxTicksLimit: 6 },
                },
              },
              plugins: {
                tooltip: {
                  displayColors: false,
                  callbacks: {
                    title: ([item]) => {
                      if (!item) return "";
                      return official
                        ? observationTime.format(new Date(placements[item.dataIndex].key))
                        : `Kolejka ${item.label}`;
                    },
                    label: ({ dataset, formattedValue }) =>
                      mode === ChartMode.Points
                        ? `${formattedValue} pkt`
                        : isPlacement
                          ? `${formattedValue}. miejsce`
                          : `${dataset.label}: ${formattedValue}`,
                  },
                },
              },
            },
          });
          setUnavailable(false);
        },
      )
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });

    return () => {
      cancelled = true;
      chart?.destroy();
    };
  }, [isPlacement, matchdays, mode, official, placements, reduceMotion, results]);

  return (
    <figure className="team-progress-figure">
      <figcaption className="team-progress-club">
        <TeamCrest name={club.team.name} logoUrl={club.team.logoUrl} />
        <strong>{club.team.name}</strong>
      </figcaption>
      {mode === ChartMode.Goals && (
        <ul className="team-progress-legend" aria-label="Legenda wykresu bramek">
          <li>Zdobyte</li>
          <li data-conceded>Stracone</li>
        </ul>
      )}
      <div className="team-progress-canvas" hidden={unavailable} aria-hidden="true">
        <canvas ref={canvas} />
      </div>
      {unavailable && (
        <p className="statistics-message" role="status">
          Nie udało się wyświetlić wykresu. Wyniki są poniżej.
        </p>
      )}
      {isPlacement ? (
        <ol
          className="team-progress-values"
          data-mode={mode}
          aria-label={
            official
              ? "Oficjalne miejsca według daty odczytu"
              : "Miejsce z wyników po pełnych kolejkach"
          }
        >
          {placements.map(({ key, axisLabel, position, shared }) => (
            <li key={key}>
              {official ? (
                <time dateTime={key}>{observationTime.format(new Date(key))}</time>
              ) : (
                <span>Kolejka {axisLabel}</span>
              )}
              <strong>{position}. miejsce</strong>
              {shared && <span>Dzielone</span>}
            </li>
          ))}
        </ol>
      ) : (
        <ol
          className="team-progress-values"
          data-mode={mode}
          aria-label={
            mode === ChartMode.Points
              ? "Punkty narastająco według kolejki"
              : "Bramki w każdej kolejce"
          }
        >
          {results.map(({ matchday, result }) => (
            <li key={matchday}>
              <span>
                Kolejka {matchday}
                {result?.awarded && " · walkower"}
              </span>
              {result === null ? (
                <strong data-missing="true">
                  <span className="sr-only">Brak wyniku</span>
                  <span aria-hidden="true">—</span>
                </strong>
              ) : mode === ChartMode.Points ? (
                <strong>{result.points} pkt</strong>
              ) : (
                <dl className="team-progress-goal-values">
                  <div>
                    <dt>Zdobyte</dt>
                    <dd>{result.goalsFor}</dd>
                  </div>
                  <div data-conceded>
                    <dt>Stracone</dt>
                    <dd>{result.goalsAgainst}</dd>
                  </div>
                </dl>
              )}
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}

export function TeamLeagueProgress({
  data,
  reduceMotion = false,
}: {
  data: SeasonMatchesResponse;
  reduceMotion?: boolean;
}) {
  const {
    matches,
    season: { code: seasonCode },
  } = data;
  const { clubs, matchdays } = useMemo(() => collectLeagueProgress(matches), [matches]);
  const [view, setView] = useState(ProgressView.Race);
  const [selectedClubId, setSelectedClubId] = useState("");
  const [mode, setMode] = useState(ChartMode.Points);
  const placementHistory = useMemo(() => buildLeaguePlacementHistory(matches), [matches]);
  const id = useId();
  const club =
    clubs.find(({ team }) => team.id === selectedClubId) ??
    clubs.find(({ results }) => results.size > 0) ??
    clubs[0];
  const steps = useMemo(() => raceSteps(placementHistory), [placementHistory]);
  const active = steps.length ? view : ProgressView.Club;
  const official = active === ProgressView.Club && mode === ChartMode.OfficialPlacement;
  const { history, reload: reloadHistory } = useSeasonStandingsHistory(
    seasonCode,
    club?.team.id,
    official,
    data.standings?.capturedAt,
  );
  const officialPlacements = useMemo(
    () =>
      history?.observations.map(({ capturedAt, position }) => ({
        key: capturedAt,
        axisLabel: observationDay.format(new Date(capturedAt)),
        position,
      })) ?? [],
    [history],
  );
  const placements = useMemo(() => {
    if (!club) return [];
    return placementHistory.flatMap(({ matchday, positions, sharedPositions }) => {
      const position = positions.get(club.team.id);
      if (position === undefined) return [];
      const shared =
        sharedPositions &&
        [...positions].some(([id, place]) => id !== club.team.id && place === position);
      return [{ key: String(matchday), axisLabel: String(matchday), position, shared }];
    });
  }, [club, placementHistory]);

  return (
    <section
      className="ranking-panel statistics-panel team-league-progress"
      aria-labelledby={`${id}-title`}
    >
      <div className="team-progress-header">
        <h2 id={`${id}-title`}>
          <ChartNoAxesColumnIncreasing aria-hidden="true" /> Przebieg fazy ligowej
        </h2>
        {placementHistory.length > 0 && (
          <div className="progress-view" role="group" aria-label="Widok kolejek">
            {Object.values(ProgressView).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={active === key}
                onClick={() => setView(key)}
              >
                {views[key]}
              </button>
            ))}
          </div>
        )}
      </div>
      {steps.length > 0 && (
        <LeagueRace
          active={active === ProgressView.Race}
          steps={steps}
          reduceMotion={reduceMotion}
          partial={matchdays.some((day) => day > placementHistory.length)}
        />
      )}
      {active === ProgressView.Form && <LeagueForm steps={steps} />}
      {active === ProgressView.Records && <LeagueRecords steps={steps} />}
      {active === ProgressView.Club && (
        <>
          {club && (
            <div className="team-progress-picker">
              <label htmlFor={`${id}-club`}>Wybierz drużynę</label>
              <SearchSelect
                id={`${id}-club`}
                value={club.team.id}
                onChange={setSelectedClubId}
                searchLabel={teamSearchLabel}
                options={clubs.map(({ team }) => ({ value: team.id, label: team.name }))}
              />
            </div>
          )}
          {!club ? (
            <p className="statistics-message">
              W tym sezonie nie ma meczów z numerem kolejki fazy ligowej.
            </p>
          ) : (
            <>
              <div className="team-progress-modes" role="group" aria-label="Dane na wykresie">
                {chartModes.map(({ id, label }) => (
                  <Button
                    key={id}
                    type="button"
                    variant={mode === id ? "default" : "outline"}
                    aria-pressed={mode === id}
                    onClick={() => setMode(id)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {official && history?.failed && (
                <div className="statistics-message statistics-message-action">
                  <p role="status">Nie udało się odświeżyć oficjalnej historii tabeli.</p>
                  <Button type="button" variant="outline" onClick={reloadHistory}>
                    <RefreshCw aria-hidden="true" /> {commonCopy.retry}
                  </Button>
                </div>
              )}
              {official && !history ? (
                <p className="statistics-message" role="status">
                  Wczytuję oficjalną historię tabeli…
                </p>
              ) : official && officialPlacements.length === 0 ? (
                !history?.failed && (
                  <p className="statistics-message">
                    Brakuje zapisanej historii tej drużyny. Szacunek znajdziesz w widoku „Miejsce z
                    wyników”.
                  </p>
                )
              ) : mode === ChartMode.Placement && placements.length === 0 ? (
                <p className="statistics-message">Brakuje pełnych wyników od pierwszej kolejki.</p>
              ) : !isPlacementMode(mode) && club.results.size === 0 ? (
                <p className="statistics-message">
                  Ta drużyna nie ma jeszcze zakończonego meczu z pełnym wynikiem.
                </p>
              ) : (
                <ClubProgressChart
                  club={club}
                  matchdays={matchdays}
                  placements={official ? officialPlacements : placements}
                  mode={mode}
                  reduceMotion={reduceMotion}
                />
              )}
              {official ? (
                <p className="team-progress-note">
                  Każdy punkt to pozycja w oficjalnej tabeli w chwili pobrania. Daty w czasie
                  polskim.
                </p>
              ) : mode === ChartMode.Placement ? (
                <p className="team-progress-note">
                  Szacowane miejsca na podstawie wyników po pełnych kolejkach. Przy remisie, którego
                  nie rozstrzygają dostępne dane, kluby dzielą miejsce.
                </p>
              ) : (
                <p className="team-progress-note">
                  {mode === ChartMode.Points
                    ? "Punkty narastająco. Za wygraną 3 pkt, za remis 1 pkt."
                    : "Bramki zdobyte i stracone w każdej kolejce."}{" "}
                  Wyniki po 90 minutach lub przyznane walkowerem. Kreska oznacza brak pełnego wyniku
                  w danej kolejce.
                </p>
              )}
              <a className="team-progress-link" href={COMPETITION_HREFS[CompetitionView.Standings]}>
                Tabela fazy ligowej <ArrowRight aria-hidden="true" size={16} />
              </a>
            </>
          )}
        </>
      )}
    </section>
  );
}
