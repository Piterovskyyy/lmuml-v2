import { ArrowDown, ArrowUp } from "lucide-react";
import { useSyncExternalStore } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { TeamMetric, measureTeam, type TeamRecord, type rankTeams } from "../model/team-statistics";
import { displayMeasure, metrics, sampleLabel } from "../model/team-statistics-copy";
import { TeamComparison } from "./TeamComparison";
import "./team-metrics-table.css";

const wide = window.matchMedia?.("(min-width: 64rem)");
function subscribe(callback: () => void) {
  wide?.addEventListener("change", callback);
  return () => wide?.removeEventListener("change", callback);
}
export function useWideRanking() {
  return useSyncExternalStore(subscribe, () => wide?.matches ?? false);
}

const headers: Record<TeamMetric, string> = {
  [TeamMetric.Attack]: "Gole +",
  [TeamMetric.Defence]: "Gole −",
  [TeamMetric.Wins]: "Wygr.",
  [TeamMetric.Shutouts]: "Czyste konta",
  [TeamMetric.BothScore]: "Obie z golem",
  [TeamMetric.FirstHalf]: "Gole 1. poł.",
  [TeamMetric.SecondHalf]: "Gole 2. poł.",
  [TeamMetric.Blanks]: "Bez gola",
  [TeamMetric.BothHalves]: "Gol w obu poł.",
  [TeamMetric.TwoGoals]: "2+ gole",
  [TeamMetric.ThreeGoals]: "3+ gole",
  [TeamMetric.FourGoals]: "4+ gole",
};
type Props = {
  rows: ReturnType<typeof rankTeams>;
  comparison: {
    seasonCode: string;
    teams: TeamRecord[];
    scope: string;
    preferredOpponent?: string;
  };
  metric: TeamMetric;
  ascending: boolean;
  onSort: (metric: TeamMetric) => void;
};

export function TeamMetricsTable({ rows, comparison, metric, ascending, onSort }: Props) {
  const Icon = ascending ? ArrowUp : ArrowDown;
  return (
    <>
      <div
        className="metrics-scroll"
        role="region"
        aria-label="Wszystkie statystyki drużyn"
        tabIndex={0}
      >
        <table className="metrics-table">
          <caption className="sr-only">Ranking drużyn. Wybierz nagłówek, aby posortować.</caption>
          <thead>
            <tr>
              <th scope="col">Drużyna</th>
              <th scope="col" title="Rozegrane mecze">
                Mecze
              </th>
              {Object.values(TeamMetric).map((key) => (
                <th
                  key={key}
                  scope="col"
                  aria-sort={key === metric ? (ascending ? "ascending" : "descending") : undefined}
                >
                  <button
                    type="button"
                    onClick={() => onSort(key)}
                    title={metrics[key]}
                    aria-label={metrics[key]}
                  >
                    {headers[key]}
                    {key === metric && <Icon aria-hidden="true" size={14} />}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.team.id}>
                <th scope="row">
                  <TeamComparison {...comparison} initial={item}>
                    <button type="button" title="Porównaj drużyny">
                      <span>{item.rank}</span>
                      <TeamCrest {...item.team} />
                      {item.team.name}
                    </button>
                  </TeamComparison>
                </th>
                <td>{item.games.length}</td>
                {Object.values(TeamMetric).map((key) => {
                  const measure = measureTeam(item, key);
                  return (
                    <td
                      key={key}
                      data-active={key === metric}
                      title={metrics[key] + " · " + sampleLabel(key, measure)}
                    >
                      {displayMeasure(key, measure)}
                      {measure.sample > 0 && measure.sample !== item.games.length && (
                        <small>z {measure.sample} mecz.</small>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="team-method">
        Gole + i − to średnia zdobytych i straconych bramek na mecz. Kolumny 2+, 3+ i 4+ dotyczą
        sumy goli obu drużyn. Kliknij nazwę klubu, aby go porównać.
      </p>
    </>
  );
}
