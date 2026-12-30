import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldSelect } from "@/components/ui/field-select";
import { TeamCrest } from "@/components/football/TeamCrest";
import type { MatchStatistics } from "@/features/matches/api/match-statistics";
import { useDialogHistory } from "@/lib/use-dialog-history";
import { Performance as Stat, performanceLeaders } from "../model/performance-leaders";
import type { TeamRecord, Venue } from "../model/team-statistics";
import { decimal, percent, scopeLabel } from "../model/team-statistics-copy";
import "./performance-leaders.css";

type Props = {
  clubs: TeamRecord[];
  snapshots?: ReadonlyMap<string, MatchStatistics>;
  stage: string;
  venue: Venue;
  games: number;
};
type Category = { label: string; unit: string };
const perGame = "Średnio na mecz";
const shareOfGames = "Odsetek meczów drużyny";
const shareOfShots = "Odsetek wszystkich strzałów drużyny";
const halves: Partial<Record<Stat, Category>> = {
  [Stat.First]: { label: "Punkty w 1. połowie", unit: perGame },
  [Stat.Second]: { label: "Punkty w 2. połowie", unit: perGame },
  [Stat.Leading]: { label: "Prowadzenie do przerwy", unit: shareOfGames },
  [Stat.Level]: { label: "Remis do przerwy", unit: shareOfGames },
  [Stat.Trailing]: { label: "Przegrywanie do przerwy", unit: shareOfGames },
};
const details: Partial<Record<Stat, Category>> = {
  [Stat.Shots]: { label: "Strzały", unit: perGame },
  [Stat.OnTarget]: { label: "Celne strzały", unit: perGame },
  [Stat.Conversion]: { label: "Strzały zakończone golem", unit: shareOfShots },
  [Stat.Accuracy]: { label: "Celność strzałów", unit: shareOfShots },
  [Stat.Possession]: { label: "Posiadanie piłki", unit: perGame },
  [Stat.Corners]: { label: "Rzuty rożne", unit: perGame },
  [Stat.Fouls]: { label: "Faule", unit: perGame },
  [Stat.Saves]: { label: "Obrony bramkarza", unit: perGame },
};
const categories = [
  { group: "Połowy meczu", stats: halves },
  { group: "Statystyki meczowe", stats: details },
].flatMap(({ group, stats }) =>
  (Object.entries(stats) as [Stat, Category][]).map(([value, category]) => ({
    value,
    group,
    ...category,
  })),
);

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

export function PerformanceLeaders({ clubs, snapshots = empty, stage, venue, games }: Props) {
  const [chosen, setChosen] = useState<Stat>();
  const { open, changeOpen, onCloseAutoFocus } = useDialogHistory();
  const rankings = useMemo(
    () =>
      categories
        .map((category) => ({
          ...category,
          rows: performanceLeaders(clubs, snapshots, category.value),
        }))
        .filter(({ rows }) => rows.length > 0),
    [clubs, snapshots],
  );
  const ranking = rankings.find(({ value }) => value === chosen) ?? rankings[0];
  if (!ranking) return null;
  const { value: metric, label, unit, rows } = ranking;
  const covered = new Set(
    clubs.flatMap((record) =>
      record.games.filter((g) => snapshots.has(g.match.id)).map((g) => g.match.id),
    ),
  ).size;
  const max = rows[0].value || 1;
  const coverage =
    rows.length === clubs.length ? String(rows.length) : rows.length + " z " + clubs.length;
  return (
    <section
      className="ranking-panel statistics-panel performance-leaders"
      aria-label="Liderzy statystyk"
    >
      <div className="club-heading">
        <h2>Liderzy statystyk</h2>
        <FieldSelect
          label="Statystyka liderów"
          value={metric}
          options={rankings}
          onChange={setChosen}
        />
      </div>
      <p>
        {scopeLabel(stage, venue)}. {unit}. M oznacza liczbę uwzględnionych meczów drużyny.
      </p>
      <LeaderList rows={rows.slice(0, previewSize)} metric={metric} max={max} />
      {rows.length > previewSize ? (
        <Dialog open={open} onOpenChange={changeOpen}>
          <DialogTrigger asChild>
            <button
              type="button"
              className="leaders-more"
              aria-label={label + " · Pokaż ranking (" + coverage + ")"}
            >
              Pokaż ranking ({coverage})
            </button>
          </DialogTrigger>
          <DialogContent className="leaders-dialog" onCloseAutoFocus={onCloseAutoFocus}>
            <div>
              <DialogTitle>{label}</DialogTitle>
              <DialogDescription>
                {unit}. Drużyny z danymi: {rows.length} z {clubs.length}. M oznacza liczbę meczów.
              </DialogDescription>
            </div>
            <div className="leaders-scroll" tabIndex={0} role="region" aria-label="Ranking drużyn">
              <LeaderList rows={rows} metric={metric} max={max} />
            </div>
          </DialogContent>
        </Dialog>
      ) : rows.length < clubs.length ? (
        <p>Drużyny z danymi: {coverage}</p>
      ) : null}
      <p className="leaders-note">
        {metric in halves ? (
          "Każdą połowę liczymy od 0 : 0. Wygrana daje 3 punkty, remis 1."
        ) : (
          <>
            Dane dla{" "}
            <strong>
              {covered} z {games}
            </strong>{" "}
            spotkań. Pomijamy mecze z dogrywką.
          </>
        )}
      </p>
    </section>
  );
}
