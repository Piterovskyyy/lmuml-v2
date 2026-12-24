import { CompetitionView, COMPETITION_HREFS } from "@/lib/player-routes";
import { ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SeasonMatchesResponse } from "../api/season-matches";
import { tournamentStage, TournamentStage } from "../model/competition-stage";
import { formatScore, primaryScore } from "../model/match-presentation";
import { MatchState } from "../model/match-status";
import { TeamCrest } from "@/components/football/TeamCrest";

export function SeasonOverview({ data }: { data: SeasonMatchesResponse }) {
  const teamCount = new Set(data.matches.flatMap((match) => [match.homeTeam.id, match.awayTeam.id]))
    .size;
  const completed = data.matches.filter(
    (match) => match.status.state === MatchState.Finished,
  ).length;
  const latest = data.matches
    .filter((match) => match.kickoffAt && match.status.state === MatchState.Finished)
    .at(-1);
  const finalMatch = data.matches.find(
    (match) =>
      tournamentStage(match.tournamentRound) === TournamentStage.Final &&
      match.status.state === MatchState.Finished,
  );
  const featured = finalMatch ?? latest;
  const totalGoals = data.matches.reduce(
    (sum, match) => sum + (match.scores.total.home ?? 0) + (match.scores.total.away ?? 0),
    0,
  );
  const allGoalsKnown =
    data.matches.length > 0 &&
    data.matches.every(
      (match) =>
        match.status.state === MatchState.Finished &&
        match.scores.total.home !== null &&
        match.scores.total.away !== null,
    );

  return (
    <>
      <section className="season-summary" aria-labelledby="season-summary-heading">
        <h2 id="season-summary-heading">Sezon w liczbach</h2>
        <dl className="season-stats">
          <div>
            <dt>Drużyny</dt>
            <dd>{teamCount}</dd>
          </div>
          <div>
            <dt>Mecze</dt>
            <dd>{data.matches.length}</dd>
          </div>
          <div>
            <dt>Zakończone</dt>
            <dd>{completed}</dd>
          </div>
          <div>
            <dt>Gole w meczach</dt>
            <dd>{allGoalsKnown ? totalGoals.toLocaleString("pl-PL") : "—"}</dd>
          </div>
        </dl>
        <p className="summary-caption">
          Cały katalog, łącznie z kwalifikacjami.{allGoalsKnown && " Gole bez serii karnych."}
        </p>
      </section>
      {featured && (
        <section className="season-finale" aria-labelledby="finale-heading">
          <h2 id="finale-heading">{finalMatch ? "Finał" : "Ostatni zakończony mecz"}</h2>
          <p>
            {new Intl.DateTimeFormat("pl-PL", {
              day: "numeric",
              month: "long",
              year: "numeric",
              timeZone: "Europe/Warsaw",
            }).format(new Date(featured.kickoffAt!))}
          </p>
          <div className="finale-scoreboard">
            <div>
              <TeamCrest name={featured.homeTeam.name} logoUrl={featured.homeTeam.logoUrl} />
              <span>{featured.homeTeam.name}</span>
            </div>
            <strong>
              {formatScore(primaryScore(featured))}
              <small>Po 90 min</small>
            </strong>
            <div>
              <TeamCrest name={featured.awayTeam.name} logoUrl={featured.awayTeam.logoUrl} />
              <span>{featured.awayTeam.name}</span>
            </div>
          </div>
          <Button variant="outline" asChild className="w-full">
            <a href={COMPETITION_HREFS[CompetitionView.Fixtures]}>
              Przeglądaj mecze <ArrowDown aria-hidden="true" size={16} />
            </a>
          </Button>
        </section>
      )}
      <section className="results-guide" id="o-wynikach" aria-labelledby="results-guide-heading">
        <h2 id="results-guide-heading">Jak podajemy wyniki</h2>
        <p>
          Główny wynik zakończonego meczu pokazujemy <strong>po 90 minutach</strong> z doliczonym
          czasem.
        </p>
        <p>
          Dogrywkę i karne znajdziesz w szczegółach meczu. Wszystkie godziny podajemy według czasu
          polskiego.
        </p>
      </section>
    </>
  );
}
