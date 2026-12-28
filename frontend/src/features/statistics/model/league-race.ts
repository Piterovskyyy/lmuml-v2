import {
  qualificationByPosition,
  qualificationZones,
} from "@/features/matches/model/qualification-zones";
import { completedLeagueScore } from "@/features/matches/model/league-score";
import { validHalfTime } from "./team-statistics";
import type { LeaguePlacement } from "./league-placement-history";

export enum RaceMetric {
  Position = "position",
  Points = "points",
  Difference = "goalDifference",
  Goals = "goalsFor",
  Conceded = "goalsAgainst",
  TopEight = "topEight",
  TopTwentyFour = "topTwentyFour",
  Recent = "recent",
  Efficiency = "efficiency",
}
export const raceLabels: Record<RaceMetric, string> = {
  [RaceMetric.Position]: "Miejsce",
  [RaceMetric.Points]: "Punkty",
  [RaceMetric.Difference]: "Bilans goli",
  [RaceMetric.Goals]: "Gole zdobyte",
  [RaceMetric.Conceded]: "Gole stracone",
  [RaceMetric.TopEight]: "Walka o TOP 8",
  [RaceMetric.TopTwentyFour]: "Walka o TOP 24",
  [RaceMetric.Recent]: "Ostatnie 3 kolejki",
  [RaceMetric.Efficiency]: "Skuteczność punktowa",
};

type Row = LeaguePlacement["rows"][number];
type Result = { opponent: Row["team"]; scored: number; conceded: number; halfLead: number | null };
export function raceSteps(history: readonly LeaguePlacement[]) {
  return history.map((day, index) => {
    const previous = history[index - 1];
    // Use ordered slots even if several clubs share a position at the cut.
    const direct = day.rows[qualificationZones[0].to - 1].points;
    const playoff = day.rows[qualificationZones[1].to - 1].points;
    const beforeWindow = new Map(history[index - 3]?.rows.map((row) => [row.team.id, row.points]));
    const games = new Map<string, Result>();
    let goals = 0;
    for (const fixture of day.fixtures) {
      const score = completedLeagueScore(fixture);
      if (!score) continue;
      const { home, away } = score;
      const half = validHalfTime(fixture);
      const lead = half ? half.home - half.away : null;
      goals += home + away;
      games.set(fixture.homeTeam.id, {
        opponent: fixture.awayTeam,
        scored: home,
        conceded: away,
        halfLead: lead,
      });
      games.set(fixture.awayTeam.id, {
        opponent: fixture.homeTeam,
        scored: away,
        conceded: home,
        halfLead: lead === null ? null : -lead,
      });
    }
    const qualification = qualificationByPosition(day.rows);
    const rows = day.rows.map((row) => {
      const prior = previous?.positions.get(row.team.id);
      const { last, zone } = qualification(row.position);
      return {
        ...row,
        disputedRange: !zone ? `${row.position}–${last}, strefa nierozstrzygnięta` : null,
        topEight: row.points - direct,
        topTwentyFour: row.points - playoff,
        recent: row.points - (beforeWindow.get(row.team.id) ?? 0),
        efficiency: Math.round((100 * row.points) / (3 * row.played)),
        change: prior === undefined ? null : prior - row.position,
        result: games.get(row.team.id),
      };
    });
    const biggestRise = Math.max(0, ...rows.map((row) => row.change ?? 0));
    const biggestFall = Math.min(0, ...rows.map((row) => row.change ?? 0));
    return {
      matchday: day.matchday,
      goals,
      direct,
      playoff,
      rows,
      byId: new Map(rows.map((row) => [row.team.id, row])),
      risers: biggestRise ? rows.filter((row) => row.change === biggestRise) : [],
      fallers: biggestFall ? rows.filter((row) => row.change === biggestFall) : [],
    };
  });
}
export type RaceStep = ReturnType<typeof raceSteps>[number];

export function raceSeries(
  steps: RaceStep[],
  metric: RaceMetric,
  pins: readonly string[],
  onlyPins: boolean,
) {
  return steps[0].rows.flatMap(({ team }) => {
    const index = pins.indexOf(team.id);
    if (onlyPins && index < 0) return [];
    return [
      {
        team,
        index,
        ranges: steps.map((step) =>
          metric === RaceMetric.Position ? step.byId.get(team.id)?.disputedRange : null,
        ),
        results: steps.map((step) => step.byId.get(team.id)?.result),
        values: steps.map((step) => step.byId.get(team.id)?.[metric] ?? null),
      },
    ];
  });
}

export function raceValue(metric: RaceMetric, value: number) {
  switch (metric) {
    case RaceMetric.Position:
      return value + ". miejsce";
    case RaceMetric.TopEight:
    case RaceMetric.TopTwentyFour:
      return signed(value) + " pkt";
    case RaceMetric.Efficiency:
      return value + "%";
    case RaceMetric.Recent:
    case RaceMetric.Points:
      return value + " pkt";
    case RaceMetric.Difference:
      return signed(value);
    case RaceMetric.Goals:
    case RaceMetric.Conceded:
      return String(value);
  }
}

function signed(value: number) {
  return (value > 0 ? "+" : "") + value;
}

export function metricHint(metric: RaceMetric, step: RaceStep) {
  switch (metric) {
    case RaceMetric.TopEight:
    case RaceMetric.TopTwentyFour: {
      const direct = metric === RaceMetric.TopEight;
      return (
        "Próg TOP " +
        (direct ? "8" : "24") +
        " po tej kolejce to " +
        (direct ? step.direct : step.playoff) +
        " pkt. Minus oznacza stratę, plus przewagę. Przy równej liczbie punktów decydują inne kryteria."
      );
    }
    case RaceMetric.Recent:
      return (
        "Suma punktów z maksymalnie trzech ostatnich kolejek. Teraz do zdobycia było " +
        Math.min(step.matchday, 3) * 3 +
        " pkt."
      );
    case RaceMetric.Efficiency:
      return "Procent zdobytych punktów z " + step.matchday * 3 + " możliwych.";
    case RaceMetric.Conceded:
      return "Suma straconych bramek od początku fazy ligowej. Im mniej, tym lepiej.";
    case RaceMetric.Goals:
      return "Suma zdobytych bramek od początku fazy ligowej.";
    case RaceMetric.Position:
      return "Miejsca 1–8 dają bezpośredni awans, 9–24 grę w barażach. Miejsca 25–36 oznaczają odpadnięcie.";
    case RaceMetric.Difference:
      return "Bramki zdobyte minus stracone od początku fazy ligowej.";
    case RaceMetric.Points:
      return "Suma punktów od początku fazy ligowej. Za zwycięstwo 3 pkt, za remis 1 pkt.";
  }
}

export function barRanking(
  day: RaceStep,
  metric: RaceMetric,
  pins: readonly string[],
  onlyPins: boolean,
) {
  const lowerFirst = metric === RaceMetric.Position || metric === RaceMetric.Conceded;
  const rows = [...day.rows].sort((a, b) => (a[metric] - b[metric]) * (lowerFirst ? 1 : -1));
  const values = rows.map((row) => row[metric]);
  // Places are labelled with points, so their bars show points too.
  const length = metric === RaceMetric.Position ? RaceMetric.Points : metric;
  const lengths = rows.map((row) => row[length]);
  const min = Math.min(0, ...lengths);
  const max = Math.max(0, ...lengths);
  const scale = 100 / (max - min || 1);
  let rank = 1;
  return rows.flatMap((row, i) => {
    const value = row[metric];
    if (i > 0 && value !== values[i - 1]) rank = i + 1;
    const pin = pins.indexOf(row.team.id);
    if (onlyPins && pin < 0) return [];
    return [
      {
        team: row.team,
        pin,
        rank,
        value,
        zero: -min * scale,
        offset: (Math.min(0, row[length]) - min) * scale,
        width: Math.abs(row[length]) * scale,
      },
    ];
  });
}
