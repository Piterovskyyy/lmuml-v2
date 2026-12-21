import { useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "chart.js";
import { ChartNoAxesCombined } from "lucide-react";
import { FieldSelect } from "@/components/ui/field-select";
import type { GameStatistics, PlayerStatistics } from "../api/prediction-statistics";
import { TrendMetric, trendData, trendLabels, trendValue } from "../model/prediction-insights";

type Props = { data: GameStatistics; personal?: PlayerStatistics; reduceMotion: boolean };
type Rows = ReturnType<typeof trendData>;

function TrendChart({
  rows,
  metric,
  compare,
  reduceMotion,
}: {
  rows: Rows;
  metric: TrendMetric;
  compare: boolean;
  reduceMotion: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const rate = metric === TrendMetric.Exact || metric === TrendMetric.Outcome;
  useEffect(() => {
    let active = true;
    let chart: Chart<"bar", (number | null)[], string> | undefined;
    void import("chart.js")
      .then(({ Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip }) => {
        if (!active || !canvas.current) return;
        Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);
        const theme = getComputedStyle(canvas.current);
        const color = (key: string) => theme.getPropertyValue(key).trim();
        const labels = color("--muted-foreground");
        const datasets = [
          {
            label: "Wszyscy",
            data: rows.map((row) => row.group),
            backgroundColor: color("--primary"),
          },
        ];
        if (compare)
          datasets.push({
            label: "Ty",
            data: rows.map((row) => row.mine),
            backgroundColor: color("--sheen-end"),
          });
        chart = new Chart<"bar", (number | null)[], string>(canvas.current, {
          type: "bar",
          data: { labels: rows.map((row) => String(row.number)), datasets },
          options: {
            maintainAspectRatio: false,
            animation: reduceMotion ? false : { duration: 300 },
            interaction: { mode: "index", intersect: false },
            datasets: { bar: { borderRadius: 6, maxBarThickness: 52 } },
            scales: {
              x: {
                grid: { display: false },
                ticks: { color: labels, maxRotation: 0 },
                title: { display: true, text: "Runda", color: labels },
              },
              y: {
                beginAtZero: true,
                max: rate ? 1 : undefined,
                grid: { color: color("--border") },
                ticks: {
                  color: labels,
                  maxTicksLimit: 6,
                  precision: metric === TrendMetric.Volume ? 0 : undefined,
                  callback: (value) => trendValue(metric, Number(value)),
                },
              },
            },
            plugins: {
              tooltip: {
                callbacks: {
                  title: (items) => rows[items[0].dataIndex].name,
                  label: (item) =>
                    item.dataset.label + " · " + trendValue(metric, Number(item.raw)),
                },
              },
            },
          },
        });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      chart?.destroy();
    };
  }, [rows, metric, compare, rate, reduceMotion]);
  return failed ? (
    <p>Wartości wykresu znajdziesz w tabeli poniżej.</p>
  ) : (
    <div className="prediction-trend-plot" aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}

export function PredictionTrend({ data, personal, reduceMotion }: Props) {
  const [metric, setMetric] = useState(TrendMetric.Outcome);
  const rows = useMemo(() => trendData(data, personal, metric), [data, personal, metric]);
  if (!rows.length) return null;
  const compare = rows.some((row) => row.mine !== null);
  const options = Object.values(TrendMetric)
    .filter(
      (key) =>
        key !== TrendMetric.Points || data.rounds?.some((round) => round.points !== undefined),
    )
    .map((value) => ({ value, label: trendLabels[value] }));
  const values = rows.flatMap((row) => (row.group === null ? [] : [row.group]));
  const min = Math.min(...values),
    max = Math.max(...values);
  const peak = rows.filter((row) => row.group === max);
  const low = rows.filter((row) => row.group === min);
  const summarize = (selection: Rows) =>
    selection.length === 1 ? selection[0].name : "Liczba rund · " + selection.length;
  return (
    <section className="prediction-tile prediction-trend">
      <div className="prediction-trend-heading">
        <h4>
          <ChartNoAxesCombined aria-hidden="true" />
          Typowanie w rundach
        </h4>
        <FieldSelect
          label="Miara wykresu rund"
          value={metric}
          onChange={setMetric}
          options={options}
        />
      </div>
      <div className="prediction-legend">
        <span>Wszyscy</span>
        {compare && <span>Ty</span>}
      </div>
      <TrendChart rows={rows} metric={metric} compare={compare} reduceMotion={reduceMotion} />
      {values.length > 0 && (
        <p aria-live="polite">
          {min === max ? (
            "Wszyscy · " +
            trendLabels[metric] +
            " · " +
            trendValue(metric, max) +
            (values.length > 1 ? " w każdej rundzie" : "")
          ) : (
            <>
              Najwyżej · {summarize(peak)} · {trendValue(metric, max)} <br />
              Najniżej · {summarize(low)} · {trendValue(metric, min)}
            </>
          )}
        </p>
      )}
      {compare && (
        <p>„Wszyscy” obejmuje również Twoje typy. Kreska oznacza brak rozliczonych typów.</p>
      )}
      <details>
        <summary>Wartości w tabeli</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Runda</th>
              <th scope="col">Wszyscy</th>
              {compare && <th scope="col">Ty</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.number}>
                <th scope="row">{row.name}</th>
                <td>{trendValue(metric, row.group)}</td>
                {compare && <td>{trendValue(metric, row.mine)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
