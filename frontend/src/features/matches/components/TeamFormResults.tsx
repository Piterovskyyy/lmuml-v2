import { FormResult } from "../api/season-matches";
import "./team-form-results.css";

const resultLabels = {
  [FormResult.Win]: { short: "Z", label: "Zwycięstwo" },
  [FormResult.Draw]: { short: "R", label: "Remis" },
  [FormResult.Loss]: { short: "P", label: "Porażka" },
} satisfies Record<FormResult, { short: string; label: string }>;

export const teamFormLegend = Object.values(resultLabels)
  .map(({ short, label }) => `${short} – ${label.toLowerCase()}`)
  .join(" · ");

export function TeamFormMarker({
  result,
  title,
  as: Tag = "span",
}: {
  result: FormResult;
  title?: string;
  as?: "li" | "span";
}) {
  const { short, label } = resultLabels[result];
  return (
    <Tag className="team-form-marker" data-result={result} title={title ?? label}>
      <span aria-hidden="true">{short}</span>
      <span className="sr-only">{label}</span>
    </Tag>
  );
}

export function TeamFormResults({ results }: { results: readonly FormResult[] }) {
  return (
    <ul className="team-form-results" aria-label="Ostatnie wyniki w rozgrywkach">
      {results.map((result, index) => (
        <TeamFormMarker key={index} as="li" result={result} />
      ))}
    </ul>
  );
}
