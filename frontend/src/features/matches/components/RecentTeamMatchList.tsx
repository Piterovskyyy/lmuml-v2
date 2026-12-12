import { TeamCrest } from "@/components/football/TeamCrest";
import type { RecentTeamMatch } from "../api/recent-team-matches";
import { DISPLAY_TIME_ZONE, formatScore } from "../model/match-presentation";
import { TeamFormMarker } from "./TeamFormResults";
import "./recent-team-match-list.css";

const matchDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeZone: DISPLAY_TIME_ZONE,
});

export function formatRecentMatchScore(match: RecentTeamMatch) {
  const score = formatScore({ home: match.goalsFor, away: match.goalsAgainst });
  if (match.penaltyGoalsFor == null || match.penaltyGoalsAgainst == null) return score;
  const penalties = formatScore({ home: match.penaltyGoalsFor, away: match.penaltyGoalsAgainst });
  return `${score} (karne ${penalties})`;
}

export function RecentTeamMatchList({ matches }: { matches: readonly RecentTeamMatch[] }) {
  return (
    <ol className="recent-team-match-list" role="list">
      {matches.map((match) => (
        <li key={match.fixtureId}>
          <TeamFormMarker result={match.result} />
          <div>
            <div className="recent-team-match-opponent">
              <TeamCrest name={match.opponentName} logoUrl={match.opponentLogoUrl} />
              <span>{match.opponentName}</span>
            </div>
            <small>
              <time dateTime={match.kickoffAt}>{matchDate.format(new Date(match.kickoffAt))}</time>
              {" · "}
              {match.competition}
            </small>
          </div>
          <strong>{formatRecentMatchScore(match)}</strong>
        </li>
      ))}
    </ol>
  );
}
