import { useEffect, useRef, useState } from "react";
import type { FootballMatch } from "../api/season-matches";
import { formatScore } from "../model/match-presentation";

/**
 * Tells a screen reader about a goal, because the score changes without it.
 * No `aria-live` attribute: a dialog would leave such a region exposed and the goal would be read twice.
 */
export function ScoreAnnouncement({ matches }: { matches: readonly FootballMatch[] }) {
  const known = useRef(new Map<string, string>());
  const [text, setText] = useState("");

  useEffect(() => {
    const changed: string[] = [];
    for (const { id, scores, homeTeam, awayTeam } of matches) {
      // The first score arrives with the kickoff or with the page, and neither is a goal.
      if (scores.total.home === null || scores.total.away === null) continue;
      const score = formatScore(scores.total);
      const previous = known.current.get(id);
      known.current.set(id, score);
      if (previous && previous !== score) {
        changed.push(`${homeTeam.name} ${score} ${awayTeam.name}`);
      }
    }
    if (changed.length > 0) setText(changed.join(". "));
  }, [matches]);

  return (
    <p role="status" className="sr-only" data-score-announcement>
      {text}
    </p>
  );
}
