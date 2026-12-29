import { Check, Clock3, LockKeyhole, PencilLine, Users } from "lucide-react";
import type { ReactNode } from "react";
import {
  PredictionOutcomeBar,
  type PredictionOutcomeCounts,
} from "@/components/football/PredictionOutcomeBar";
import { TeamCrest } from "@/components/football/TeamCrest";
import { formatKickoffTime, predictionDeadline } from "@/features/matches/model/match-presentation";
import { cn } from "@/lib/utils";
import type { NextGoalScenario } from "../api/prediction-contract";
import type { MatchPreviewSummary } from "../api/published-rounds";
import { predictionCopy } from "../model/prediction-copy";
import {
  draftChanged,
  scoreFromDraft,
  type PredictionDraft,
  type PredictionEntry,
  type PredictionScore,
} from "../model/prediction-score";
import { PredictionScoreboard, type ScoreboardMatch } from "./PredictionScoreboard";
import { PredictionScoreInputs } from "./PredictionScoreInputs";
import { PredictionTeamContext } from "./PredictionTeamContext";
import { NextGoalPreview } from "./NextGoalPreview";

const pointsFormat = new Intl.NumberFormat("pl-PL");

type PredictionCardMatch = ScoreboardMatch & {
  started?: boolean;
  id: string;
  kickoffAt: string | null;
  context: readonly string[];
  statusLabel: string;
  /** Which score the points count, when the shown one does not say it. */
  scoreNote?: string;
  halfTimeScore: PredictionScore | null;
};

export function PredictionCard({
  match,
  editable,
  entry,
  outcomeCounts,
  previewSummary,
  onChange,
  now,
  savedLabel = "Typ zapisany",
  points,
  provisionalPoints,
  nextGoal,
  rejection,
  closedHint,
  actions,
}: {
  match: PredictionCardMatch;
  editable: boolean;
  entry: PredictionEntry;
  outcomeCounts?: PredictionOutcomeCounts;
  previewSummary?: MatchPreviewSummary;
  onChange: (draft: PredictionDraft) => void;
  now?: number;
  savedLabel?: string;
  points?: number | null;
  provisionalPoints?: number;
  nextGoal?: NextGoalScenario;
  rejection?: string;
  closedHint?: string;
  actions?: ReactNode;
}) {
  const dirty = draftChanged(entry.draft, entry.saved);
  const complete = scoreFromDraft(entry.draft) !== null;
  const incomplete = dirty && !complete;
  const status = !editable
    ? predictionCopy.closed
    : dirty
      ? "Niezapisane zmiany"
      : entry.saved
        ? savedLabel
        : predictionCopy.noPick;
  const StatusIcon = !editable ? LockKeyhole : dirty ? PencilLine : entry.saved ? Check : Clock3;
  const time = formatKickoffTime(match.kickoffAt);
  const label = `${match.homeTeam.name} — ${match.awayTeam.name}`;
  const hintId = `${match.id}-hint`;
  const scoreboard = !editable && match.started;
  const awardedPoints =
    provisionalPoints !== undefined ? (
      <span className="prediction-points" data-provisional="true">
        {pointsFormat.format(provisionalPoints)} pkt na żywo
      </span>
    ) : points !== undefined ? (
      <span
        className="prediction-points"
        data-pending={points === null}
        data-negative={points !== null && points < 0}
      >
        {points === null ? "Oczekuje na punkty" : pointsFormat.format(points) + " pkt"}
      </span>
    ) : null;
  const preview = editable ? previewSummary : undefined;

  return (
    <article
      className={cn("prediction-card", !editable && "prediction-locked")}
      data-prediction-match={match.id}
      aria-label={label}
    >
      <div className="prediction-card-content">
        <div className="prediction-meta">
          <div className="prediction-meta-context">
            {match.context.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
          <div className="prediction-meta-timing">
            {match.kickoffAt && <time dateTime={match.kickoffAt}>{time}</time>}
            <span>{match.statusLabel}</span>
            {preview?.lineupsAvailable && (
              <span className="prediction-lineups-ready">
                <Users aria-hidden="true" size={14} /> {predictionCopy.lineupsReady}
              </span>
            )}
          </div>
        </div>
        {scoreboard ? (
          <PredictionScoreboard match={match} saved={entry.saved} points={awardedPoints} />
        ) : (
          <div className="prediction-matchup">
            <div className="prediction-team prediction-home">
              <div className="prediction-team-label">
                <span>{match.homeTeam.name}</span>
                {preview && (
                  <PredictionTeamContext name={match.homeTeam.name} summary={preview.home} />
                )}
              </div>
              <TeamCrest name={match.homeTeam.name} logoUrl={match.homeTeam.logoUrl} />
            </div>
            <div className="prediction-score">
              <span className="prediction-score-label">Twój typ</span>
              {editable ? (
                <PredictionScoreInputs
                  match={match}
                  draft={entry.draft}
                  describedBy={incomplete || rejection ? hintId : undefined}
                  onChange={onChange}
                />
              ) : (
                <strong className="prediction-readonly">
                  {entry.saved ? `${entry.saved.home} : ${entry.saved.away}` : "– : –"}
                </strong>
              )}
              {awardedPoints}
            </div>
            <div className="prediction-team prediction-away">
              <TeamCrest name={match.awayTeam.name} logoUrl={match.awayTeam.logoUrl} />
              <div className="prediction-team-label">
                <span>{match.awayTeam.name}</span>
                {preview && (
                  <PredictionTeamContext name={match.awayTeam.name} summary={preview.away} />
                )}
              </div>
            </div>
          </div>
        )}
        {nextGoal && provisionalPoints !== undefined && (
          <NextGoalPreview
            nextGoal={nextGoal}
            currentPoints={provisionalPoints}
            homeTeam={match.homeTeam.name}
            awayTeam={match.awayTeam.name}
          />
        )}
        {outcomeCounts && (
          <PredictionOutcomeBar
            counts={outcomeCounts}
            label="Jak typowali gracze"
            compact={scoreboard}
            pick={entry.saved}
          />
        )}
        {match.scoreNote && <p className="text-sm">{match.scoreNote}</p>}
        <div className={cn("prediction-card-footer", scoreboard && "prediction-scoreboard-footer")}>
          <div
            className={cn(
              "prediction-feedback",
              scoreboard && !rejection && !closedHint && "sr-only",
            )}
          >
            <span
              className={cn(
                "prediction-state",
                scoreboard && "sr-only",
                dirty && editable && "is-dirty",
                entry.saved && !dirty && editable && "is-saved",
              )}
            >
              <StatusIcon aria-hidden="true" size={15} /> {status}
            </span>
            {rejection ? (
              <span id={hintId} className="prediction-rejection">
                {rejection}
              </span>
            ) : editable ? (
              <span id={hintId}>
                {incomplete
                  ? "Uzupełnij oba pola wyniku."
                  : `${entry.saved || dirty ? "Możesz zmienić typ" : "Typuj"} do ${now === undefined ? time : predictionDeadline(match.kickoffAt, now)}.`}
              </span>
            ) : (
              (closedHint || (!scoreboard && !match.score)) && (
                <span>{closedHint ?? "Wynik jeszcze niedostępny"}</span>
              )
            )}
          </div>
          {!editable && match.score && (!scoreboard || match.halfTimeScore) && (
            <dl className="prediction-results">
              {!scoreboard && (
                <div>
                  <dt>{match.scoreLabel}</dt>
                  <dd>
                    {match.score.home} : {match.score.away}
                  </dd>
                </div>
              )}
              {match.halfTimeScore && (
                <div>
                  <dt>Do przerwy</dt>
                  <dd>
                    {match.halfTimeScore.home} : {match.halfTimeScore.away}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {actions}
        </div>
      </div>
    </article>
  );
}
