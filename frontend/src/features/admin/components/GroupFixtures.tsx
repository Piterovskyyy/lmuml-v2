import type { MatchGroup } from "../api/admin-rounds";
import { formatKickoff, unknownKickoffLabel } from "../model/kickoff-format";

export function GroupFixtures({
  matches,
  label,
  open,
}: {
  matches: MatchGroup["matches"];
  label: string;
  open?: boolean;
}) {
  return (
    <details className="admin-fixtures" open={open}>
      <summary>{label}</summary>
      <ul>
        {matches.map((match) => (
          <li key={match.id}>
            <span>
              {match.homeTeam} – {match.awayTeam}
            </span>
            {match.kickoffAt ? (
              <time dateTime={match.kickoffAt}>{formatKickoff(match.kickoffAt)}</time>
            ) : (
              <span className="admin-muted">{unknownKickoffLabel}</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
