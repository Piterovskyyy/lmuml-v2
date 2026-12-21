import { useState } from "react";
import { Crosshair, Goal, ScanLine } from "lucide-react";
import {
  PredictedOutcome,
  type PredictionAnalysis,
  type PredictionCounts,
} from "../api/prediction-statistics";
import {
  choiceBreakdown,
  decimal,
  hitDistribution,
  margins,
  percent,
} from "../model/prediction-insights";

export function HitRing({ counts }: { counts: PredictionCounts }) {
  const { settledPredictions: total, correctOutcomes, exactScores } = counts;
  const exact = (exactScores / total) * 100 + "%";
  const correct = (correctOutcomes / total) * 100 + "%";
  return (
    <section className="prediction-tile">
      <h4>
        <Crosshair aria-hidden="true" />
        Skuteczność typów
      </h4>
      <div className="prediction-split">
        <div
          className="prediction-ring"
          style={{
            background:
              "conic-gradient(var(--primary) " +
              exact +
              ", var(--sheen-end) " +
              exact +
              " " +
              correct +
              ", var(--muted-foreground) " +
              correct +
              ")",
          }}
        >
          <div>
            <strong>{percent.format(correctOutcomes / total)}</strong>
            <small>trafione 1/X/2</small>
          </div>
        </div>
        <dl>
          {hitDistribution(counts).map(({ kind, count, label }) => (
            <div key={kind} data-kind={kind}>
              <dt>{label}</dt>
              <dd>
                <strong>{count}</strong> · {percent.format(count / total)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <p>Trafione 1/X/2 obejmują też dokładne wyniki.</p>
    </section>
  );
}

export function ChoiceGrid({ analysis }: { analysis: PredictionAnalysis }) {
  const [matrix, setMatrix] = useState(false);
  const choices = choiceBreakdown(analysis);
  return (
    <section className="prediction-tile">
      <h4>
        <ScanLine aria-hidden="true" />
        Co najłatwiej trafić?
      </h4>
      <div className="prediction-mode" role="group" aria-label="Analiza typów 1/X/2">
        <button type="button" aria-pressed={!matrix} onClick={() => setMatrix(false)}>
          Skuteczność
        </button>
        <button type="button" aria-pressed={matrix} onClick={() => setMatrix(true)}>
          Typ a wynik
        </button>
      </div>
      {matrix ? (
        <>
          <table className="prediction-matrix" aria-label="Typowane i rzeczywiste rozstrzygnięcia">
            <thead>
              <tr>
                <th scope="col">Typ ↓</th>
                {choices.map((row) => (
                  <th key={row.outcome} scope="col">
                    {row.outcome === PredictedOutcome.Home ? "Dom" : row.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {choices.map(({ outcome, label, total, counts }, index) => (
                <tr key={outcome}>
                  <th scope="row">{outcome === PredictedOutcome.Home ? "Dom" : label}</th>
                  {counts.map((count, i) => (
                    <td
                      key={i}
                      style={{
                        backgroundColor:
                          "color-mix(in srgb, " +
                          (index === i ? "var(--primary)" : "var(--sheen-end)") +
                          " " +
                          (total ? 6 + (count / total) * 39 : 5) +
                          "%, var(--surface-locked))",
                      }}
                    >
                      {total ? count : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>Wiersze pokazują wybór graczy, kolumny wynik meczu. Na przekątnej są trafienia.</p>
        </>
      ) : (
        <>
          <dl className="prediction-rates">
            {choices.map(({ outcome, label, accuracy, total, hits }) => (
              <div key={outcome}>
                <dt>{label}</dt>
                <dd>
                  <span>{total ? hits + " z " + total : "Brak typów"}</span>
                  <b>{accuracy === null ? "—" : percent.format(accuracy)}</b>
                  <span className="prediction-meter" aria-hidden="true">
                    <i style={{ width: (accuracy ?? 0) * 100 + "%" }} />
                  </span>
                </dd>
              </div>
            ))}
          </dl>
          <p>
            Odsetek trafień wśród typów na dane rozstrzygnięcie. Liczy się wynik po 90 minutach.
          </p>
        </>
      )}
    </section>
  );
}

export function ScoreDistance({
  counts,
  analysis,
}: {
  counts: PredictionCounts;
  analysis: PredictionAnalysis;
}) {
  const total = counts.settledPredictions;
  const buckets = margins(counts, analysis);
  const max = Math.max(...buckets.map(({ count }) => count));
  return (
    <section className="prediction-tile">
      <h4>
        <Goal aria-hidden="true" />
        Jak blisko wyniku?
      </h4>
      <p>O ile bramek różnił się typ od wyniku?</p>
      <div className="prediction-distance">
        {buckets.map(({ label, count }) => (
          <div key={label}>
            <strong>{percent.format(count / total)}</strong>
            <div aria-hidden="true">
              <i style={{ height: (count / max) * 100 + "%" }} />
            </div>
            <span>{label}</span>
            <small>
              {count} z {total}
            </small>
          </div>
        ))}
      </div>
      <p>0 oznacza dokładny wynik. Typ 2:1 przy wyniku 1:2 to dwie pomyłki po jednym golu.</p>
      <dl className="prediction-averages">
        <div>
          <dt>Gole w typach</dt>
          <dd>{decimal.format(analysis.predictedGoals / total)}</dd>
        </div>
        <div>
          <dt>Gole w wynikach</dt>
          <dd>{decimal.format(analysis.actualGoals / total)}</dd>
        </div>
      </dl>
      <p>Średnio na jeden rozliczony typ.</p>
    </section>
  );
}
