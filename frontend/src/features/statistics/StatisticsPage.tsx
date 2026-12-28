import { fetchSeasonMatchStatistics } from "@/features/matches/api/match-statistics";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import { useSeasonMatches, SeasonMatchesStatus } from "@/features/matches/api/use-season-matches";
import { TeamRankings } from "./components/TeamRankings";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Shield, Users, ChartSpline, ClipboardPenLine, LogIn, RefreshCw } from "lucide-react";
import { commonCopy } from "@/lib/common-copy";
import { isAccessDeniedStatus } from "@/lib/http-status";
import {
  AppPage,
  PLAYER_PAGES,
  statisticsHref,
  readStatisticsView,
  StatisticsView,
} from "@/lib/player-routes";
import { Button } from "@/components/ui/button";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { GameStatisticsDetail } from "./components/GameStatisticsDetail";
import { PersonalDashboard } from "./components/PersonalDashboard";
import { PersonalPredictionInsights } from "./components/PersonalPredictionInsights";
import {
  SeasonPlayerLeaderboards,
  seasonLeaderboardsCopy,
} from "./components/SeasonPlayerLeaderboards";
import { TeamLeagueProgress } from "./components/TeamLeagueProgress";
import { fetchPlayerLeaderboards } from "./api/player-leaderboards";
import {
  fetchGameStatistics,
  fetchPlayerStatistics,
  type PlayerStatistics,
} from "./api/prediction-statistics";
import "../ranking/ranking.css";
import { statisticsLabels } from "./model/statistics-labels";
import "./statistics.css";

type StatisticsResult<T> =
  { status: "ready"; data: T } | { status: "error"; error: unknown; data?: T };
type StatisticsLoader<T> = (seasonCode: string, signal: AbortSignal) => Promise<T>;

function isSessionExpired(error: unknown): boolean {
  return error instanceof PlayerAccountError && isAccessDeniedStatus(error.status);
}

function useStatistics<T>(
  seasonCode: string,
  load: StatisticsLoader<T>,
  scope: string | null,
  resultsRevision: number,
  paused = false,
) {
  const [snapshot, setSnapshot] = useState<{ key: string; result: StatisticsResult<T> }>();
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const key = JSON.stringify([seasonCode, scope]);

  useEffect(() => {
    if (scope === null || paused) return;
    const controller = new AbortController();
    load(seasonCode, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setRetrying(false);
        setSnapshot({ key, result: { status: "ready", data } });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setRetrying(false);
        setSnapshot((previous) => ({
          key,
          result: {
            status: "error",
            error,
            data:
              previous?.key === key && !isSessionExpired(error) ? previous.result.data : undefined,
          },
        }));
      },
    );
    return () => controller.abort();
  }, [key, load, scope, seasonCode, attempt, resultsRevision, paused]);

  return {
    result: scope !== null && snapshot?.key === key ? snapshot.result : undefined,
    retrying,
    retry: () => {
      setRetrying(true);
      setAttempt((value) => value + 1);
    },
  };
}

const numberFormat = new Intl.NumberFormat("pl-PL");
const percentFormat = new Intl.NumberFormat("pl-PL", {
  style: "percent",
  maximumFractionDigits: 1,
});

type Stat = { label: string; value: number; detail?: string };

function StatsGrid({ stats }: { stats: readonly Stat[] }) {
  return (
    <dl className="statistics-grid">
      {stats.map(({ label, value, detail }) => (
        <div className="statistics-metric" key={label}>
          <dt>{label}</dt>
          <dd>
            <strong>{numberFormat.format(value)}</strong>
            {detail && <span>{detail}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function accuracy(hits: number, settled: number) {
  return settled > 0 ? `${percentFormat.format(hits / settled)} skuteczności` : undefined;
}

function RoundPoints({ rounds }: { rounds: PlayerStatistics["rounds"] }) {
  const maxPoints = rounds.reduce((max, { points }) => Math.max(max, Math.abs(points)), 1);

  return (
    <div className="statistics-rounds">
      <h3>Punkty w poszczególnych rundach</h3>
      <ol className="statistics-round-list">
        {rounds.map((round) => (
          <li className="statistics-round" key={round.id}>
            <div className="statistics-round-score">
              <span>{round.name}</span>
              <strong className={round.points < 0 ? "statistics-points-negative" : undefined}>
                {numberFormat.format(round.points)} pkt
              </strong>
            </div>
            <div className="statistics-bar-track" aria-hidden="true">
              <span
                className="statistics-bar-fill"
                data-negative={round.points < 0}
                style={{ width: `${(Math.abs(round.points) / maxPoints) * 50}%` }}
              />
            </div>
            <p className="statistics-round-counts">
              Trafione 1/X/2 {round.correctOutcomes}/{round.settledPredictions} · Dokładne{" "}
              {round.exactScores}/{round.settledPredictions}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

function PersonalResults({ data, children }: { data: PlayerStatistics; children: ReactNode }) {
  const { totals } = data;
  if (totals.settledPredictions === 0) {
    return (
      <p className="statistics-message">Twoje wyniki pojawią się po rozliczeniu pierwszego typu.</p>
    );
  }
  return (
    <>
      <StatsGrid
        stats={[
          { label: statisticsLabels.points, value: totals.points },
          { label: statisticsLabels.settledPredictions, value: totals.settledPredictions },
          {
            label: statisticsLabels.exactScores,
            value: totals.exactScores,
            detail: accuracy(totals.exactScores, totals.settledPredictions),
          },
          {
            label: statisticsLabels.correctOutcomes,
            value: totals.correctOutcomes,
            detail: accuracy(totals.correctOutcomes, totals.settledPredictions),
          },
        ]}
      />
      {children}
      {data.rounds.length > 4 ? (
        <details className="personal-breakdown">
          <summary>Punkty w rundach ({data.rounds.length})</summary>
          <RoundPoints rounds={data.rounds} />
        </details>
      ) : (
        data.rounds.length > 0 && <RoundPoints rounds={data.rounds} />
      )}
    </>
  );
}

function StatisticsError({
  message,
  retry,
  busy,
}: {
  message: string;
  retry: () => void;
  busy?: boolean;
}) {
  return (
    <div className="statistics-message statistics-message-action">
      <p role="alert">{message}</p>
      <Button type="button" variant="outline" disabled={busy} onClick={retry}>
        <RefreshCw aria-hidden="true" /> {busy ? "Wczytuję…" : commonCopy.retry}
      </Button>
    </div>
  );
}

function SignIn() {
  return (
    <div className="statistics-message statistics-message-action">
      <p>Zaloguj się, aby zobaczyć swoje statystyki.</p>
      <Button asChild>
        <a href={PLAYER_PAGES[AppPage.Account].href}>
          <LogIn aria-hidden="true" /> Zaloguj się
        </a>
      </Button>
    </div>
  );
}

const sections = [
  { view: StatisticsView.Teams, name: "Drużyny", icon: Shield },
  { view: StatisticsView.Progress, name: "Kolejki", icon: ChartSpline },
  { view: StatisticsView.Players, name: "Piłkarze", icon: Users },
  { view: StatisticsView.Predictions, name: "Typowanie", icon: ClipboardPenLine },
];

export function StatisticsPage({
  seasonCode,
  navigation,
  reduceMotion = false,
}: {
  seasonCode: string;
  navigation?: ReactNode;
  reduceMotion?: boolean;
}) {
  const [resultsRevision, setResultsRevision] = useState(0);
  const refreshResults = useCallback(() => setResultsRevision((revision) => revision + 1), []);
  const section = readStatisticsView(usePlayerHash());
  const { state: catalog, reload } = useSeasonMatches(seasonCode, true, {
    streamUpdates: true,
    onResultsRefresh: refreshResults,
  });
  const game = useStatistics(
    seasonCode,
    fetchGameStatistics,
    section === StatisticsView.Predictions ? "public" : null,
    resultsRevision,
  );
  const session = usePredictionSession(section === StatisticsView.Predictions);
  const checkingPlayer = session.state.status === "checking";
  const player = session.state.status === "error" ? undefined : session.player;
  const playerScope = player ? JSON.stringify([player.player.id, player.csrfToken]) : null;
  const personal = useStatistics(
    seasonCode,
    fetchPlayerStatistics,
    playerScope,
    resultsRevision,
    checkingPlayer,
  );
  const matchStats = useStatistics(
    seasonCode,
    fetchSeasonMatchStatistics,
    section === StatisticsView.Teams ? "public" : null,
    resultsRevision,
  );
  const leaders = useStatistics(
    seasonCode,
    fetchPlayerLeaderboards,
    section === StatisticsView.Players ? "public" : null,
    0,
  );
  const gameData = game.result?.data;
  const personalData = personal.result?.data;
  const expiredSession =
    personal.result?.status === "error" && isSessionExpired(personal.result.error);
  const seasonName = catalog.data?.season.name ?? gameData?.seasonName ?? personalData?.seasonName;
  const showPersonalFirst = Boolean(player) && !expiredSession;
  const personalPanel = (
    <section
      key="personal"
      className="ranking-panel statistics-panel"
      aria-labelledby="personal-stats-title"
    >
      <h2 id="personal-stats-title">Moje statystyki</h2>
      {session.state.status === "error" && (
        <StatisticsError message="Nie udało się sprawdzić sesji gracza." retry={session.refresh} />
      )}
      {((checkingPlayer && !personalData) || (player && !personal.result)) && (
        <p className="statistics-message" role="status">
          Wczytuję Twoje statystyki…
        </p>
      )}
      {((session.state.status === "ready" && !player) || expiredSession) && <SignIn />}
      {personal.result?.status === "error" && !expiredSession && (
        <StatisticsError
          message={
            personalData
              ? "Nie udało się odświeżyć Twoich statystyk. Pokazujemy poprzednie dane."
              : "Nie udało się wczytać Twoich statystyk."
          }
          retry={personal.retry}
          busy={personal.retrying}
        />
      )}
      {personalData && (
        <div inert={checkingPlayer} style={{ visibility: checkingPlayer ? "hidden" : undefined }}>
          <PersonalResults data={personalData}>
            {personalData.history?.picks.length ? (
              <PersonalDashboard
                key={player?.player.id}
                personal={personalData}
                history={personalData.history}
                game={gameData}
                matches={catalog.data?.matches}
                reduceMotion={reduceMotion}
              />
            ) : null}
          </PersonalResults>
          <PersonalPredictionInsights data={personalData} />
        </div>
      )}
    </section>
  );

  return (
    <main tabIndex={-1} className="ranking-page page-container" aria-labelledby="statistics-title">
      <header className="page-heading">
        <h1 id="statistics-title">Statystyki</h1>
        {seasonName && <p>{seasonName}</p>}
      </header>
      {navigation}
      <div className="statistics-nav" role="group" aria-label="Zakres statystyk">
        {sections.map(({ view, name, icon: Icon }) => (
          <button
            type="button"
            key={view}
            aria-pressed={section === view}
            onClick={() => writePlayerHash(statisticsHref(view))}
          >
            <Icon aria-hidden="true" size={18} />
            {name}
          </button>
        ))}
      </div>
      <div className="statistics-panels">
        {(section === StatisticsView.Teams || section === StatisticsView.Progress) && (
          <>
            {catalog.status === SeasonMatchesStatus.Loading && !catalog.data && (
              <section className="ranking-panel statistics-panel">
                <p className="statistics-message" role="status">
                  Wczytuję mecze…
                </p>
              </section>
            )}
            {catalog.status === SeasonMatchesStatus.Error && (
              <StatisticsError
                message={
                  catalog.data
                    ? "Nie udało się odświeżyć meczów. Pokazujemy poprzednie dane."
                    : "Nie udało się wczytać meczów."
                }
                retry={reload}
              />
            )}
            {catalog.data &&
              (section === StatisticsView.Teams ? (
                <TeamRankings
                  key={seasonCode}
                  data={catalog.data}
                  matchStats={matchStats.result?.data}
                  matchStatsError={
                    matchStats.result?.status === "error" && (
                      <StatisticsError
                        message={
                          matchStats.result.data
                            ? "Nie udało się odświeżyć statystyk meczowych. Pokazujemy poprzednie dane."
                            : "Nie udało się pobrać dodatkowych statystyk meczowych."
                        }
                        retry={matchStats.retry}
                        busy={matchStats.retrying}
                      />
                    )
                  }
                />
              ) : (
                <TeamLeagueProgress
                  key={seasonCode}
                  data={catalog.data}
                  reduceMotion={reduceMotion}
                />
              ))}
          </>
        )}
        {section === StatisticsView.Predictions && (
          <>
            {showPersonalFirst && personalPanel}
            <section className="ranking-panel statistics-panel" aria-labelledby="game-stats-title">
              <h2 id="game-stats-title">Gra w liczbach</h2>
              {!game.result && (
                <p className="statistics-message" role="status">
                  Wczytuję liczby sezonu…
                </p>
              )}
              {game.result?.status === "error" && (
                <StatisticsError
                  message={
                    gameData
                      ? "Nie udało się odświeżyć liczb sezonu. Pokazujemy poprzednie dane."
                      : "Nie udało się wczytać liczb sezonu."
                  }
                  retry={game.retry}
                  busy={game.retrying}
                />
              )}
              {gameData && (
                <>
                  <StatsGrid
                    stats={[
                      {
                        label: "Gracze w klasyfikacji",
                        value: gameData.playersWithSettledPredictions,
                      },
                      {
                        label: statisticsLabels.settledPredictions,
                        value: gameData.settledPredictions,
                      },
                      {
                        label: statisticsLabels.exactScores,
                        value: gameData.exactScores,
                        detail: accuracy(gameData.exactScores, gameData.settledPredictions),
                      },
                      {
                        label: statisticsLabels.correctOutcomes,
                        value: gameData.correctOutcomes,
                        detail: accuracy(gameData.correctOutcomes, gameData.settledPredictions),
                      },
                    ]}
                  />
                  <GameStatisticsDetail
                    key={seasonCode}
                    data={gameData}
                    personal={checkingPlayer ? undefined : personalData}
                    reduceMotion={reduceMotion}
                  />
                </>
              )}
            </section>
            {!showPersonalFirst && personalPanel}
          </>
        )}
        {section === StatisticsView.Players && (
          <section
            className="ranking-panel statistics-panel"
            aria-labelledby="season-leaderboards-title"
          >
            <h2 id="season-leaderboards-title">{seasonLeaderboardsCopy.title}</h2>
            {!leaders.result && (
              <p className="statistics-message" role="status">
                {seasonLeaderboardsCopy.loading}
              </p>
            )}
            {leaders.result?.status === "error" && (
              <StatisticsError
                message={
                  leaders.result.data
                    ? seasonLeaderboardsCopy.refreshError
                    : seasonLeaderboardsCopy.loadError
                }
                retry={leaders.retry}
                busy={leaders.retrying}
              />
            )}
            {leaders.result?.data && (
              <SeasonPlayerLeaderboards key={seasonCode} data={leaders.result.data} />
            )}
          </section>
        )}
      </div>
    </main>
  );
}
