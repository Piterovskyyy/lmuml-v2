import { LockKeyhole } from "lucide-react";
import { useId } from "react";
import {
  PredictionOutcomeBar,
  type PredictionOutcomeCounts,
} from "@/components/football/PredictionOutcomeBar";
import { TeamCrest } from "@/components/football/TeamCrest";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDaySelect } from "@/features/matches/components/MatchDaySelect";
import {
  formatKickoffTime,
  groupMatchesByDate,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { useMatchDayFilter } from "@/features/matches/model/use-match-day-filter";
import type { PlayersPredictions } from "../api/players-predictions";
import { canRevealPrediction } from "@/features/predictions/model/prediction-availability";
import "./match-prediction-distributions.css";

function countRevealedOutcomes(matches: readonly FootballMatch[], data: PlayersPredictions) {
  const byMatch = new Map<string, PredictionOutcomeCounts>();
  for (const match of matches) {
    if (canRevealPrediction(match, data.serverNow)) {
      byMatch.set(match.id, { home: 0, draw: 0, away: 0 });
    }
  }
  for (const player of data.players) {
    for (const prediction of player.predictions) {
      const counts = byMatch.get(prediction.matchId);
      if (!counts) continue;
      const { homeGoals, awayGoals } = prediction;
      if (homeGoals > awayGoals) counts.home += 1;
      else if (homeGoals < awayGoals) counts.away += 1;
      else counts.draw += 1;
    }
  }
  return byMatch;
}

function hiddenMessage(match: FootballMatch) {
  if (match.status.state === MatchState.Cancelled || match.status.state === MatchState.Unknown) {
    return "Rozkład typów jest niedostępny dla tego meczu.";
  }
  return "Typy dostępne po rozpoczęciu meczu";
}

function MatchPredictionDistribution({
  match,
  counts,
}: {
  match: FootballMatch;
  counts: PredictionOutcomeCounts | undefined;
}) {
  const { homeTeam, awayTeam } = match;
  const total = counts ? counts.home + counts.draw + counts.away : 0;
  return (
    <article className="match-distribution-card" aria-label={`${homeTeam.name} — ${awayTeam.name}`}>
      <p className="match-distribution-meta">
        {formatKickoffTime(match.kickoffAt)} <span aria-hidden="true">·</span> {statusLabel(match)}
      </p>
      <div className="match-distribution-teams">
        <div className="match-distribution-team">
          <TeamCrest name={homeTeam.name} logoUrl={homeTeam.logoUrl} />
          <span>{homeTeam.name}</span>
        </div>
        <span className="match-distribution-versus" aria-hidden="true">
          —
        </span>
        <div className="match-distribution-team">
          <TeamCrest name={awayTeam.name} logoUrl={awayTeam.logoUrl} />
          <span>{awayTeam.name}</span>
        </div>
      </div>
      {counts && total > 0 ? (
        <PredictionOutcomeBar counts={counts} />
      ) : (
        <p className="match-distribution-state">
          {!counts && <LockKeyhole size={16} aria-hidden="true" />}
          {counts ? "Brak ujawnionych typów na ten mecz." : hiddenMessage(match)}
        </p>
      )}
    </article>
  );
}

export function MatchPredictionDistributions({
  matches,
  data,
}: {
  matches: readonly FootballMatch[];
  data: PlayersPredictions;
}) {
  const headingId = useId();
  const groups = groupMatchesByDate(matches);
  const { day, selectDay, visibleDays } = useMatchDayFilter(groups);
  const byMatch = countRevealedOutcomes(matches, data);
  return (
    <section className="match-distributions" aria-labelledby={headingId}>
      <h2 id={headingId}>Rozkład typów</h2>
      {matches.length === 0 && (
        <p className="match-distribution-card">W tej rundzie nie ma jeszcze meczów.</p>
      )}
      <MatchDaySelect groups={groups} value={day} onChange={selectDay} />
      {visibleDays.map(({ key, label, matches: dayMatches }) => (
        <section className="match-distribution-day" key={key}>
          <h3>{label}</h3>
          <div className="match-distribution-grid">
            {dayMatches.map((match) => (
              <MatchPredictionDistribution
                key={match.id}
                match={match}
                counts={byMatch.get(match.id)}
              />
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}
