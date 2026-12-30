import { useState, type CSSProperties } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { FieldSelect } from "@/components/ui/field-select";
import type { FootballMatch } from "../api/season-matches";
import type { KnockoutRound, KnockoutTie } from "../model/knockout-bracket";
import { isResolvedMatch, TournamentStage } from "../model/competition-stage";
import {
  DISPLAY_TIME_ZONE,
  formatScore,
  primaryScore,
  showsScore,
  statusLabel,
} from "../model/match-presentation";
import { MatchState } from "../model/match-status";
import { MatchDetailsDialog } from "./MatchDetailsDialog";
import "./knockout-details.css";

const matchDate = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: DISPLAY_TIME_ZONE,
});

const legLabel = (index: number) => (index === 0 ? "1. mecz" : "Rewanż");

const statesWithKickoff = [MatchState.Scheduled, MatchState.TimeUnconfirmed, MatchState.Unknown];
const describedByKickoff = ({ status }: FootballMatch) => statesWithKickoff.includes(status.state);

/** The kickoff of the next match, or its status once the kickoff no longer describes it. */
function NextLeg({ legs, final }: { legs: FootballMatch[]; final: boolean }) {
  const next = legs.find(
    (leg) => !isResolvedMatch(leg) && (leg.kickoffAt || !describedByKickoff(leg)),
  );
  if (next && !describedByKickoff(next)) {
    const status = statusLabel(next);
    if (!final) return `${legLabel(legs.indexOf(next))}: ${status.toLowerCase()}`;
    // The buttons of a two-legged tie show the score of each match, the one of the final does not.
    return showsScore(next) ? `${status} ${formatScore(primaryScore(next))}` : status;
  }
  if (!next?.kickoffAt) return "Wynik do ustalenia";
  return <time dateTime={next.kickoffAt}>{matchDate.format(new Date(next.kickoffAt))}</time>;
}

function TieCard({
  tie,
  final,
  seasonCode,
}: {
  tie: KnockoutTie;
  final: boolean;
  seasonCode?: string;
}) {
  return (
    <article className="knockout-tie" aria-label={tie.teams.map((team) => team.name).join(" — ")}>
      {tie.teams.map((team, index) => (
        <div key={team.id} className="knockout-team" data-winner={tie.winnerId === team.id}>
          <TeamCrest name={team.name} logoUrl={team.logoUrl} />
          <span>
            {team.name}
            {tie.winnerId === team.id && (
              <span className="sr-only">{final ? ", zwycięzca" : ", awans"}</span>
            )}
          </span>
          <strong>{tie.aggregate?.[index] ?? "–"}</strong>
        </div>
      ))}
      <p className="knockout-tie-note">
        {tie.penalties ? (
          `Karne ${tie.penalties[0]}:${tie.penalties[1]}`
        ) : tie.aggregate ? (
          final ? (
            "Wynik finału"
          ) : (
            "Wynik dwumeczu"
          )
        ) : (
          <NextLeg legs={tie.legs} final={final} />
        )}
      </p>
      <div className="knockout-leg-scores">
        {tie.legs.map((match, index) => {
          const label = final ? "Finał" : legLabel(index);
          const score = formatScore(
            isResolvedMatch(match) ? match.scores.total : primaryScore(match),
          );
          return (
            <MatchDetailsDialog key={match.id} match={match} seasonCode={seasonCode}>
              <Button
                type="button"
                variant="outline"
                className="knockout-leg-button"
                aria-label={`Szczegóły: ${label}, ${match.homeTeam.name} — ${match.awayTeam.name}, ${score}`}
              >
                {final ? (
                  "Szczegóły finału"
                ) : (
                  <>
                    <span>{label}</span>
                    <strong>{score}</strong>
                  </>
                )}
              </Button>
            </MatchDetailsDialog>
          );
        })}
      </div>
    </article>
  );
}

function BracketConnections({ rounds }: { rounds: KnockoutRound[] }) {
  const y = (index: number, count: number) => ((index + 0.5) * 100) / count;
  return (
    <svg
      className="knockout-connections"
      aria-hidden="true"
      viewBox={`0 0 ${rounds.length * 100} 100`}
      preserveAspectRatio="none"
    >
      {rounds.slice(0, -1).flatMap((round, column) => {
        const next = rounds[column + 1];
        return round.ties.flatMap((tie, index) => {
          const target = next.ties.findIndex((candidate) => candidate.id === tie.nextTieId);
          if (target === -1) return [];
          const from = y(index, round.ties.length);
          const to = y(target, next.ties.length);
          return (
            <path
              key={tie.id}
              d={`M ${column * 100 + 50} ${from} H ${(column + 1) * 100} V ${to} H ${column * 100 + 150}`}
              vectorEffect="non-scaling-stroke"
            />
          );
        });
      })}
    </svg>
  );
}

export function KnockoutBracket({
  rounds,
  seasonCode,
}: {
  rounds: KnockoutRound[];
  seasonCode?: string;
}) {
  const [chosenRound, setChosenRound] = useState("");
  const selectedRound =
    rounds.find((round) => round.id === chosenRound) ??
    rounds.find((round) => round.ties.some((tie) => !tie.winnerId)) ??
    rounds.at(-1);

  return (
    <section className="competition-panel" aria-labelledby="bracket-heading">
      <header className="competition-panel-heading">
        <div>
          <h2 id="bracket-heading">Drabinka fazy pucharowej</h2>
          <p>
            Otwórz wynik spotkania, żeby zobaczyć szczegóły. Wyniki meczów podajemy w kolejności
            gospodarz–gość.
          </p>
        </div>
        <label className="knockout-round-picker">
          <span className="sr-only">Runda drabinki</span>
          <FieldSelect
            label="Runda drabinki"
            value={selectedRound?.id ?? ""}
            onChange={setChosenRound}
            options={rounds.map((round) => ({ value: round.id, label: round.name }))}
          />
        </label>
      </header>
      <div className="knockout-scroll">
        <div
          className="knockout-board"
          style={
            {
              "--round-count": rounds.length,
              "--bracket-rows": Math.max(1, ...rounds.map((round) => round.ties.length)),
            } as CSSProperties
          }
        >
          <BracketConnections rounds={rounds} />
          {rounds.map((round) => (
            <section
              className="knockout-round"
              key={round.id}
              data-selected={round.id === selectedRound?.id}
              aria-label={round.name}
            >
              <h3>{round.name}</h3>
              <ol style={{ "--tie-count": round.ties.length } as CSSProperties}>
                {round.ties.map((tie) => (
                  <li key={tie.id}>
                    <TieCard
                      tie={tie}
                      final={round.id === TournamentStage.Final}
                      seasonCode={seasonCode}
                    />
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
