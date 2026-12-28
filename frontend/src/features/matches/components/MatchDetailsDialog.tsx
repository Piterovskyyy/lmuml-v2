import { lazy, useEffect, useRef, type ReactElement } from "react";
import { useMatchDialogHistory } from "../model/use-match-dialog-history";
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
  onOpenMatchChange,
  onClose,
  restoreFocus,
}: {
  match: FootballMatch;
  seasonCode?: string;
} & (
  | {
      children: ReactElement;
      onOpenMatchChange?: (matchId: string | null) => void;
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
  const { open: triggeredOpen, changeOpen, openedAt } = useMatchDialogHistory();
  const trigger = useRef<HTMLButtonElement>(null);
  const open = Boolean(onClose) || triggeredOpen;
  const hasDetailsTabs = matchDetailStates.has(match.status.state);
  const scheduled = match.status.state === MatchState.Scheduled;

  // The dialog lives in a list row, so a filtered list must keep that row while it is open.
  useEffect(() => {
    if (!triggeredOpen || !onOpenMatchChange) return;
    onOpenMatchChange(match.id);
    return () => onOpenMatchChange(null);
  }, [match.id, onOpenMatchChange, triggeredOpen]);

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
            event.preventDefault();
            document
              .querySelector<HTMLElement>("#main-content main")
              ?.focus({ preventScroll: true });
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
            {statusLabel(match)} ·{" "}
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
