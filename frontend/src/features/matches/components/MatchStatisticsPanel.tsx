import { useId, useRef } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { Tabs } from "radix-ui";
import { fetchMatchStatistics, type MatchStatistics } from "../api/match-statistics";
import type { FootballMatch } from "../api/season-matches";
import { matchStatisticsLabels } from "../model/match-statistics-labels";
import { MatchDetailStatus, useMatchDetail } from "../api/use-match-detail";
import { MatchDetailCaptureTime, MatchDetailError, MatchStatValue } from "./MatchDetailFeedback";
import { MatchPlayerStatisticsPanel } from "./MatchPlayerStatisticsPanel";

const metrics = [
  { key: "possessionPercent", label: "Posiadanie piłki", suffix: "%" },
  { key: "shotsTotal", label: matchStatisticsLabels.shotsTotal },
  { key: "shotsOnTarget", label: matchStatisticsLabels.shotsOnTarget },
  { key: "corners", label: "Rzuty rożne" },
  { key: "fouls", label: "Faule" },
  { key: "saves", label: matchStatisticsLabels.saves },
] as const satisfies readonly {
  key: keyof MatchStatistics["home"];
  label: string;
  suffix?: string;
}[];

function MatchTeamStatisticsPanel({ match }: { match: FootballMatch }) {
  const headingId = useId();
  const panel = useRef<HTMLElement>(null);
  const { id: matchId, homeTeam, awayTeam } = match;

  const { state, reload } = useMatchDetail(matchId, fetchMatchStatistics);

  function retry() {
    panel.current?.focus({ preventScroll: true });
    reload();
  }

  const data = state.status === MatchDetailStatus.Ready ? state.data : null;
  const availableMetrics = data
    ? metrics.filter(({ key }) => data.home[key] !== null || data.away[key] !== null)
    : [];

  return (
    <section className="match-statistics" aria-labelledby={headingId} ref={panel} tabIndex={-1}>
      <h3 className="match-panel-title" id={headingId}>
        <ChartNoAxesColumn size={20} aria-hidden="true" /> Statystyki meczu
      </h3>
      {state.status === MatchDetailStatus.Loading && (
        <p className="match-panel-message" role="status">
          Wczytuję statystyki…
        </p>
      )}
      {(state.status === MatchDetailStatus.Unavailable || (data && !availableMetrics.length)) && (
        <p className="match-panel-message">Brak zapisanych statystyk do tego meczu.</p>
      )}
      {state.status === MatchDetailStatus.Error && (
        <MatchDetailError message="Nie udało się wczytać statystyk." retry={retry} />
      )}
      {data && availableMetrics.length > 0 && (
        <>
          <div className="match-statistics-legend" aria-hidden="true">
            <span>{homeTeam.name}</span>
            <span>{awayTeam.name}</span>
          </div>
          <dl className="match-statistics-metrics">
            {availableMetrics.map((metric) => {
              const home = data.home[metric.key];
              const away = data.away[metric.key];
              const comparable = home !== null && away !== null && home + away > 0;
              const suffix = "suffix" in metric ? metric.suffix : undefined;
              return (
                <div key={metric.key}>
                  <dt>{metric.label}</dt>
                  <dd>
                    <strong>
                      <span className="sr-only">{homeTeam.name}: </span>
                      <MatchStatValue value={home} suffix={suffix} />
                    </strong>
                    <span className="match-statistics-bar" aria-hidden="true">
                      {comparable && (
                        <>
                          <span style={{ flexGrow: home }} />
                          <span style={{ flexGrow: away }} />
                        </>
                      )}
                    </span>
                    <strong>
                      <span className="sr-only">{awayTeam.name}: </span>
                      <MatchStatValue value={away} suffix={suffix} />
                    </strong>
                  </dd>
                </div>
              );
            })}
          </dl>
          <MatchDetailCaptureTime capturedAt={data.capturedAt} />
        </>
      )}
    </section>
  );
}

enum StatisticsScope {
  Teams = "teams",
  Players = "players",
}

export function MatchStatisticsPanel({
  match,
  onScopeChange,
}: {
  match: FootballMatch;
  onScopeChange: () => void;
}) {
  return (
    <Tabs.Root
      className="match-statistic-sections"
      defaultValue={StatisticsScope.Teams}
      activationMode="manual"
      onValueChange={onScopeChange}
    >
      <Tabs.List className="match-statistic-tabs" aria-label="Zakres statystyk">
        <Tabs.Trigger value={StatisticsScope.Teams}>Drużyny</Tabs.Trigger>
        <Tabs.Trigger value={StatisticsScope.Players}>Zawodnicy</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value={StatisticsScope.Teams}>
        <MatchTeamStatisticsPanel match={match} />
      </Tabs.Content>
      <Tabs.Content value={StatisticsScope.Players}>
        <MatchPlayerStatisticsPanel match={match} />
      </Tabs.Content>
    </Tabs.Root>
  );
}
