import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { TeamCrest } from "@/components/football/TeamCrest";
import type { MatchStatistics } from "@/features/matches/api/match-statistics";
import { Performance as Stat, performanceLeaders } from "../model/performance-leaders";
import type { TeamRecord, Venue } from "../model/team-statistics";
import { decimal, percent, venues } from "../model/team-statistics-copy";
import "./performance-leaders.css";

type Props = {
  clubs: TeamRecord[];
  snapshots?: ReadonlyMap<string, MatchStatistics>;
  stage: string;
  venue: Venue;
  games: number;
};
type Card = { title: string; subtitle: string; options: readonly Stat[] };
const halves: Card[] = [
  { title: "Pierwsza połowa", subtitle: "Punkty na mecz", options: [Stat.First] },
  { title: "Druga połowa", subtitle: "Punkty na mecz po przerwie", options: [Stat.Second] },
  {
    title: "Do przerwy",
    subtitle: "Odsetek spotkań drużyny",
    options: [Stat.Leading, Stat.Level, Stat.Trailing],
  },
];
const details: Card[] = [
  { title: "Strzały", subtitle: "Średnio na mecz", options: [Stat.Shots, Stat.OnTarget] },
  {
    title: "Skuteczność",
    subtitle: "Udział w łącznej liczbie strzałów",
    options: [Stat.Conversion, Stat.Accuracy],
  },
  { title: "Posiadanie piłki", subtitle: "Średnio na mecz", options: [Stat.Possession] },
  { title: "Rzuty rożne", subtitle: "Średnio na mecz", options: [Stat.Corners] },
  { title: "Faule", subtitle: "Średnio na mecz", options: [Stat.Fouls] },
  { title: "Obrony bramkarza", subtitle: "Średnio na mecz", options: [Stat.Saves] },
];
const labels: Partial<Record<Stat, string>> = {
  [Stat.Shots]: "Wszystkie",
  [Stat.OnTarget]: "Celne",
  [Stat.Conversion]: "Gole",
  [Stat.Accuracy]: "Celne",
  [Stat.Leading]: "Prowadzi",
  [Stat.Level]: "Remis",
  [Stat.Trailing]: "Przegrywa",
};

function formatValue(value: number, metric: Stat) {
  if (metric === Stat.Possession) return percent.format(value / 100);
  if ([Stat.Conversion, Stat.Accuracy, Stat.Leading, Stat.Level, Stat.Trailing].includes(metric))
    return percent.format(value);
  return decimal.format(value);
}
const empty = new Map<string, MatchStatistics>();
const previewSize = 5;
function LeaderList({
  rows,
  metric,
  max,
}: {
  rows: ReturnType<typeof performanceLeaders>;
  metric: Stat;
  max: number;
}) {
  return (
    <ol className="leader-list">
      {rows.map(({ team, value, sample, rank }) => (
        <li key={team.id}>
          <span>{rank}</span>
          <TeamCrest {...team} />
          <span>{team.name}</span>
          <small title="Liczba meczów">{sample} M</small>
          <strong>{formatValue(value, metric)}</strong>
          <span className="frequency-track">
            <span style={{ width: (100 * value) / max + "%" }} />
          </span>
        </li>
      ))}
    </ol>
  );
}
function LeadersCard({
  clubs,
  snapshots = empty,
  card,
}: {
  clubs: TeamRecord[];
  snapshots?: Props["snapshots"];
  card: Card;
}) {
  const [metric, setMetric] = useState(card.options[0]);
  const rows = performanceLeaders(clubs, snapshots, metric);
  if (!rows.length && card.options.length === 1) return null;
  const max = rows[0]?.value || 1;
  const coverage =
    rows.length === clubs.length ? String(rows.length) : rows.length + " z " + clubs.length;
  return (
    <section className="top-clubs" aria-label={card.title}>
      <h3>{card.title}</h3>
      <p>{card.subtitle}</p>
      {card.options.length > 1 && (
        <div className="leader-options" role="group" aria-label={card.title}>
          {card.options.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={metric === option}
              onClick={() => setMetric(option)}
            >
              {labels[option]}
            </button>
          ))}
        </div>
      )}
      {!rows.length ? (
        <p>Brak danych.</p>
      ) : (
        <LeaderList rows={rows.slice(0, previewSize)} metric={metric} max={max} />
      )}
      {rows.length > previewSize ? (
        <Dialog>
          <DialogTrigger asChild>
            <button
              type="button"
              className="leaders-more"
              aria-label={card.title + " · Pokaż ranking (" + coverage + ")"}
            >
              Pokaż ranking ({coverage})
            </button>
          </DialogTrigger>
          <DialogContent className="leaders-dialog">
            <div>
              <DialogTitle>
                {card.title}
                {labels[metric] && " · " + labels[metric]}
              </DialogTitle>
              <DialogDescription>
                {card.subtitle}. Drużyny z danymi: {rows.length} z {clubs.length}. M oznacza liczbę
                meczów.
              </DialogDescription>
            </div>
            <div className="leaders-scroll" tabIndex={0} role="region" aria-label="Ranking drużyn">
              <LeaderList rows={rows} metric={metric} max={max} />
            </div>
          </DialogContent>
        </Dialog>
      ) : rows.length > 0 && rows.length < clubs.length ? (
        <p className="leaders-coverage">Drużyny z danymi: {coverage}</p>
      ) : null}
    </section>
  );
}

export function PerformanceLeaders({ clubs, snapshots, stage, venue, games }: Props) {
  const covered = new Set(
    clubs.flatMap((record) =>
      record.games.filter((g) => snapshots?.has(g.match.id)).map((g) => g.match.id),
    ),
  ).size;
  const hasHalves = clubs.some(({ games }) => games.some((game) => game.beforeBreak !== null));
  if (!covered && !hasHalves) return null;
  return (
    <section
      className="ranking-panel statistics-panel performance-leaders"
      aria-label="Liderzy statystyk"
    >
      <h2>Liderzy statystyk</h2>
      <p>
        {stage} · {venues[venue]} · M oznacza liczbę uwzględnionych meczów drużyny.
      </p>
      {hasHalves && (
        <>
          <h3>Statystyki połów</h3>
          <p>Każdą połowę liczymy od 0 : 0. Wygrana daje 3 punkty, remis 1.</p>
          <div className="leader-grid">
            {halves.map((card) => (
              <LeadersCard key={card.title} clubs={clubs} card={card} />
            ))}
          </div>
        </>
      )}
      {snapshots && (
        <>
          <h3>Statystyki meczowe</h3>
          <p>
            Dane dla{" "}
            <strong>
              {covered} z {games}
            </strong>{" "}
            spotkań. W każdej kategorii pokazujemy tylko drużyny z dostępnymi danymi. Pomijamy mecze
            z dogrywką.
          </p>
          {covered > 0 && (
            <div className="leader-grid">
              {details.map((card) => (
                <LeadersCard key={card.title} clubs={clubs} snapshots={snapshots} card={card} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
