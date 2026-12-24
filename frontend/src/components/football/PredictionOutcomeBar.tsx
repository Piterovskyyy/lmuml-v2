import { ChevronDown } from "lucide-react";
import { predictionCount } from "@/lib/polish-count";
import "./prediction-outcome-bar.css";

const outcomes = [
  { key: "home", code: "1", label: "Wygrana gospodarzy" },
  { key: "draw", code: "X", label: "Remis" },
  { key: "away", code: "2", label: "Wygrana gości" },
] as const;

export type PredictionOutcomeCounts = Record<(typeof outcomes)[number]["key"], number>;

const percentFormat = new Intl.NumberFormat("pl-PL", {
  style: "percent",
  maximumFractionDigits: 0,
});
export function PredictionOutcomeBar({
  counts,
  label,
  compact = false,
  pick,
}: {
  counts: PredictionOutcomeCounts;
  label?: string;
  compact?: boolean;
  pick?: { home: number; away: number } | null;
}) {
  const total = counts.home + counts.draw + counts.away;
  if (total === 0) return null;

  const track = (
    <span className="prediction-outcome-track" aria-hidden="true">
      {outcomes.map(({ key }) => (
        <span data-outcome={key} key={key} style={{ flexGrow: counts[key] }} />
      ))}
    </span>
  );
  const breakdown = (
    <dl className="prediction-outcome-counts">
      {outcomes.map(({ key, code, label }) => (
        <div data-outcome={key} key={key}>
          <dt>
            <span>{code}</span> {label}
          </dt>
          <dd>
            <strong>{percentFormat.format(counts[key] / total)}</strong>
            <span>{predictionCount(counts[key])}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
  const outcome = !pick
    ? null
    : pick.home === pick.away
      ? "draw"
      : pick.home > pick.away
        ? "home"
        : "away";
  const totalLabel = predictionCount(total) + " łącznie";

  return (
    <section className="prediction-outcome-bar" aria-label={label ?? "Rozkład typów"}>
      {compact ? (
        <details>
          <summary>
            <span className="prediction-outcome-summary">
              <strong>{label}</strong>
              {outcome && (
                <span data-outcome={outcome}>
                  Jak Ty: {percentFormat.format(counts[outcome] / total)}
                </span>
              )}
              <ChevronDown size={18} aria-hidden="true" />
            </span>
            {track}
          </summary>
          {breakdown}
          <p>
            {totalLabel}
            {outcome && " · „Jak Ty” oznacza ten sam typ 1/X/2."}
          </p>
        </details>
      ) : (
        <>
          <div className="prediction-outcome-summary">
            {label && <strong>{label}</strong>}
            <span>{totalLabel}</span>
          </div>
          {track}
          {breakdown}
        </>
      )}
    </section>
  );
}
