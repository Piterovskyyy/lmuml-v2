import { useEffect, useRef, useState } from "react";
import type { Chart } from "chart.js";
import { LEAGUE_TEAM_COUNT } from "@/features/matches/model/competition-stage";
import { RaceMetric, raceLabels, raceValue, type raceSeries } from "../model/league-race";

const colors = [
  "--primary",
  "--warning",
  "--sheen-end",
  "--success",
  "--destructive",
  "--glass-active-end",
];
export function raceColor(index: number) {
  return index < colors.length
    ? "var(" + colors[index] + ")"
    : "hsl(" + ((index * 137.5) % 360) + " 88% 73%)";
}

type Series = ReturnType<typeof raceSeries>;
type RaceChart = Chart<"line", (number | null)[], string>;
type Props = {
  series: Series;
  metric: RaceMetric;
  step: number;
  reduceMotion: boolean;
  onChoose: (id: string) => void;
};

export function LeagueRaceChart({ series, metric, step, reduceMotion, onChoose }: Props) {
  const crests = useRef(new Map<number, HTMLImageElement>());
  const palette = useRef<string[]>([]);
  const revealed = useRef<number | null>(null);
  const previousStep = useRef(step);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [chart, setChart] = useState<RaceChart>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    let instance: RaceChart | undefined;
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
        }) => {
          if (disposed || !canvas.current) return;
          Chart.register(
            CategoryScale,
            LinearScale,
            LineController,
            LineElement,
            PointElement,
            Tooltip,
          );
          instance = new Chart<"line", (number | null)[], string>(canvas.current, {
            type: "line",
            data: { datasets: [] },
            options: { animation: false, maintainAspectRatio: false },
            plugins: [
              {
                id: "matchday-reveal",
                beforeDraw({ ctx, chartArea, scales }) {
                  if (!scales.y?.options.reverse) return;
                  const [advance, playoffs, elimination] = palette.current;
                  const { left, top, right, bottom } = chartArea;
                  const direct = scales.y.getPixelForValue(8.5);
                  const playoff = scales.y.getPixelForValue(24.5);
                  ctx.save();
                  ctx.fillStyle = advance;
                  ctx.fillRect(left, top, right - left, direct - top);
                  ctx.fillStyle = playoffs;
                  ctx.fillRect(left, direct, right - left, playoff - direct);
                  ctx.fillStyle = elimination;
                  ctx.fillRect(left, playoff, right - left, bottom - playoff);
                  ctx.restore();
                },
                beforeDatasetsDraw({ ctx, scales, height }) {
                  ctx.save();
                  if (revealed.current === null) return;
                  ctx.beginPath();
                  ctx.rect(0, 0, scales.x.getPixelForValue(revealed.current) + 6, height);
                  ctx.clip();
                },
                afterDatasetsDraw(chart) {
                  chart.ctx.restore();
                  drawCrests(chart, crests.current, revealed.current, palette.current[3]);
                },
              },
            ],
          });
          setChart(instance);
        },
      )
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      instance?.destroy();
    };
  }, []);
  useEffect(() => {
    if (!chart) return;
    const logos = crests.current;
    logos.clear();
    for (const [id, { team, index }] of series.entries()) {
      if (index < 0 || !team.logoUrl) continue;
      const logo = new Image();
      logo.referrerPolicy = "no-referrer";
      logo.onload = () => chart.draw();
      logo.src = team.logoUrl;
      logos.set(id, logo);
    }

    return () => {
      for (const logo of logos.values()) logo.onload = null;
      logos.clear();
    };
  }, [chart, series]);
  useEffect(() => {
    if (!chart || !canvas.current) return;
    const theme = getComputedStyle(canvas.current);
    const css = (key: string) => theme.getPropertyValue(key).trim();
    const wash = (color: string, amount: number) =>
      "color-mix(in srgb, " + css(color) + " " + amount + "%, transparent)";
    palette.current = [
      wash("--primary", 10),
      wash("--sheen-end", 10),
      wash("--destructive", 4),
      css("--surface-locked"),
    ];
    const placement = metric === RaceMetric.Position;
    if (placement && series.some((line) => line.ranges.slice(0, step + 1).some(Boolean))) {
      palette.current.fill("transparent", 0, 3);
    }
    const values = series.flatMap((line) =>
      line.values.filter((value): value is number => value !== null),
    );
    const size = series[0]?.values.length ?? 0;
    const datasets = series.map(({ team, index, values, ranges }) => {
      const tracked = index >= 0;
      const color = tracked
        ? index < colors.length
          ? css(colors[index])
          : raceColor(index)
        : css("--muted-foreground");
      return {
        label: team.name,
        data: values.map((value, i) => (i <= step ? value : null)),
        order: tracked ? 0 : 1,
        borderColor: tracked ? color : "color-mix(in srgb, " + color + " 21%, transparent)",
        pointBackgroundColor: tracked
          ? color
          : "color-mix(in srgb, " + color + " 45%, transparent)",
        borderWidth: tracked ? 2.8 : 1.2,
        pointStyle: ranges.map((range) => (range ? ("rectRot" as const) : ("circle" as const))),
        pointBorderWidth: 0,
        pointRadius: tracked ? values.map((_, i) => (i === step ? 5 : 3.3)) : 1.9,
        pointHoverRadius: 6,
        pointHitRadius: 7,
        pointHoverBackgroundColor: color,
        clip: 8,
        tension: 0.18,
      };
    });
    chart.data = { labels: Array.from({ length: size }, (_, i) => String(i + 1)), datasets };
    chart.options = {
      maintainAspectRatio: false,
      animation: false,
      layout: { padding: { top: 14, right: 14 } },
      interaction: { mode: "nearest", intersect: true },
      onClick: (_, items) => {
        const hit = items[0];
        if (hit) onChoose(series[hit.datasetIndex].team.id);
      },
      onHover: (_, items) => {
        if (canvas.current) canvas.current.style.cursor = items.length ? "pointer" : "default";
      },
      scales: {
        x: {
          title: { display: true, text: "Kolejka", color: css("--muted-foreground") },
          offset: size === 1,
          ticks: { color: css("--muted-foreground"), maxRotation: 0 },
          grid: { color: "rgba(170,186,255,0.12)" },
        },
        y: {
          title: { display: true, text: raceLabels[metric], color: css("--muted-foreground") },
          min: placement ? 1 : Math.min(0, ...values),
          max: placement
            ? LEAGUE_TEAM_COUNT
            : metric === RaceMetric.Efficiency
              ? 100
              : Math.max(1, ...values),
          reverse: placement,
          grid: { color: "rgba(170,186,255,0.15)" },
          afterBuildTicks: (axis) => {
            if (placement) axis.ticks = [1, 8, 16, 24, 30, 36].map((value) => ({ value }));
          },
          ticks: { precision: 0, maxTicksLimit: 8, color: css("--muted-foreground") },
        },
      },
      plugins: {
        tooltip: {
          displayColors: false,
          filter: (_, i) => i < 5,
          callbacks: {
            title: (items) => "Kolejka " + items[0]?.label,
            label: (item) => {
              const result = series[item.datasetIndex].results[item.dataIndex];
              const range = series[item.datasetIndex].ranges[item.dataIndex];
              const name =
                item.dataset.label + " · " + (range ?? raceValue(metric, Number(item.raw)));
              return result
                ? [name, result.scored + " : " + result.conceded + " z " + result.opponent.name]
                : name;
            },
          },
        },
      },
    };
    // Reveal the next interval from left to right without moving earlier results.
    const start = previousStep.current;
    previousStep.current = step;
    const animate = !reduceMotion && step === start + 1;
    revealed.current = animate ? start : null;
    chart.update("none");
    if (!animate) return;
    const began = performance.now();
    let frame: number;
    function draw(now: number) {
      const fraction = Math.min(1, Math.max(0, now - began) / 650);
      revealed.current = fraction === 1 ? null : start + fraction;
      chart?.draw();
      if (fraction < 1) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      revealed.current = null;
    };
  }, [chart, series, metric, step, reduceMotion, onChoose]);
  if (failed)
    return <p role="status">Nie udało się wyświetlić wykresu. Wyniki są w tabeli poniżej.</p>;
  return (
    <div className="race-plot" aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}

function drawCrests(
  chart: Chart<"line">,
  logos: Map<number, HTMLImageElement>,
  frame: number | null,
  background: string,
) {
  const { ctx } = chart;
  const used: number[] = [];
  for (const meta of chart.getSortedVisibleDatasetMetas()) {
    const dataset = chart.data.datasets[meta.index];
    const image = logos.get(meta.index);
    if (!image?.naturalWidth) continue;
    const missing = dataset.data.indexOf(null);
    const cursor = frame ?? (missing === -1 ? dataset.data.length : missing) - 1;
    if (cursor < 0) continue;
    const a = meta.data[Math.floor(cursor)];
    const b = meta.data[Math.ceil(cursor)];
    if (!a || !b) continue;
    const t = cursor - Math.floor(cursor);
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (used.some((previous) => Math.abs(y - previous) < 23)) continue;
    used.push(y);
    ctx.save();
    ctx.fillStyle = background;
    ctx.strokeStyle = String(dataset.borderColor);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const scale = 17 / Math.max(image.naturalWidth, image.naturalHeight);
    const w = image.naturalWidth * scale,
      h = image.naturalHeight * scale;
    ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
    ctx.restore();
  }
}
