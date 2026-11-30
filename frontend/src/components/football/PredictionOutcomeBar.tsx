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
const pluralRules = new Intl.PluralRules("pl-PL");

function predictionCount(count: number) {
  const plural = pluralRules.select(count);
  return `${count} ${plural === "one" ? "typ" : plural === "few" ? "typy" : "typów"}`;
}

export function PredictionOutcomeBar({
  counts,
  label,
}: {
  counts: PredictionOutcomeCounts;
  label?: string;
}) {
  const total = counts.home + counts.draw + counts.away;
  if (total === 0) return null;

  return (
    <section className="prediction-outcome-bar" aria-label={label ?? "Rozkład typów"}>
      <div className="prediction-outcome-summary">
        {label && <strong>{label}</strong>}
        <span>{predictionCount(total)} łącznie</span>
      </div>
      <div className="prediction-outcome-track" aria-hidden="true">
        {outcomes.map(({ key }) => (
          <span data-outcome={key} key={key} style={{ flexGrow: counts[key] }} />
        ))}
      </div>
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
    </section>
  );
}
