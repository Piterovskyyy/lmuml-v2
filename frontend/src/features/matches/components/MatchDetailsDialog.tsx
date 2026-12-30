import { lazy, useEffect, useEffectEvent, useRef, type ReactElement } from "react";
import { DeferredContent } from "@/components/DeferredContent";
import { TeamCrest } from "@/components/football/TeamCrest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { focusPageOnClose, useDialogHistory } from "@/lib/use-dialog-history";
import type { FootballMatch } from "../api/season-matches";
import {
  DISPLAY_TIME_ZONE,
  formatKickoffTime,
  formatScore,
  primaryScore,
  statusLabel,
} from "../model/match-presentation";
import { roundLabel } from "../model/round-label";
import { MatchState } from "../model/match-status";
import { ScoreAnnouncement } from "./ScoreAnnouncement";
import "./match-details.css";

const kickoffDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long",
  timeZone: DISPLAY_TIME_ZONE,
});

const MatchDetailsContent = lazy(() => import("./MatchDetailsContent"));

const matchDetailStates = new Set([
  MatchState.Finished,
  MatchState.Live,
  MatchState.Break,
  MatchState.Suspended,
]);

/** The dialog title already names both teams, so the scoreboard repeats them only visually. */
function ScoreboardTeam({ team }: { team: FootballMatch["homeTeam"] }) {
  return (
    <span className="match-scoreboard-team" aria-hidden="true">
      <TeamCrest name={team.name} logoUrl={team.logoUrl} />
      {team.name}
    </span>
  );
}

export function MatchDetailsDialog({
  match,
  children,
  seasonCode,
  shownAt,
  onOpenMatchChange,
  onClose,
  restoreFocus,
}: {
  match: FootballMatch;
  seasonCode?: string;
  /** The time of the shown result when it is delayed. */
  shownAt?: string;
} & (
  | {
      children: ReactElement;
      onOpenMatchChange?: (match: FootballMatch | null) => void;
      onClose?: never;
      restoreFocus?: never;
    }
  | {
      children?: never;
      onOpenMatchChange?: never;
      onClose: () => void;
      restoreFocus: () => void;
    }
)) {
  const { open: triggeredOpen, changeOpen, openedAt } = useDialogHistory();
  const trigger = useRef<HTMLButtonElement>(null);
  const open = Boolean(onClose) || triggeredOpen;
  const hasDetailsTabs = matchDetailStates.has(match.status.state);
  const scheduled = match.status.state === MatchState.Scheduled;

  // The dialog lives in a list row, so the list must keep that row in its place while it is open.
  // It gets the match as it was then, because a new result or date can move the row.
  const reportOpened = useEffectEvent(() => onOpenMatchChange?.(match));
  const reportClosed = useEffectEvent(() => onOpenMatchChange?.(null));
  useEffect(() => {
    if (!triggeredOpen) return;
    reportOpened();
    return () => reportClosed();
  }, [match.id, triggeredOpen]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (onClose) {
          if (!next) onClose();
        } else {
          changeOpen(next);
        }
      }}
    >
      {children && (
        <DialogTrigger asChild ref={trigger}>
          {children}
        </DialogTrigger>
      )}
      <DialogContent
        className="match-dialog"
        data-match-tabs={hasDetailsTabs || undefined}
        data-match-preview={scheduled || undefined}
        onCloseAutoFocus={(event) => {
          if (restoreFocus) {
            event.preventDefault();
            restoreFocus();
          } else if (openedAt.current !== window.location.hash || !trigger.current) {
            focusPageOnClose(event);
          }
        }}
      >
        <DialogHeader className="match-dialog-header">
          <p className="match-dialog-round">{roundLabel(match.tournamentRound)}</p>
          <DialogTitle className="sr-only">
            {match.homeTeam.name} — {match.awayTeam.name}
          </DialogTitle>
          <div className="match-scoreboard">
            <ScoreboardTeam team={match.homeTeam} />
            {scheduled ? (
              <strong aria-hidden="true">{formatKickoffTime(match.kickoffAt)}</strong>
            ) : (
              <div role="group" aria-label="Wynik meczu">
                <strong>{formatScore(primaryScore(match))}</strong>
                {match.status.state === MatchState.Finished && <span>Po 90 min</span>}
              </div>
            )}
            <ScoreboardTeam team={match.awayTeam} />
          </div>
          <DialogDescription>
            {shownAt ? `Dane z ${shownAt}` : statusLabel(match)} ·{" "}
            {match.kickoffAt ? (
              <span className="whitespace-nowrap">
                {kickoffDate.format(new Date(match.kickoffAt))}
                <span className={scheduled ? "sr-only" : undefined}>
                  {" "}
                  {formatKickoffTime(match.kickoffAt)}
                </span>
              </span>
            ) : (
              "Termin do ustalenia"
            )}{" "}
            · czas polski
          </DialogDescription>
          <ScoreAnnouncement matches={[match]} />
        </DialogHeader>
        {open && (
          <DeferredContent
            key={`${match.id}:${match.homeTeam.id}:${match.awayTeam.id}`}
            fallback={
              <p className="match-panel-message match-dialog-loading" role="status">
                Wczytuję szczegóły meczu…
              </p>
            }
          >
            <MatchDetailsContent
              match={match}
              seasonCode={seasonCode}
              hasDetailsTabs={hasDetailsTabs}
              scheduled={scheduled}
            />
          </DeferredContent>
        )}
      </DialogContent>
    </Dialog>
  );
}
