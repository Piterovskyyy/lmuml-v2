import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Chart } from "chart.js";
import { ArrowRight, ChartNoAxesColumnIncreasing, RefreshCw } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { commonCopy } from "@/lib/common-copy";
import { COMPETITION_HREFS, CompetitionView } from "@/lib/player-routes";
import { Button } from "@/components/ui/button";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { SeasonMatchesStatus, useSeasonMatches } from "@/features/matches/api/use-season-matches";
import { LEAGUE_TEAM_COUNT } from "@/features/matches/model/competition-stage";
import { buildLeaguePlacementHistory } from "../model/league-placement-history";
import {
  collectLeagueProgress,
  resultsByMatchday,
  type ClubProgress,
} from "../model/league-progress";
import { statisticsLabels } from "../model/statistics-labels";
import "./team-league-progress.css";

type PlacementPoint = { matchday: number; position: number; shared: boolean };

enum ChartMode {
  Points = "points",
  Goals = "goals",
  Placement = "placement",
}

const chartModes = [
  { id: ChartMode.Points, label: statisticsLabels.points },
  { id: ChartMode.Goals, label: statisticsLabels.goals },
  { id: ChartMode.Placement, label: statisticsLabels.placement },
] as const;

const noMatches: readonly FootballMatch[] = [];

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
              : mode === ChartMode.Placement
                ? [
                    {
                      ...lineStyle,
                      cubicInterpolationMode: "default" as const,
                      label: statisticsLabels.placement,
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
          const isPlacement = mode === ChartMode.Placement;

          chart = new Chart(element, {
            type: "line",
            data: {
              labels: (isPlacement ? placements : results).map(({ matchday }) => String(matchday)),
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
                    title: ([item]) => (item ? `Kolejka ${item.label}` : ""),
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
  }, [matchdays, mode, placements, reduceMotion, results]);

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
      {mode === ChartMode.Placement ? (
        <ol
          className="team-progress-values"
          data-mode={mode}
          aria-label="Miejsce z wyników po pełnych kolejkach"
        >
          {placements.map(({ matchday, position, shared }) => (
            <li key={matchday}>
              <span>Kolejka {matchday}</span>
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
              <span>Kolejka {matchday}</span>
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
  seasonCode,
  reduceMotion = false,
  onResultsRefresh,
}: {
  seasonCode: string;
  reduceMotion?: boolean;
  onResultsRefresh: () => void;
}) {
  const { state, reload } = useSeasonMatches(seasonCode, true, {
    streamUpdates: true,
    onResultsRefresh,
  });
  const data = state.data;
  const matches = data?.matches ?? noMatches;
  const { clubs, matchdays } = useMemo(() => collectLeagueProgress(matches), [matches]);
  const [selectedClubId, setSelectedClubId] = useState("");
  const [mode, setMode] = useState(ChartMode.Points);
  const placementHistory = useMemo(
    () => (mode === ChartMode.Placement ? buildLeaguePlacementHistory(matches) : []),
    [matches, mode],
  );
  const id = useId();
  const club =
    clubs.find(({ team }) => team.id === selectedClubId) ??
    clubs.find(({ results }) => results.size > 0) ??
    clubs[0];
  const placements = useMemo(() => {
    if (!club) return [];
    return placementHistory.flatMap(({ matchday, positions, sharedPositions }) => {
      const position = positions.get(club.team.id);
      if (position === undefined) return [];
      const shared =
        sharedPositions &&
        [...positions].some(([id, place]) => id !== club.team.id && place === position);
      return [{ matchday, position, shared }];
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
        {club && (
          <div className="team-progress-picker">
            <label htmlFor={`${id}-club`}>Wybierz drużynę</label>
            <select
              id={`${id}-club`}
              value={club.team.id}
              onChange={(event) => setSelectedClubId(event.target.value)}
            >
              {clubs.map(({ team }) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {state.status === SeasonMatchesStatus.Loading && !data && (
        <p className="statistics-message" role="status">
          Wczytuję mecze fazy ligowej…
        </p>
      )}
      {state.status === SeasonMatchesStatus.Error && (
        <div className="statistics-message statistics-message-action">
          <p role="alert">
            {data
              ? "Nie udało się odświeżyć meczów. Pokazuję wcześniej wczytane dane."
              : "Nie udało się wczytać meczów fazy ligowej."}
          </p>
          <Button type="button" variant="outline" onClick={reload}>
            <RefreshCw aria-hidden="true" /> {commonCopy.retry}
          </Button>
        </div>
      )}
      {data &&
        (!club ? (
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
            {mode === ChartMode.Placement && placements.length === 0 ? (
              <p className="statistics-message">Brakuje pełnych wyników od pierwszej kolejki.</p>
            ) : mode !== ChartMode.Placement && club.results.size === 0 ? (
              <p className="statistics-message">
                Ta drużyna nie ma jeszcze zakończonego meczu z pełnym wynikiem.
              </p>
            ) : (
              <ClubProgressChart
                club={club}
                matchdays={matchdays}
                placements={placements}
                mode={mode}
                reduceMotion={reduceMotion}
              />
            )}
            {mode === ChartMode.Placement ? (
              <p className="team-progress-note">
                Szacowane miejsca na podstawie wyników po pełnych kolejkach. Przy remisie, którego
                nie rozstrzygają dostępne dane, kluby dzielą miejsce.
              </p>
            ) : (
              <p className="team-progress-note">
                {mode === ChartMode.Points
                  ? "Punkty narastająco. Za wygraną 3 pkt, za remis 1 pkt."
                  : "Bramki zdobyte i stracone w każdej kolejce."}{" "}
                Dane po 90 minutach. Kreska oznacza brak pełnego wyniku w danej kolejce.
              </p>
            )}
            <a className="team-progress-link" href={COMPETITION_HREFS[CompetitionView.Standings]}>
              Tabela fazy ligowej <ArrowRight aria-hidden="true" size={16} />
            </a>
          </>
        ))}
    </section>
  );
}
