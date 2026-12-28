import { StageFilter, TeamMetric, Venue, type Measure } from "./team-statistics";

export const stages: Record<StageFilter, string> = {
  [StageFilter.League]: "Faza ligowa",
  [StageFilter.Knockout]: "Faza pucharowa",
  [StageFilter.Season]: "Cały sezon z kwalifikacjami",
};
export const venues: Record<Venue, string> = {
  [Venue.All]: "Wszystkie",
  [Venue.Home]: "U siebie",
  [Venue.Away]: "Na wyjeździe",
};
export function scopeLabel(stage: string, venue: Venue) {
  return venue === Venue.All ? stage : stage + ", " + venues[venue].toLowerCase();
}
export const metrics: Record<TeamMetric, string> = {
  [TeamMetric.Attack]: "Gole strzelone na mecz",
  [TeamMetric.Defence]: "Gole stracone na mecz",
  [TeamMetric.Wins]: "Wygrane mecze",
  [TeamMetric.Shutouts]: "Czyste konta",
  [TeamMetric.BothScore]: "Obie drużyny strzeliły",
  [TeamMetric.Blanks]: "Mecze bez strzelonego gola",
  [TeamMetric.BothHalves]: "Gol drużyny w obu połowach",
  [TeamMetric.TwoGoals]: "Minimum 2 gole w meczu",
  [TeamMetric.ThreeGoals]: "Minimum 3 gole w meczu",
  [TeamMetric.FourGoals]: "Minimum 4 gole w meczu",
  [TeamMetric.FirstHalf]: "Gole w I połowie na mecz",
  [TeamMetric.SecondHalf]: "Gole w II połowie na mecz",
};

export const decimal = new Intl.NumberFormat("pl-PL", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const percent = new Intl.NumberFormat("pl-PL", {
  style: "percent",
  maximumFractionDigits: 1,
});
export function isRate(metric: TeamMetric) {
  return ![
    TeamMetric.Attack,
    TeamMetric.Defence,
    TeamMetric.FirstHalf,
    TeamMetric.SecondHalf,
  ].includes(metric);
}
export function displayMeasure(metric: TeamMetric, measure: Measure) {
  if (measure.average === null) return "—";
  return (isRate(metric) ? percent : decimal).format(measure.average);
}
export function sampleLabel(metric: TeamMetric, { sample, total }: Measure) {
  return isRate(metric) ? `${total} z ${sample}` : `Gole: ${total} · Mecze: ${sample}`;
}
export const teamSearchLabel = "Szukaj drużyny";
