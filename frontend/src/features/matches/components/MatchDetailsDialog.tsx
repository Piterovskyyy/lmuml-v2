import { useRef, useState, type ReactElement } from "react";
import { ChartNoAxesColumn, ListOrdered, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { TeamCrest } from "@/components/football/TeamCrest";
import { matchHref } from "@/lib/player-routes";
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
  primaryScoreLabel,
  scoreDetails,
  statusLabel,
} from "../model/match-presentation";
import { roundLabel } from "../model/round-label";
import { MatchState } from "../model/match-status";
import { MatchEventsPanel } from "./MatchEventsPanel";
import { MatchLineupsPanel } from "./MatchLineupsPanel";
import { MatchPreviewPanel } from "./MatchPreviewPanel";
import { MatchStatisticsPanel } from "./MatchStatisticsPanel";
import { MatchVenue } from "./MatchVenue";
import "./match-details.css";

const kickoffDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

enum MatchDetailTab {
  Events = "events",
  Statistics = "statistics",
  Lineups = "lineups",
}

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
  const scrollRef = useRef<HTMLDivElement>(null);
  const hasDetailsTabs = matchDetailStates.has(match.status.state);
  const scheduled = match.status.state === MatchState.Scheduled;
  const details = scoreDetails(match);

  function resetPanelScroll() {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }

  const summary = (
    <>
      {!scheduled && (
        <>
          {!hasDetailsTabs && (
            <div className="detail-teams">
              <TeamCrest name={match.homeTeam.name} logoUrl={match.homeTeam.logoUrl} />
              <strong>
                {formatScore(primaryScore(match))}
                <span>{primaryScoreLabel(match)}</span>
              </strong>
              <TeamCrest name={match.awayTeam.name} logoUrl={match.awayTeam.logoUrl} />
            </div>
          )}
          <dl className="score-breakdown">
            <div>
              <dt>Do przerwy</dt>
              <dd>{formatScore(match.scores.halfTime)}</dd>
            </div>
            <div className="regulation-result">
              <dt>Po 90 minutach</dt>
              <dd>{formatScore(match.scores.regulationTime)}</dd>
            </div>
            {details.map((detail) => (
              <div key={detail.label}>
                <dt>{detail.label}</dt>
                <dd>{detail.score}</dd>
              </div>
            ))}
          </dl>
          <p className="detail-note">
            Wynik po 90 minutach obejmuje doliczony czas gry. Nie obejmuje dogrywki ani serii
            karnych. Kreska oznacza brak danych.
          </p>
        </>
      )}
      {seasonCode && (
        <CopyLinkButton href={matchHref(seasonCode, match.id)} label="Kopiuj link do meczu" />
      )}
      {open && <MatchVenue key={match.id} matchId={match.id} />}
    </>
  );

  const scrollArea = (
    <div
      ref={scrollRef}
      className="match-dialog-scroll"
      role="region"
      aria-label="Dane meczu"
      tabIndex={0}
    >
      {hasDetailsTabs ? (
        <>
          <Tabs.Content className="match-event-section" value={MatchDetailTab.Events}>
            {summary}
            <MatchEventsPanel match={match} />
          </Tabs.Content>
          <Tabs.Content value={MatchDetailTab.Statistics}>
            <MatchStatisticsPanel match={match} onScopeChange={resetPanelScroll} />
          </Tabs.Content>
          <Tabs.Content value={MatchDetailTab.Lineups}>
            <MatchLineupsPanel match={match} />
          </Tabs.Content>
        </>
      ) : (
        <>
          {summary}
          {open && scheduled && (
            <>
              <MatchPreviewPanel match={match} />
              <MatchLineupsPanel key={match.id} match={match} />
            </>
          )}
        </>
      )}
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (onClose) {
          if (!next) onClose();
        } else {
          setTriggeredOpen(next);
        }
      }}
    >
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent
        className="match-dialog"
        data-match-tabs={hasDetailsTabs || undefined}
        data-match-preview={scheduled || undefined}
        onCloseAutoFocus={
          restoreFocus &&
          ((event) => {
            event.preventDefault();
            restoreFocus();
          })
        }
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
        {hasDetailsTabs ? (
          <Tabs.Root
            key={match.id}
            defaultValue={MatchDetailTab.Events}
            activationMode="manual"
            onValueChange={resetPanelScroll}
            className="match-detail-sections"
          >
            <div className="match-detail-navigation">
              <Tabs.List className="match-detail-tabs" aria-label="Dane meczowe">
                <Tabs.Trigger value={MatchDetailTab.Events}>
                  <ListOrdered size={16} aria-hidden="true" />
                  Przebieg
                </Tabs.Trigger>
                <Tabs.Trigger value={MatchDetailTab.Statistics}>
                  <ChartNoAxesColumn size={16} aria-hidden="true" />
                  Statystyki
                </Tabs.Trigger>
                <Tabs.Trigger value={MatchDetailTab.Lineups}>
                  <Users size={16} aria-hidden="true" />
                  Składy
                </Tabs.Trigger>
              </Tabs.List>
            </div>
            {scrollArea}
          </Tabs.Root>
        ) : (
          scrollArea
        )}
      </DialogContent>
    </Dialog>
  );
}
