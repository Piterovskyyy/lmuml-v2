import { useId, useRef, useState } from "react";
import { ChevronDown, Users } from "lucide-react";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import { Input } from "@/components/ui/input";
import { fetchMatchPlayerStatistics, type PlayerStatistics } from "../api/match-player-statistics";
import type { FootballMatch } from "../api/season-matches";
import { matchStatisticsLabels } from "../model/match-statistics-labels";
import { MatchDetailStatus, useMatchDetail } from "../api/use-match-detail";
import { MatchDetailCaptureTime, MatchDetailError, MatchStatValue } from "./MatchDetailFeedback";
import { normalizedSearch } from "@/lib/normalize-search";
import { matchPlayerPositionLabels } from "../model/match-player-position";
import { MatchTeamSelector } from "./MatchTeamSelector";
import "./match-player-statistics.css";

const metrics = [
  { key: "goals", label: "Bramki" },
  { key: "assists", label: "Asysty" },
  { key: "shotsTotal", label: matchStatisticsLabels.shotsTotal },
  { key: "shotsOnTarget", label: matchStatisticsLabels.shotsOnTarget },
  { key: "passesTotal", label: "Podania" },
  { key: "keyPasses", label: "Kluczowe podania" },
  { key: "tackles", label: "Odbiory" },
  { key: "saves", label: matchStatisticsLabels.saves },
] as const satisfies readonly { key: keyof PlayerStatistics; label: string }[];

function PlayerStatisticsCard({ player, group }: { player: PlayerStatistics; group: string }) {
  const position = matchPlayerPositionLabels[player.position];
  const description = [player.number !== null && `Nr ${player.number}`, position]
    .filter(Boolean)
    .join(" · ");

  return (
    <details className="match-player-stat-card" name={group}>
      <summary>
        <PlayerPhoto url={player.photoUrl} className="match-detail-player-photo" />
        <span className="match-player-stat-identity">
          <strong>{player.name}</strong>
          {description && <span>{description}</span>}
        </span>
        <span className="match-player-stat-highlights">
          <span>
            <span className="sr-only">Czas gry: </span>
            <MatchStatValue value={player.minutes} suffix=" min" />
          </span>
          <span className="match-player-stat-rating">
            Ocena <MatchStatValue value={player.rating} />
          </span>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <dl className="match-player-stat-metrics">
        {metrics.map(({ key, label }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <MatchStatValue value={player[key]} />
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function PlayerStatisticsList({ players }: { players: readonly PlayerStatistics[] }) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const filter = normalizedSearch(query.trim());
  const visiblePlayers = players
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => {
      const hasStatistics =
        player.minutes !== null ||
        player.rating !== null ||
        metrics.some(({ key }) => player[key] !== null);
      return hasStatistics && normalizedSearch(player.name).includes(filter);
    });

  return (
    <>
      <div className="match-player-stat-search">
        <label htmlFor={searchId}>Szukaj zawodnika</label>
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <p className="match-panel-message">Oceny w skali od 0 do 10.</p>
      {visiblePlayers.length > 0 ? (
        <ul className="match-player-stat-list" role="list">
          {visiblePlayers.map(({ player, index }) => (
            <li key={index}>
              <PlayerStatisticsCard player={player} group={searchId} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="match-panel-message" role="status">
          {filter
            ? "Nie znaleziono zawodnika ze statystykami w tej drużynie."
            : "Brak zapisanych statystyk dla zawodników tej drużyny."}
        </p>
      )}
    </>
  );
}

export function MatchPlayerStatisticsPanel({ match }: { match: FootballMatch }) {
  const [side, setSide] = useState<"home" | "away">("home");
  const headingId = useId();
  const panel = useRef<HTMLElement>(null);
  const { id: matchId } = match;

  const { state, reload } = useMatchDetail(matchId, fetchMatchPlayerStatistics, match.kickoffAt);

  function retry() {
    panel.current?.focus({ preventScroll: true });
    reload();
  }

  return (
    <section
      className="match-player-statistics"
      aria-labelledby={headingId}
      ref={panel}
      tabIndex={-1}
    >
      <h3 className="match-panel-title" id={headingId}>
        <Users size={20} aria-hidden="true" /> Statystyki zawodników
      </h3>
      {state.status === MatchDetailStatus.Loading && (
        <p className="match-panel-message" role="status">
          Wczytuję statystyki zawodników…
        </p>
      )}
      {state.status === MatchDetailStatus.Unavailable && (
        <p className="match-panel-message">Brak zapisanych statystyk zawodników do tego meczu.</p>
      )}
      {state.status === MatchDetailStatus.Error && (
        <MatchDetailError message="Nie udało się wczytać statystyk zawodników." retry={retry} />
      )}
      {state.status === MatchDetailStatus.Ready && (
        <>
          <MatchTeamSelector match={match} side={side} onChange={setSide} />
          <PlayerStatisticsList key={side} players={state.data[side]} />
          <MatchDetailCaptureTime capturedAt={state.data.capturedAt} />
        </>
      )}
    </section>
  );
}
