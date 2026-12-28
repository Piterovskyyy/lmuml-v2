import { ChevronDown, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import type { RecentTeamMatch } from "@/features/matches/api/recent-team-matches";
import {
  formatRecentMatchScore,
  RecentTeamMatchList,
} from "@/features/matches/components/RecentTeamMatchList";
import { TeamFormMarker } from "@/features/matches/components/TeamFormResults";
import type { MatchPreviewSummary } from "../api/published-rounds";
import "./prediction-team-context.css";

const playerPlural = new Intl.PluralRules("pl-PL");
function doubtfulPlayers(count: number) {
  const form = playerPlural.select(count);
  if (form === "one") return "1 niepewny występ";
  return `${count} ${form === "few" ? "niepewne występy" : "niepewnych występów"}`;
}

function RecentTeamMatches({
  name,
  matches,
}: {
  name: string;
  matches: readonly RecentTeamMatch[];
}) {
  const titleId = useId();
  const title = `Ostatnie mecze: ${name}`;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="prediction-recent-trigger"
          aria-label={title}
        >
          <span className="prediction-recent-markers" aria-hidden="true">
            {matches.map((match) => (
              <TeamFormMarker
                key={match.fixtureId}
                result={match.result}
                title={`${match.opponentName} · ${formatRecentMatchScore(match)} · ${match.competition}`}
              />
            ))}
          </span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="prediction-recent-popover"
          align="center"
          sideOffset={6}
          collisionPadding={12}
          aria-labelledby={titleId}
        >
          <header className="prediction-recent-heading">
            <h2 id={titleId}>{title}</h2>
            <Popover.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Zamknij ostatnie mecze"
              >
                <X aria-hidden="true" />
              </Button>
            </Popover.Close>
          </header>
          <p>Wyniki z perspektywy drużyny.</p>
          <RecentTeamMatchList matches={matches} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function PredictionTeamContext({
  name,
  summary,
}: {
  name: string;
  summary: MatchPreviewSummary["home"];
}) {
  const { leaguePosition, recentMatches, missing, questionable } = summary;
  return (
    <>
      {leaguePosition && (
        <span className="prediction-league-position">
          {leaguePosition.leagueName}: {leaguePosition.position}. miejsce
        </span>
      )}
      {recentMatches && recentMatches.length > 0 && (
        <RecentTeamMatches name={name} matches={recentMatches} />
      )}
      {Boolean(missing || questionable) && (
        <div className="prediction-availability">
          {!!missing && (
            <span data-availability="missing">
              {missing} {missing === 1 ? "nieobecny" : "nieobecnych"}
            </span>
          )}
          {!!questionable && (
            <span data-availability="questionable">{doubtfulPlayers(questionable)}</span>
          )}
        </div>
      )}
    </>
  );
}
