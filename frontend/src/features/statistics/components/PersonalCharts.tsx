import { useEffect, useRef, useState } from "react";
import type { Chart } from "chart.js";
import type { PredictionHistory } from "../api/prediction-statistics";
import { percent } from "../model/prediction-insights";

type Props = (
  { standings: PredictionHistory["standings"] } | { player: number[]; group: number[] }
) & { reduceMotion: boolean };

export function PersonalChart(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const standings = "standings" in props ? props.standings : undefined;
  const player = "player" in props ? props.player : undefined;
  const group = "group" in props ? props.group : undefined;
  const { reduceMotion } = props;
  useEffect(() => {
    let disposed = false;
    let chart: Chart<"line"> | Chart<"radar"> | undefined;
    void import("chart.js")
      .then(
        ({
          Chart,
          LineController,
          LineElement,
          PointElement,
          CategoryScale,
          LinearScale,
          Tooltip,
          RadarController,
          RadialLinearScale,
          Filler,
        }) => {
          if (disposed || !canvas.current) return;
          Chart.register(
            LineController,
            LineElement,
            PointElement,
            CategoryScale,
            LinearScale,
            Tooltip,
            RadarController,
            RadialLinearScale,
            Filler,
          );
          const css = getComputedStyle(canvas.current);
          const color = (key: string) => css.getPropertyValue(key).trim();
          const primary = color("--primary");
          const violet = color("--sheen-end");
          const muted = color("--muted-foreground");
          const grid = color("--border-strong");
          const animation = reduceMotion ? (false as const) : { duration: 350 };
          if (standings) {
            const size = Math.max(2, ...standings.map((row) => row.players));
            chart = new Chart<"line">(canvas.current, {
              type: "line",
              data: {
                labels: standings.map((row) => String(row.round)),
                datasets: [
                  {
                    label: "Miejsce",
                    clip: false,
                    data: standings.map((row) => row.position),
                    borderColor: primary,
                    pointBackgroundColor: primary,
                    pointRadius: 4,
                    pointHoverRadius: 6,
                    pointHitRadius: 12,
                    borderWidth: 2.5,
                  },
                ],
              },
              options: {
                animation,
                maintainAspectRatio: false,
                layout: { padding: { top: 8, right: 8 } },
                interaction: { intersect: false, mode: "index" },
                scales: {
                  x: {
                    offset: standings.length === 1,
                    ticks: { color: muted, maxRotation: 0 },
                    title: { display: true, text: "Runda", color: muted },
                    grid: { display: false },
                  },
                  y: {
                    min: 1,
                    max: size,
                    reverse: true,
                    ticks: { precision: 0, color: muted, maxTicksLimit: 6 },
                    grid: { color: grid },
                  },
                },
                plugins: {
                  tooltip: {
                    callbacks: {
                      title: (items) => "Runda " + items[0].label,
                      label: (item) => {
                        const row = standings[item.dataIndex];
                        return (
                          row.position + ". miejsce z " + row.players + " · " + row.points + " pkt"
                        );
                      },
                    },
                  },
                },
              },
            });
          } else if (player && group) {
            chart = new Chart<"radar">(canvas.current, {
              type: "radar",
              data: {
                labels: [
                  "1/X/2",
                  ["Dokładny", "wynik"],
                  ["Gole", "gospodarzy"],
                  ["Gole", "gości"],
                  ["Błąd do", "1 gola"],
                ],
                datasets: [
                  {
                    label: "Ty",
                    data: player,
                    borderColor: violet,
                    backgroundColor: "color-mix(in srgb, " + violet + " 13%,transparent)",
                    pointBackgroundColor: violet,
                  },
                  {
                    label: "Wszyscy",
                    data: group,
                    borderColor: primary,
                    borderDash: [5, 4],
                    backgroundColor: "color-mix(in srgb, " + primary + " 10%,transparent)",
                    pointBackgroundColor: primary,
                  },
                ],
              },
              options: {
                animation,
                maintainAspectRatio: false,
                elements: { line: { borderWidth: 2 }, point: { hitRadius: 12 } },
                scales: {
                  r: {
                    min: 0,
                    max: 1,
                    ticks: { display: false, stepSize: 0.25 },
                    grid: { color: grid },
                    angleLines: { color: grid },
                    pointLabels: { color: muted, font: { size: 12 } },
                  },
                },
                plugins: {
                  tooltip: {
                    callbacks: {
                      label: (item) =>
                        item.dataset.label + " · " + percent.format(Number(item.raw)),
                    },
                  },
                },
              },
            });
          }
        },
      )
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      chart?.destroy();
    };
  }, [standings, player, group, reduceMotion]);
  return failed ? (
    <p>Wartości wykresu są dostępne w tabeli.</p>
  ) : (
    <div className={standings ? "personal-line" : "personal-radar"} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
