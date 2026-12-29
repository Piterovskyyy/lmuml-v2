import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDetailsDialog } from "@/features/matches/components/MatchDetailsDialog";
import {
  DISPLAY_TIME_ZONE,
  formatKickoffTime,
  primaryScore,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { isLiveMatch } from "../model/home-stage";
import "./home-fixture-row.css";

const matchDate = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

export function HomeTeam({ team }: { team: FootballMatch["homeTeam"] }) {
  return (
    <span className="home-club">
      <TeamCrest name={team.name} logoUrl={team.logoUrl} />
      <span>{team.name}</span>
    </span>
  );
}

export function matchClock(match: FootballMatch) {
  const { state, elapsedMinutes } = match.status;
  return state === MatchState.Live && elapsedMinutes !== null
    ? `${elapsedMinutes}. min`
    : statusLabel(match);
}

export function HomeFixtureRow({
  match,
  seasonCode,
  note,
  shownAt,
  onOpenMatchChange,
}: {
  match: FootballMatch;
  seasonCode: string;
  note?: ReactNode;
  /** The time of the shown result when it is delayed. */
  shownAt?: string;
  onOpenMatchChange: (match: FootballMatch | null) => void;
}) {
  const live = isLiveMatch(match);
  const score = primaryScore(match);
  const scheduled = match.status.state === MatchState.Scheduled && match.kickoffAt;
  const team = (side: "home" | "away") => (
    <span className="home-fixture-team">
      <HomeTeam team={side === "home" ? match.homeTeam : match.awayTeam} />
      {score[side] !== null && <strong>{score[side]}</strong>}
    </span>
  );

  return (
    <MatchDetailsDialog
      match={match}
      seasonCode={seasonCode}
      shownAt={shownAt}
      onOpenMatchChange={onOpenMatchChange}
    >
      <button type="button" className="home-fixture-row">
        <span className="home-fixture-time" data-live={live}>
          {scheduled ? (
            <time dateTime={scheduled}>
              <strong>{formatKickoffTime(scheduled)}</strong>
              <span>{matchDate.format(new Date(scheduled))}</span>
            </time>
          ) : (
            matchClock(match)
          )}
        </span>
        <span className="home-fixture-teams">
          {team("home")}
          {team("away")}
          {note && <span className="home-fixture-note">{note}</span>}
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </MatchDetailsDialog>
  );
}
