import { useRef, useState } from "react";
import { ChartNoAxesColumn, ListOrdered, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { matchHref } from "@/lib/player-routes";
import { MatchDetailCache, MatchDetailCacheContext } from "../api/match-detail-cache";
import type { FootballMatch } from "../api/season-matches";
import {
  countedScore,
  formatScore,
  scoreCorrectionLabel,
  scoreDetails,
} from "../model/match-presentation";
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
  const beyond90 = details.length > 0 || countedScore(match) !== undefined;
  const correction = scoreCorrectionLabel(match);
  const { halfTime, regulationTime } = match.scores;
  // The header already shows the score after 90 minutes, so repeat it only next to extra time.
  const breakdown = [
    ...(halfTime.home !== null && halfTime.away !== null
      ? [{ label: "Do przerwy", score: formatScore(halfTime) }]
      : []),
    ...(beyond90 ? [{ label: "Po 90 minutach", score: formatScore(regulationTime) }] : []),
    ...details,
  ];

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

  const summary = !scheduled && (
    <>
      {correction && <p className="detail-note">{correction}</p>}
      {breakdown.length > 0 && (
        <dl className="score-breakdown">
          {breakdown.map(({ label, score }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{score}</dd>
            </div>
          ))}
        </dl>
      )}
      {beyond90 && (
        <p className="detail-note">
          Punkty w grze liczymy za wynik po 90 minutach z doliczonym czasem, bez dogrywki i karnych.
        </p>
      )}
    </>
  );

  const footer = (
    <>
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
            {footer}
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
          {footer}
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
