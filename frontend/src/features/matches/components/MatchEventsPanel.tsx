import { useId, useRef } from "react";
import {
  ArrowLeftRight,
  CircleDot,
  CircleHelp,
  CircleOff,
  ListOrdered,
  RectangleVertical,
  Video,
  type LucideIcon,
} from "lucide-react";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import {
  fetchMatchEvents,
  MatchEventKind,
  MatchEventSide,
  type MatchEvent,
} from "../api/match-events";
import type { FootballMatch } from "../api/season-matches";
import { MatchDetailStatus, useMatchDetail } from "../api/use-match-detail";
import { MatchDetailCaptureTime, MatchDetailError } from "./MatchDetailFeedback";

const appearance = {
  [MatchEventKind.Goal]: { label: "Gol", icon: CircleDot, tone: "accent" },
  [MatchEventKind.OwnGoal]: { label: "Gol samobójczy", icon: CircleDot, tone: "accent" },
  [MatchEventKind.PenaltyGoal]: { label: "Gol z rzutu karnego", icon: CircleDot, tone: "accent" },
  [MatchEventKind.MissedPenalty]: {
    label: "Niewykorzystany rzut karny",
    icon: CircleOff,
    tone: "muted",
  },
  [MatchEventKind.YellowCard]: { label: "Żółta kartka", icon: RectangleVertical, tone: "warning" },
  [MatchEventKind.SecondYellowCard]: {
    label: "Druga żółta kartka",
    icon: RectangleVertical,
    tone: "warning",
  },
  [MatchEventKind.RedCard]: { label: "Czerwona kartka", icon: RectangleVertical, tone: "danger" },
  [MatchEventKind.Substitution]: { label: "Zmiana", icon: ArrowLeftRight, tone: "muted" },
  [MatchEventKind.Var]: { label: "Wideoweryfikacja (VAR)", icon: Video, tone: "muted" },
  [MatchEventKind.GoalCancelled]: { label: "Nieuznany gol (VAR)", icon: Video, tone: "muted" },
  [MatchEventKind.PenaltyConfirmed]: {
    label: "Rzut karny potwierdzony (VAR)",
    icon: Video,
    tone: "muted",
  },
  [MatchEventKind.PenaltyCancelled]: {
    label: "Rzut karny anulowany (VAR)",
    icon: Video,
    tone: "muted",
  },
  [MatchEventKind.Unknown]: { label: "Inne zdarzenie", icon: CircleHelp, tone: "muted" },
} as const satisfies Record<
  MatchEventKind,
  { label: string; icon: LucideIcon; tone: "accent" | "warning" | "danger" | "muted" }
>;

function EventPlayers({ event }: { event: MatchEvent }) {
  const { kind, playerName, playerPhotoUrl, relatedPlayerName, relatedPlayerPhotoUrl } = event;

  if (kind === MatchEventKind.Substitution) {
    return (
      <dl className="match-event-substitution">
        <div>
          <dt>Schodzi</dt>
          <dd className="match-event-player">
            {playerName && (
              <PlayerPhoto url={playerPhotoUrl} className="match-detail-player-photo" />
            )}
            <span>{playerName ?? "Brak danych"}</span>
          </dd>
        </div>
        <div>
          <dt>Wchodzi</dt>
          <dd className="match-event-player">
            {relatedPlayerName && (
              <PlayerPhoto url={relatedPlayerPhotoUrl} className="match-detail-player-photo" />
            )}
            <span>{relatedPlayerName ?? "Brak danych"}</span>
          </dd>
        </div>
      </dl>
    );
  }

  const hasAssist =
    relatedPlayerName && (kind === MatchEventKind.Goal || kind === MatchEventKind.PenaltyGoal);
  const isIndividual =
    kind === MatchEventKind.Goal ||
    kind === MatchEventKind.OwnGoal ||
    kind === MatchEventKind.PenaltyGoal ||
    kind === MatchEventKind.MissedPenalty ||
    kind === MatchEventKind.YellowCard ||
    kind === MatchEventKind.SecondYellowCard ||
    kind === MatchEventKind.RedCard;

  return (
    <>
      {playerName && (
        <p className="match-event-player">
          <PlayerPhoto url={playerPhotoUrl} className="match-detail-player-photo" />
          <span>{playerName}</span>
        </p>
      )}
      {!playerName && isIndividual && <p>Brak danych o zawodniku</p>}
      {hasAssist && (
        <p className="match-event-assist">
          <PlayerPhoto url={relatedPlayerPhotoUrl} className="match-detail-player-photo" />
          <span>Asysta · {relatedPlayerName}</span>
        </p>
      )}
    </>
  );
}

function MatchEventRow({ event, match }: { event: MatchEvent; match: FootballMatch }) {
  const { label, icon: Icon, tone } = appearance[event.kind];
  const addedTime = event.addedTime ?? 0;
  const team =
    event.side === MatchEventSide.Home
      ? match.homeTeam.name
      : event.side === MatchEventSide.Away
        ? match.awayTeam.name
        : null;

  return (
    <li className="match-event">
      <span className="match-event-minute">
        <span aria-hidden="true">
          {event.minute}
          {addedTime > 0 ? `+${addedTime}` : ""}′
        </span>
        <span className="sr-only">
          {event.minute < 0
            ? `${Math.abs(event.minute)} min przed meczem`
            : `Minuta ${event.minute}`}
          {addedTime > 0 ? ` plus ${addedTime}` : ""}
        </span>
      </span>
      <div className="match-event-card" data-tone={tone}>
        <span className="match-event-icon" aria-hidden="true">
          <Icon size={16} />
        </span>
        <div className="match-event-text">
          <strong>{label}</strong>
          {event.minute < 0 && <p>Przed rozpoczęciem meczu</p>}
          <EventPlayers event={event} />
          {team && (
            <p className="match-event-team" data-side={event.side}>
              {team}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

export function MatchEventsPanel({ match }: { match: FootballMatch }) {
  const headingId = useId();
  const panel = useRef<HTMLElement>(null);
  const { id: matchId } = match;

  const { state, reload } = useMatchDetail(matchId, fetchMatchEvents, match.kickoffAt);

  function retry() {
    panel.current?.focus({ preventScroll: true });
    reload();
  }

  return (
    <section className="match-events" aria-labelledby={headingId} ref={panel} tabIndex={-1}>
      <h3 className="match-panel-title" id={headingId}>
        <ListOrdered size={20} aria-hidden="true" /> Przebieg meczu
      </h3>
      {state.status === MatchDetailStatus.Loading && (
        <p className="match-panel-message" role="status">
          Wczytuję zdarzenia…
        </p>
      )}
      {state.status === MatchDetailStatus.Unavailable && (
        <p className="match-panel-message">Dane o przebiegu meczu są niedostępne.</p>
      )}
      {state.status === MatchDetailStatus.Error && (
        <MatchDetailError message="Nie udało się wczytać przebiegu meczu." retry={retry} />
      )}
      {state.status === MatchDetailStatus.Ready && (
        <>
          {state.data.events.length > 0 ? (
            <ol className="match-events-list" role="list">
              {state.data.events.map((event, position) => (
                <MatchEventRow event={event} match={match} key={position} />
              ))}
            </ol>
          ) : (
            <p className="match-panel-message">Brak zdarzeń w zapisanych danych.</p>
          )}
          <MatchDetailCaptureTime capturedAt={state.data.capturedAt} />
        </>
      )}
    </section>
  );
}
