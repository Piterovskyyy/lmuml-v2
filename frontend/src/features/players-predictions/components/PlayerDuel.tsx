import { Scale, TrendingUp, X } from "lucide-react";
import { useId, useRef } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { SearchSelect } from "@/components/ui/search-select";
import { commonCopy } from "@/lib/common-copy";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import {
  formatScore,
  primaryScore,
  primaryScoreLabel,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import type { PlayersPredictions, SharedPrediction } from "../api/players-predictions";
import {
  buildPlayerDuel,
  type DuelPlayer,
  type DuelPlayerIdentity,
  type PlayerDuel as Duel,
  type PlayerDuelRow,
  type PlayerDuelTotals,
} from "../model/player-duel";
import "./player-duel.css";

const duelCopy = {
  firstPlayer: "Pierwszy gracz",
  secondPlayer: "Drugi gracz",
  addPlayer: "Dodaj gracza",
  selectedPlayers: "Wybrani gracze",
  selectPlayer: "Wybierz gracza",
  everyoneSelected: "Wszyscy gracze dodani",
  result: "Wynik pojedynku",
  groupResult: "Wyniki porównania",
  settledPoints: "Punkty po rozliczeniu",
  livePoints: "Punkty na żywo",
  noSettledPoints: "Wynik po rozliczeniu typów",
  tied: "Remis",
  tiedLeaders: "Remis na prowadzeniu",
  biggestSwing: "Największa przewaga w meczu",
  biggestSpread: "Największa różnica w meczu",
  matches: "Porównanie typów",
  pick: "Typ",
  pending: "Oczekuje na rozliczenie",
  noOpponents: "Pojedynek będzie dostępny, gdy w tej rundzie pojawią się typy dwóch graczy.",
  noRevealedPicks: "Typy tych graczy pojawią się po rozpoczęciu wytypowanych meczów.",
} as const;

const pointsFormat = new Intl.NumberFormat("pl-PL");
const playerListFormat = new Intl.ListFormat("pl-PL");
const minimumPlayers = 2;

function formatPoints(points: number) {
  return `${pointsFormat.format(points)} pkt`;
}

function playerName(player: DuelPlayerIdentity) {
  return player.isCurrentPlayer ? `${player.displayName} (Ty)` : player.displayName;
}

function playerOption(player: DuelPlayerIdentity) {
  return { value: player.id, label: playerName(player) };
}

function resolvePlayerSelection(players: readonly DuelPlayer[], requestedIds: readonly string[]) {
  const playersById = new Map(players.map((player) => [player.id, player]));
  const selection = requestedIds.flatMap((id) => {
    const player = playersById.get(id);
    return player ? [player] : [];
  });
  while (selection.length < minimumPlayers) {
    const remaining = players.filter((player) => !selection.includes(player));
    const preferred =
      selection.length === 0 ? remaining.find((player) => player.isCurrentPlayer) : undefined;
    const next =
      preferred ?? remaining.find((player) => player.predictions.length > 0) ?? remaining[0];
    if (!next) break;
    selection.push(next);
  }
  return selection;
}

function DuelPlayerControls({
  players,
  selectedPlayers,
  onChange,
}: {
  players: readonly DuelPlayer[];
  selectedPlayers: readonly DuelPlayer[];
  onChange: (playerIds: string[]) => void;
}) {
  const id = useId();
  const slotToFocus = useRef<number | null>(null);
  const selectedIds = selectedPlayers.map((player) => player.id);
  const selectedIdSet = new Set(selectedIds);
  const availablePlayers = players.filter((player) => !selectedIdSet.has(player.id));
  const canRemove = selectedPlayers.length > minimumPlayers;

  function focusPlayerControl(element: HTMLElement | null, index: number) {
    if (element && slotToFocus.current === index) {
      slotToFocus.current = null;
      element.focus();
    }
  }

  return (
    <div className="duel-selectors">
      {canRemove ? (
        <ul className="duel-selected-players" aria-label={duelCopy.selectedPlayers}>
          {selectedPlayers.map((player, index) => (
            <li key={player.id}>
              <span>{playerName(player)}</span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Usuń z porównania ${player.displayName}`}
                ref={(element) => focusPlayerControl(element, index)}
                onClick={() => {
                  slotToFocus.current = Math.min(index, selectedIds.length - 2);
                  onChange(selectedIds.filter((playerId) => playerId !== player.id));
                }}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        selectedPlayers.map((player, index) => (
          <div key={index} className="duel-select">
            <label htmlFor={`${id}-${index}`}>
              {index === 0 ? duelCopy.firstPlayer : duelCopy.secondPlayer}
            </label>
            <SearchSelect
              id={`${id}-${index}`}
              ref={(element) => focusPlayerControl(element, index)}
              value={player.id}
              searchLabel={commonCopy.playerSearchLabel}
              options={players
                .filter((option) => option.id === player.id || !selectedIdSet.has(option.id))
                .map(playerOption)}
              onChange={(newId) => {
                if (selectedIdSet.has(newId)) return;
                const next = [...selectedIds];
                next[index] = newId;
                onChange(next);
              }}
            />
          </div>
        ))
      )}
      {(availablePlayers.length > 0 || canRemove) && (
        <div className="duel-select duel-add-player">
          <label htmlFor={`${id}-add`}>{duelCopy.addPlayer}</label>
          <SearchSelect
            id={`${id}-add`}
            value=""
            disabled={availablePlayers.length === 0}
            searchLabel={commonCopy.playerSearchLabel}
            options={availablePlayers.map(playerOption)}
            placeholder={
              availablePlayers.length ? duelCopy.selectPlayer : duelCopy.everyoneSelected
            }
            onChange={(addedId) => {
              if (availablePlayers.length === 1) slotToFocus.current = selectedIds.length;
              onChange([...selectedIds, addedId]);
            }}
          />
        </div>
      )}
    </div>
  );
}

function DuelPlayerScore({
  player,
  score,
  hasSettledScores,
  hasLiveScores,
}: {
  player: DuelPlayerIdentity;
  score: PlayerDuelTotals;
  hasSettledScores: boolean;
  hasLiveScores: boolean;
}) {
  return (
    <div className="duel-player-score">
      <p className="duel-player-name">{playerName(player)}</p>
      <dl>
        <div>
          <dt>{duelCopy.settledPoints}</dt>
          <dd className="duel-score-value" data-negative={score.settledPoints < 0}>
            {hasSettledScores ? formatPoints(score.settledPoints) : "—"}
          </dd>
        </div>
        {hasLiveScores && (
          <div className="duel-live-score">
            <dt>{duelCopy.livePoints}</dt>
            <dd>{score.liveCount > 0 ? formatPoints(score.livePoints) : "—"}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function DuelScoreboard({ duel }: { duel: Duel }) {
  const hasSettledScores = duel.scores.some(({ settledCount }) => settledCount > 0);
  const hasLiveScores = duel.scores.some(({ liveCount }) => liveCount > 0);
  const rankedScores = [...duel.scores].sort((a, b) => b.settledPoints - a.settledPoints);
  const [first, second] = rankedScores;
  const lead = first.settledPoints - second.settledPoints;
  const leaders = rankedScores.filter(({ settledPoints }) => settledPoints === first.settledPoints);
  const isGroup = duel.scores.length > minimumPlayers;
  const swing = duel.biggestSwing;
  const swingDifference = swing?.settledSpread ?? 0;
  const [firstPick, secondPick] = swing?.picks ?? [];
  const swingLeader =
    (firstPick?.prediction?.points ?? 0) > (secondPick?.prediction?.points ?? 0)
      ? firstPick?.player.displayName
      : secondPick?.player.displayName;
  const leaderSummary = (
    <p className="duel-lead" role="status">
      <Scale size={18} aria-hidden="true" />
      {!hasSettledScores && <span>{duelCopy.noSettledPoints}</span>}
      {hasSettledScores && lead > 0 && (
        <>
          <strong>Prowadzi {first.player.displayName}</strong> <span>o {formatPoints(lead)}</span>
        </>
      )}
      {hasSettledScores && lead === 0 && (
        <>
          <strong>
            {leaders.length === rankedScores.length ? duelCopy.tied : duelCopy.tiedLeaders}
          </strong>{" "}
          {leaders.length < rankedScores.length && (
            <span>{playerListFormat.format(leaders.map(({ player }) => player.displayName))}</span>
          )}
        </>
      )}
    </p>
  );

  return (
    <div className="duel-scoreboard">
      <h2 className="duel-section-heading">{isGroup ? duelCopy.groupResult : duelCopy.result}</h2>
      <div className="duel-scoreboard-grid">
        {duel.scores.map((score) => (
          <DuelPlayerScore
            key={score.player.id}
            player={score.player}
            score={score}
            hasSettledScores={hasSettledScores}
            hasLiveScores={hasLiveScores}
          />
        ))}
        {!isGroup && leaderSummary}
      </div>
      {isGroup && leaderSummary}
      {swing && (
        <div className="duel-biggest-swing">
          <TrendingUp aria-hidden="true" size={20} />
          <div>
            <p>{isGroup ? duelCopy.biggestSpread : duelCopy.biggestSwing}</p>
            <strong>
              {swing.match.homeTeam.name} — {swing.match.awayTeam.name}
            </strong>
          </div>
          <span>
            {isGroup
              ? `${formatPoints(swingDifference)} między skrajnymi wynikami`
              : `${swingLeader} · ${formatPoints(swingDifference)} więcej`}
          </span>
        </div>
      )}
    </div>
  );
}

function DuelPick({
  player,
  pick,
  livePoints,
}: {
  player: DuelPlayerIdentity;
  pick: SharedPrediction | undefined;
  livePoints: number | undefined;
}) {
  const points = pick?.points ?? livePoints;
  return (
    <dl className="duel-pick">
      <dt>{player.displayName}</dt>
      {pick ? (
        <dd>
          <span>
            {duelCopy.pick} {formatScore({ home: pick.homeGoals, away: pick.awayGoals })}
          </span>
          {points === undefined ? (
            <span>{duelCopy.pending}</span>
          ) : (
            <strong data-negative={points < 0}>
              {formatPoints(points)}
              {livePoints !== undefined && <span> na żywo</span>}
            </strong>
          )}
        </dd>
      ) : (
        <dd>{predictionCopy.noPick}</dd>
      )}
    </dl>
  );
}

function DuelMatch({ row, standout }: { row: PlayerDuelRow; standout: boolean }) {
  const { match } = row;
  const { homeTeam, awayTeam } = match;
  return (
    <li className="duel-match" data-standout={standout}>
      <div className="duel-match-result">
        <h3 className="duel-match-teams" aria-label={`${homeTeam.name} — ${awayTeam.name}`}>
          <span>
            <TeamCrest name={homeTeam.name} logoUrl={homeTeam.logoUrl} />
            {homeTeam.name}
          </span>
          <span>
            <TeamCrest name={awayTeam.name} logoUrl={awayTeam.logoUrl} />
            {awayTeam.name}
          </span>
        </h3>
        <dl className="duel-match-score">
          <dt>{primaryScoreLabel(match)}</dt>
          <dd>{formatScore(primaryScore(match))}</dd>
        </dl>
        <p className="duel-match-state">{statusLabel(match)}</p>
      </div>
      <div className="duel-match-picks">
        {row.picks.map(({ player, prediction, provisionalPoints }) => (
          <DuelPick
            key={player.id}
            player={player}
            pick={prediction}
            livePoints={provisionalPoints}
          />
        ))}
      </div>
    </li>
  );
}

export function PlayerDuel({
  matches,
  data,
  playerIds,
  onPlayersChange,
}: {
  matches: readonly FootballMatch[];
  data: PlayersPredictions;
  playerIds: readonly string[];
  onPlayersChange: (playerIds: string[]) => void;
}) {
  const matchesHeadingId = useId();
  const selectedPlayers = resolvePlayerSelection(data.players, playerIds);
  const missingPlayer = playerIds.some((id) => !selectedPlayers.some((player) => player.id === id));

  if (selectedPlayers.length < minimumPlayers) {
    return <p className="shared-predictions-message">{duelCopy.noOpponents}</p>;
  }

  const duel = buildPlayerDuel(matches, data, selectedPlayers);
  return (
    <div className="player-duel" data-group={selectedPlayers.length > minimumPlayers}>
      {missingPlayer && (
        <p role="status" className="shared-predictions-message">
          Część wybranych graczy nie ma typów w tej rundzie. Sprawdź skład porównania.
        </p>
      )}
      <DuelPlayerControls
        players={data.players}
        selectedPlayers={selectedPlayers}
        onChange={onPlayersChange}
      />
      {duel.rows.length === 0 ? (
        <p className="shared-predictions-message">{duelCopy.noRevealedPicks}</p>
      ) : (
        <>
          <DuelScoreboard duel={duel} />
          <section aria-labelledby={matchesHeadingId}>
            <h2 className="duel-section-heading" id={matchesHeadingId}>
              {duelCopy.matches}
            </h2>
            <ul className="duel-matches">
              {duel.rows.map((row) => (
                <DuelMatch key={row.match.id} row={row} standout={row === duel.biggestSwing} />
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
