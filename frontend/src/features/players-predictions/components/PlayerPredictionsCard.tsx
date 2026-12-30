import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDaySelect } from "@/features/matches/components/MatchDaySelect";
import { MatchDetailsDialog } from "@/features/matches/components/MatchDetailsDialog";
import { MatchState } from "@/features/matches/model/match-status";
import { useMatchDayFilter } from "@/features/matches/model/use-match-day-filter";
import {
  countedScoreNote,
  formatKickoffTime,
  formatScore,
  groupMatchesByDate,
  primaryScore,
  primaryScoreLabel,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import type { PlayersPredictions, SharedPrediction } from "../api/players-predictions";
import {
  canRevealPrediction,
  isExcludedFromScoring,
} from "@/features/predictions/model/prediction-availability";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";

const pointsFormat = new Intl.NumberFormat("pl-PL");

function SharedPredictionMatch({
  match,
  prediction,
  seasonCode,
  serverNow,
  onOpenMatchChange,
}: {
  match: FootballMatch;
  prediction: SharedPrediction | undefined;
  seasonCode: string;
  serverNow: string;
  onOpenMatchChange: (match: FootballMatch | null) => void;
}) {
  const revealed = canRevealPrediction(match, serverNow);
  const provisionalPoints =
    match.status.state === MatchState.Live || match.status.state === MatchState.Break
      ? prediction?.provisionalPoints
      : undefined;
  const points = prediction?.points ?? provisionalPoints;
  const counted = countedScoreNote(match);
  return (
    <article
      className="shared-prediction-match"
      aria-label={`${match.homeTeam.name} — ${match.awayTeam.name}`}
    >
      <div className="shared-match-heading">
        <span>
          {formatKickoffTime(match.kickoffAt)} · {statusLabel(match)}
        </span>
        <MatchDetailsDialog
          match={match}
          seasonCode={seasonCode}
          onOpenMatchChange={onOpenMatchChange}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Szczegóły: ${match.homeTeam.name} — ${match.awayTeam.name}`}
          >
            <ChevronRight aria-hidden="true" size={17} />
          </Button>
        </MatchDetailsDialog>
      </div>
      <div className="shared-match-teams">
        <div>
          <TeamCrest name={match.homeTeam.name} logoUrl={match.homeTeam.logoUrl} />
          <span>{match.homeTeam.name}</span>
        </div>
        <div>
          <TeamCrest name={match.awayTeam.name} logoUrl={match.awayTeam.logoUrl} />
          <span>{match.awayTeam.name}</span>
        </div>
      </div>
      {revealed && (
        <dl className="shared-match-scores">
          <div>
            <dt>{primaryScoreLabel(match)}</dt>
            <dd>{formatScore(primaryScore(match))}</dd>
          </div>
          <div>
            <dt>Typ gracza</dt>
            <dd>{prediction ? `${prediction.homeGoals} : ${prediction.awayGoals}` : "—"}</dd>
          </div>
          <div>
            <dt>{provisionalPoints === undefined ? "Punkty" : "Punkty na żywo"}</dt>
            <dd data-negative={(prediction?.points ?? provisionalPoints ?? 0) < 0}>
              {points === undefined ? "—" : pointsFormat.format(points)}
            </dd>
          </div>
        </dl>
      )}
      {counted && <p className="shared-match-note">{counted}</p>}
      {isExcludedFromScoring(match) ? (
        <p className="shared-match-note">
          {match.status.state === MatchState.Awarded
            ? predictionCopy.awarded
            : predictionCopy.cancelled}
        </p>
      ) : !prediction ? (
        <p className="shared-match-note">
          {revealed ? predictionCopy.noPick : "Typy dostępne po rozpoczęciu meczu"}
        </p>
      ) : (
        prediction.points === null &&
        provisionalPoints === undefined && (
          <p className="shared-match-note">Oczekuje na rozliczenie</p>
        )
      )}
    </article>
  );
}

export function PlayerPredictionsCard({
  player,
  matches,
  seasonCode,
  serverNow,
  expanded,
  detailsId,
  onToggle,
}: {
  player: PlayersPredictions["players"][number];
  matches: readonly FootballMatch[];
  seasonCode: string;
  serverNow: string;
  expanded: boolean;
  detailsId: string;
  onToggle: () => void;
}) {
  const points = player.predictions.reduce(
    (total, prediction) => total + (prediction.points ?? 0),
    0,
  );
  const settledCount = player.predictions.filter((prediction) => prediction.points !== null).length;
  const predictions = new Map(
    player.predictions.map((prediction) => [prediction.matchId, prediction]),
  );
  const [openedMatch, setOpenedMatch] = useState<FootballMatch | null>(null);
  const groups = useMemo(
    () => (expanded ? groupMatchesByDate(matches, openedMatch) : []),
    [expanded, matches, openedMatch],
  );
  const { day, selectDay, visibleDays } = useMatchDayFilter(groups);
  return (
    <section className="shared-player-card">
      <h2>
        <button
          type="button"
          className="shared-player-toggle"
          aria-expanded={expanded}
          aria-controls={expanded ? detailsId : undefined}
          onClick={(event) => {
            const trigger = event.currentTarget;
            onToggle();
            if (!expanded) {
              requestAnimationFrame(() => {
                if (trigger.isConnected) trigger.scrollIntoView?.({ block: "nearest" });
              });
            }
          }}
        >
          <span>
            <span className="shared-player-name">{player.displayName}</span>
            {player.isCurrentPlayer && <span className="shared-player-self">Ty</span>}
            <span className="shared-player-summary">
              Ujawnione typy: {player.predictions.length} · Rozliczone: {settledCount}
            </span>
          </span>
          <strong className="shared-player-points" data-negative={points < 0}>
            {settledCount > 0 ? `${pointsFormat.format(points)} pkt` : "—"}
          </strong>
          <ChevronDown aria-hidden="true" size={19} className="shared-player-chevron" />
        </button>
      </h2>
      {expanded && (
        <div id={detailsId} className="shared-player-details">
          <MatchDaySelect
            className="match-day-select-separated"
            groups={groups}
            value={day}
            onChange={selectDay}
          />
          {visibleDays.map((day) => (
            <section className="shared-predictions-day" key={day.key}>
              <h3>{day.label}</h3>
              <div className="shared-predictions-grid">
                {day.matches.map((match) => (
                  <SharedPredictionMatch
                    key={match.id}
                    match={match}
                    seasonCode={seasonCode}
                    prediction={
                      canRevealPrediction(match, serverNow) ? predictions.get(match.id) : undefined
                    }
                    serverNow={serverNow}
                    onOpenMatchChange={setOpenedMatch}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
