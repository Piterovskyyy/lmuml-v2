import type { ReactNode } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import type { PredictionScore } from "../model/prediction-score";
import "./prediction-scoreboard.css";

type Team = { name: string; logoUrl: string | null };

export type ScoreboardMatch = {
  homeTeam: Team;
  awayTeam: Team;
  score: PredictionScore | null;
  scoreLabel: string;
  /** The preview uses invented matches, so it has no points to show. */
  pointsHidden?: boolean;
};

function TeamName({ team }: { team: Team }) {
  return (
    <div className="prediction-scoreboard-team">
      <TeamCrest name={team.name} logoUrl={team.logoUrl} />
      <span>{team.name}</span>
    </div>
  );
}

export function PredictionScoreboard({
  match,
  saved,
  points,
}: {
  match: ScoreboardMatch;
  saved: PredictionScore | null;
  points: ReactNode;
}) {
  return (
    <div className="prediction-scoreboard">
      <div className="prediction-scoreboard-teams">
        <TeamName team={match.homeTeam} />
        <div className="prediction-scoreboard-result">
          {match.score ? (
            <>
              <span>{match.scoreLabel}</span>
              <strong>
                {match.score.home} : {match.score.away}
              </strong>
            </>
          ) : (
            <span>Wynik jeszcze niedostępny</span>
          )}
        </div>
        <TeamName team={match.awayTeam} />
      </div>
      <dl className="prediction-scoreboard-pick">
        <div>
          <dt>Twój typ</dt>
          <dd>{saved ? saved.home + " : " + saved.away : "Brak typu"}</dd>
        </div>
        {!match.pointsHidden && (
          <div>
            <dt>Punkty</dt>
            <dd>{points ?? "—"}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
