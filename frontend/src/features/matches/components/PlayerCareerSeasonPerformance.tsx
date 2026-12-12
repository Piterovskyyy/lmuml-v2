import { useEffect, useId, useRef, useState } from "react";
import type { Chart } from "chart.js";
import { TeamCrest } from "@/components/football/TeamCrest";
import { NativeSelect } from "@/components/ui/native-select";
import type { CareerSeasonPerformance } from "../api/player-career";
import { MatchStatValue } from "./MatchDetailFeedback";
import "./player-career-season-performance.css";

type SeasonPerformance = CareerSeasonPerformance["items"][number];

enum CareerMetric {
  Appearances = "appearances",
  Goals = "goals",
  Assists = "assists",
  Minutes = "minutes",
}

const metricLabels: Record<CareerMetric, string> = {
  [CareerMetric.Appearances]: "Mecze",
  [CareerMetric.Goals]: "Gole",
  [CareerMetric.Assists]: "Asysty",
  [CareerMetric.Minutes]: "Minuty",
};
const metrics = Object.values(CareerMetric);

function SeasonPerformanceChart({
  items,
  metric,
}: {
  items: SeasonPerformance[];
  metric: CareerMetric;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;

    let cancelled = false;
    let chart: Chart<"bar", (number | null)[], string> | undefined;
    void import("chart.js")
      .then(({ Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip }) => {
        if (cancelled) return;

        Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip);
        const style = getComputedStyle(element);
        const color = (token: string) => style.getPropertyValue(token).trim();
        const muted = color("--muted-foreground");
        const ordered = [...items].reverse();
        chart = new Chart(element, {
          type: "bar",
          data: {
            labels: ordered.map(({ year }) => String(year)),
            datasets: [
              {
                label: metricLabels[metric],
                data: ordered.map((item) => item[metric]),
                backgroundColor: color("--primary"),
                borderRadius: 5,
                maxBarThickness: 26,
              },
            ],
          },
          options: {
            indexAxis: "y",
            maintainAspectRatio: false,
            // Changing the metric is immediate in compact and reduced-motion views.
            animation: false,
            scales: {
              x: {
                beginAtZero: true,
                ticks: { color: muted, precision: 0, maxTicksLimit: 5 },
                grid: { color: `color-mix(in srgb, ${muted} 18%, transparent)` },
              },
              y: { ticks: { color: muted }, grid: { display: false } },
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                displayColors: false,
                callbacks: {
                  title: ([item]) => {
                    if (!item) return "";
                    const { year, team } = ordered[item.dataIndex];
                    return `${year} · ${team.name}`;
                  },
                },
              },
            },
          },
        });
        setUnavailable(false);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });

    return () => {
      cancelled = true;
      chart?.destroy();
    };
  }, [items, metric]);

  return (
    <div className="career-season-canvas" hidden={unavailable} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}

export function PlayerCareerSeasonPerformance({ data }: { data: CareerSeasonPerformance }) {
  const heading = useId();
  const [metric, setMetric] = useState(CareerMetric.Goals);
  const choices = metrics.filter((key) => {
    const years = data.items.filter((item) => item[key] !== null).map(({ year }) => year);
    return new Set(years).size > 1;
  });
  const selected = choices.includes(metric) ? metric : choices[0];
  if (data.items.length === 0) return null;

  return (
    <section className="career-season-performance" aria-labelledby={heading}>
      <h5 id={heading}>Statystyki sezon po sezonie</h5>
      <p>{data.competitionName}</p>
      {selected && (
        <div className="career-season-chart">
          <label className="career-season-picker">
            <span>Pokaż na wykresie</span>
            <NativeSelect
              value={selected}
              onChange={(event) => {
                const next = choices.find((choice) => choice === event.currentTarget.value);
                if (next) setMetric(next);
              }}
            >
              {choices.map((key) => (
                <option key={key} value={key}>
                  {metricLabels[key]}
                </option>
              ))}
            </NativeSelect>
          </label>
          <SeasonPerformanceChart items={data.items} metric={selected} />
        </div>
      )}
      <ul
        className="player-career-list career-season-values"
        aria-label="Wyniki według sezonów i klubów"
        role="list"
      >
        {data.items.map((item) => (
          <li key={JSON.stringify([item.year, item.team.id])}>
            <div className="player-career-team-name">
              <TeamCrest name={item.team.name} logoUrl={item.team.logoUrl} />
              <span>{item.team.name}</span>
              <strong className="career-season-year">{item.year}</strong>
            </div>
            <dl>
              {metrics.map((key) => (
                <div key={key}>
                  <dt>{metricLabels[key]}</dt>
                  <dd>
                    <MatchStatValue value={item[key]} />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
