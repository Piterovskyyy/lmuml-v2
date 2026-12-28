import type { Ref } from "react";
import type { PlayerRanking, RankingSort } from "../api/player-ranking";
import { RankingMetric, metricLabels, rankingModes } from "../model/ranking-columns";

type RankingEntry = PlayerRanking["entries"][number];
type ScoredRound = NonNullable<PlayerRanking["latestScoredRound"]>;

const pointsFormat = new Intl.NumberFormat("pl-PL");
const pointsChangeFormat = new Intl.NumberFormat("pl-PL", { signDisplay: "exceptZero" });
const metrics = Object.values(RankingMetric);

function formatMetric(entry: RankingEntry, metric: RankingMetric, latestRound?: ScoredRound) {
  if (metric !== RankingMetric.Points) return entry[metric];

  return (
    <>
      {pointsFormat.format(entry.points)}
      {latestRound && entry.latestRoundPoints != null && (
        <>
          {" "}
          <span
            className="ranking-round-points"
            data-negative={entry.latestRoundPoints < 0}
            data-positive={entry.latestRoundPoints > 0}
            title={`Punkty z rundy ${latestRound.number}`}
          >
            ({pointsChangeFormat.format(entry.latestRoundPoints)})
          </span>
        </>
      )}
    </>
  );
}

export function RankingTable({
  playerRow,
  entries,
  sort,
  latestRound,
}: {
  playerRow?: Ref<HTMLTableRowElement>;
  entries: RankingEntry[];
  sort: RankingSort;
  latestRound?: ScoredRound;
}) {
  const { metric: primary, tiebreak } = rankingModes[sort];
  const columns = [...metrics.filter((metric) => metric !== primary), primary];

  return (
    <table
      className="ranking-table"
      aria-labelledby="ranking-scope-heading"
      aria-describedby="ranking-order"
    >
      <thead>
        <tr>
          <th scope="col">
            <span aria-hidden="true">#</span>
            <span className="sr-only">Miejsce</span>
          </th>
          <th scope="col">Gracz</th>
          {columns.map((metric) => (
            <th
              key={metric}
              scope="col"
              className={metric === primary ? undefined : "ranking-table-detail"}
              aria-sort={metric === primary ? "descending" : undefined}
            >
              {metricLabels[metric]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {entries.map((entry, index) => (
          <tr
            ref={entry.isCurrentPlayer ? playerRow : undefined}
            tabIndex={entry.isCurrentPlayer ? -1 : undefined}
            key={`${entry.displayName}-${index}`}
            data-current-player={entry.isCurrentPlayer}
          >
            <td>
              <span className="ranking-position" data-leader={entry.position === 1}>
                {entry.position}
              </span>
            </td>
            <th scope="row">
              <span className="ranking-player-name">{entry.displayName}</span>
              {entry.isCurrentPlayer && <span className="ranking-player-self">Ty</span>}
              <span className="ranking-player-detail">
                <span>
                  {metricLabels[tiebreak]}: {formatMetric(entry, tiebreak, latestRound)}
                </span>{" "}
                <span>
                  {metricLabels[RankingMetric.SettledPredictions]}: {entry.settledPredictions}
                </span>
              </span>
            </th>
            {columns.map((metric) => (
              <td
                key={metric}
                className={metric === primary ? "ranking-table-primary" : "ranking-table-detail"}
                data-negative={metric === RankingMetric.Points && entry.points < 0}
              >
                {formatMetric(entry, metric, latestRound)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
