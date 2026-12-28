import { useRef, useState } from "react";
import { ChartNoAxesColumn, ListOrdered, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { matchHref } from "@/lib/player-routes";
import { MatchDetailCache, MatchDetailCacheContext } from "../api/match-detail-cache";
import type { FootballMatch } from "../api/season-matches";
import { formatScore, scoreCorrectionLabel, scoreDetails } from "../model/match-presentation";
import { MatchEventsPanel } from "./MatchEventsPanel";
import { MatchLineupsPanel } from "./MatchLineupsPanel";
import { MatchPreviewPanel } from "./MatchPreviewPanel";
import { MatchStatisticsPanel } from "./MatchStatisticsPanel";
import { MatchVenue } from "./MatchVenue";

enum MatchDetailTab {
  Events = "events",
  Statistics = "statistics",
  Lineups = "lineups",
}

export default function MatchDetailsContent({
  match,
  seasonCode,
  hasDetailsTabs,
  scheduled,
}: {
  match: FootballMatch;
  seasonCode?: string;
  hasDetailsTabs: boolean;
  scheduled: boolean;
}) {
  const [cache] = useState(() => new MatchDetailCache());
  const scrollRef = useRef<HTMLDivElement>(null);
  const details = scoreDetails(match);
  const correction = scoreCorrectionLabel(match);

  function resetPanelScroll() {
    const body = scrollRef.current;
    if (!body) return;
    body.scrollTop = 0;
    const dialog = body.closest<HTMLElement>(".match-dialog");
    const header = dialog?.querySelector<HTMLElement>(".match-dialog-header");
    if (dialog && header && dialog.scrollTop > header.offsetHeight) {
      dialog.scrollTop = header.offsetHeight;
    }
  }

  const summary = (
    <>
      {!scheduled && (
        <>
          {correction && <p className="detail-note">{correction}</p>}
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
      <MatchVenue matchId={match.id} />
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
            <MatchLineupsPanel match={match} titleHidden />
          </Tabs.Content>
        </>
      ) : (
        <>
          {summary}
          {scheduled && (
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
    <MatchDetailCacheContext.Provider value={cache}>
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
    </MatchDetailCacheContext.Provider>
  );
}
