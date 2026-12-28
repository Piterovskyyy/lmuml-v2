import { useId, useRef } from "react";
import { ChevronDown } from "lucide-react";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import { TeamCrest } from "@/components/football/TeamCrest";
import { fetchMatchLineups, type LineupPlayer, type MatchLineups } from "../api/match-lineups";
import type { FootballMatch } from "../api/season-matches";
import { MatchDetailStatus, useMatchDetail } from "../api/use-match-detail";
import { MatchDetailCaptureTime, MatchDetailError } from "./MatchDetailFeedback";
import { matchPlayerPositionLabels } from "../model/match-player-position";
import { LineupPlayerHighlights } from "./LineupPlayerHighlights";
import { LineupPlayerPortrait } from "./LineupPlayerPortrait";
import { MatchLineupPitch } from "./MatchLineupPitch";
import "./match-lineups.css";

function PlayerRow({ player }: { player: LineupPlayer }) {
  const positionLabel = matchPlayerPositionLabels[player.position];
  return (
    <li>
      <LineupPlayerPortrait photoUrl={player.photoUrl} number={player.number} />
      <div className="lineup-player-text">
        <span className="lineup-player-name">{player.name}</span>
        {positionLabel && <span className="lineup-player-position">{positionLabel}</span>}
        <LineupPlayerHighlights player={player} />
      </div>
    </li>
  );
}

function TeamSummary({
  team,
  lineup,
  side,
}: {
  team: FootballMatch["homeTeam"];
  lineup: MatchLineups["home"];
  side: "home" | "away";
}) {
  return (
    <section className="lineup-summary" data-side={side} aria-label={team.name}>
      <h4>
        <TeamCrest name={team.name} logoUrl={team.logoUrl} />
        {team.name}
      </h4>
      {(lineup.formation || lineup.coachName) && (
        <dl>
          {lineup.formation && (
            <div>
              <dt>Ustawienie</dt>
              <dd>{lineup.formation}</dd>
            </div>
          )}
          {lineup.coachName && (
            <div className="lineup-summary-coach">
              <dt>Trener</dt>
              <dd>
                <PlayerPhoto url={lineup.coachPhotoUrl} className="lineup-player-photo" />
                <span>{lineup.coachName}</span>
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}

function TeamRoster({
  lineup,
  teamName,
  side,
}: {
  lineup: MatchLineups["home"];
  teamName: string;
  side: "home" | "away";
}) {
  const startersId = useId();
  return (
    <div className="lineup-roster" data-side={side}>
      <section className="lineup-starters" aria-labelledby={startersId}>
        <h4 id={startersId}>Pierwszy skład · {teamName}</h4>
        <ul className="lineup-players" role="list">
          {lineup.starters.map((player, index) => (
            <PlayerRow key={index} player={player} />
          ))}
        </ul>
      </section>
      {lineup.substitutes.length > 0 ? (
        <details className="lineup-substitutes">
          <summary>
            <span>Rezerwowi ({lineup.substitutes.length})</span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <ul className="lineup-players" role="list">
            {lineup.substitutes.map((player, index) => (
              <PlayerRow key={index} player={player} />
            ))}
          </ul>
        </details>
      ) : (
        <p className="match-panel-message">Brak danych o rezerwowych.</p>
      )}
    </div>
  );
}

export function MatchLineupsPanel({
  match,
  titleHidden = false,
}: {
  match: FootballMatch;
  titleHidden?: boolean;
}) {
  const headingId = useId();
  const panel = useRef<HTMLElement>(null);
  const { id: matchId, homeTeam, awayTeam } = match;

  const { state, reload } = useMatchDetail(matchId, fetchMatchLineups, match.kickoffAt);

  function retry() {
    panel.current?.focus({ preventScroll: true });
    reload();
  }

  return (
    <section className="match-lineups" aria-labelledby={headingId} ref={panel} tabIndex={-1}>
      <h3 className={titleHidden ? "sr-only" : "match-panel-title"} id={headingId}>
        Składy meczowe
      </h3>
      {state.status === MatchDetailStatus.Loading && (
        <p className="match-panel-message" role="status">
          Wczytuję składy…
        </p>
      )}
      {state.status === MatchDetailStatus.Unavailable && (
        <p className="match-panel-message">Składy tego meczu są niedostępne.</p>
      )}
      {state.status === MatchDetailStatus.Error && (
        <MatchDetailError message="Nie udało się wczytać składów." retry={retry} />
      )}
      {state.status === MatchDetailStatus.Ready && (
        <>
          <div className="lineup-teams">
            <TeamSummary team={homeTeam} lineup={state.data.home} side="home" />
            <TeamSummary team={awayTeam} lineup={state.data.away} side="away" />
          </div>
          <MatchLineupPitch lineups={state.data} match={match} />
          <div className="lineup-rosters">
            <TeamRoster lineup={state.data.home} teamName={homeTeam.name} side="home" />
            <TeamRoster lineup={state.data.away} teamName={awayTeam.name} side="away" />
          </div>
          <MatchDetailCaptureTime capturedAt={state.data.capturedAt} />
        </>
      )}
    </section>
  );
}
