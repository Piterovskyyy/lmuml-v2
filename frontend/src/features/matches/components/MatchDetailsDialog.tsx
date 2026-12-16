import { lazy, useEffect, useRef, useState, type ReactElement } from "react";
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
  formatScore,
  primaryScore,
  statusLabel,
} from "../model/match-presentation";
import { roundLabel } from "../model/round-label";
import { MatchState } from "../model/match-status";
import "./match-details.css";

const kickoffDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

const MatchDetailsContent = lazy(() => import("./MatchDetailsContent"));

const matchDetailStates = new Set([
  MatchState.Finished,
  MatchState.Live,
  MatchState.Break,
  MatchState.Suspended,
]);

export function MatchDetailsDialog({
  match,
  children,
  seasonCode,
  onClose,
  restoreFocus,
}: {
  match: FootballMatch;
  seasonCode?: string;
} & (
  | { children: ReactElement; onClose?: never; restoreFocus?: never }
  | { children?: never; onClose: () => void; restoreFocus: () => void }
)) {
  const [triggeredOpen, setTriggeredOpen] = useState(false);
  const open = Boolean(onClose) || triggeredOpen;
  const openedAt = useRef(window.location.hash);
  useEffect(() => {
    if (!triggeredOpen) return;
    const closeOnNavigation = () => setTriggeredOpen(false);
    window.addEventListener("hashchange", closeOnNavigation);
    return () => window.removeEventListener("hashchange", closeOnNavigation);
  }, [triggeredOpen]);
  const hasDetailsTabs = matchDetailStates.has(match.status.state);
  const scheduled = match.status.state === MatchState.Scheduled;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (onClose) {
          if (!next) onClose();
        } else {
          if (next) openedAt.current = window.location.hash;
          setTriggeredOpen(next);
        }
      }}
    >
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent
        className="match-dialog"
        data-match-tabs={hasDetailsTabs || undefined}
        data-match-preview={scheduled || undefined}
        onCloseAutoFocus={(event) => {
          if (restoreFocus) {
            event.preventDefault();
            restoreFocus();
          } else if (openedAt.current !== window.location.hash) {
            event.preventDefault();
            document
              .querySelector<HTMLElement>("#main-content main")
              ?.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="match-dialog-header">
          <span className="eyebrow">{roundLabel(match.tournamentRound)}</span>
          <DialogTitle>
            {match.homeTeam.name} — {match.awayTeam.name}
          </DialogTitle>
          <DialogDescription>
            {statusLabel(match)} ·{" "}
            {match.kickoffAt
              ? kickoffDate.format(new Date(match.kickoffAt))
              : "Termin do ustalenia"}{" "}
            · czas polski
          </DialogDescription>
          {hasDetailsTabs && (
            <div className="match-header-score" role="group" aria-label="Wynik meczu">
              <TeamCrest name={match.homeTeam.name} logoUrl={match.homeTeam.logoUrl} />
              <strong>{formatScore(primaryScore(match))}</strong>
              <TeamCrest name={match.awayTeam.name} logoUrl={match.awayTeam.logoUrl} />
              {match.status.state === MatchState.Finished && <span>Po 90 min</span>}
            </div>
          )}
        </DialogHeader>
        {open && (
          <DeferredContent key={match.id} fallback={<p role="status">Wczytuję szczegóły meczu…</p>}>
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
