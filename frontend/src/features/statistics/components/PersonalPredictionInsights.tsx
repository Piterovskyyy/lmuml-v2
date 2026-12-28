import { useId } from "react";
import type { PlayerStatistics } from "../api/prediction-statistics";
import "./personal-prediction-insights.css";

const countFormat = new Intl.NumberFormat("pl-PL");
const averageFormat = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 2 });
const roundNames = new Intl.ListFormat("pl-PL");

export function PersonalPredictionInsights({ data }: { data: PlayerStatistics }) {
  const titleId = useId();
  const { totals, rounds } = data;
  if (totals.settledPredictions === 0) return null;

  const settledRounds = rounds.filter((round) => round.settledPredictions > 0);
  const bestPoints = Math.max(...settledRounds.map((round) => round.points));
  const bestRounds = settledRounds.filter((round) => round.points === bestPoints);

  return (
    <section className="personal-prediction-insights" aria-labelledby={titleId}>
      <h3 id={titleId}>Średnia i najlepsza runda</h3>
      <dl className="statistics-grid">
        {bestRounds.length > 0 && (
          <div className="statistics-metric">
            <dt>{bestRounds.length === 1 ? "Najlepsza runda" : "Najlepsze rundy"}</dt>
            <dd>
              <strong>{countFormat.format(bestPoints)} pkt</strong>
              <span>{roundNames.format(bestRounds.map((round) => round.name))}</span>
            </dd>
          </div>
        )}
        <div className="statistics-metric">
          <dt>Średnio za rozliczony typ</dt>
          <dd>
            <strong>{averageFormat.format(totals.points / totals.settledPredictions)} pkt</strong>
          </dd>
        </div>
      </dl>
    </section>
  );
}
