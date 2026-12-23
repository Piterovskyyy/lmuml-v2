import { FormResult } from "../api/season-matches";
import "./team-form-results.css";

export const teamFormLabels = {
  [FormResult.Win]: { short: "Z", label: "Zwycięstwo" },
  [FormResult.Draw]: { short: "R", label: "Remis" },
  [FormResult.Loss]: { short: "P", label: "Porażka" },
} satisfies Record<FormResult, { short: string; label: string }>;

export const teamFormLegend = Object.values(teamFormLabels)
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
  const { short, label } = teamFormLabels[result];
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
