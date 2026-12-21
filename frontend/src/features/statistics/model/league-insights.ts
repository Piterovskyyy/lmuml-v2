import { leaguePoints } from "@/features/matches/model/league-score";
import type { RaceStep } from "./league-race";

type Team = RaceStep["rows"][number]["team"];
export type LeagueRecord = { team: Team; value: number; detail: string };

function byValue(a: LeagueRecord, b: LeagueRecord) {
  return b.value - a.value || a.team.name.localeCompare(b.team.name, "pl");
}

export function leagueForm(steps: readonly RaceStep[]) {
  const span = Math.min(3, Math.floor(steps.length / 2));
  const clubs =
    steps.at(-1)?.rows.map(({ team, position, points }) => {
      const rounds = steps.map((step) => step.byId.get(team.id)!.result!);
      const total = (offset: number) => steps.at(-1 - offset)?.byId.get(team.id)?.points ?? 0;
      const recent = points - total(span);
      const earlier = total(span) - total(span * 2);
      return { team, position, points, rounds, recent, earlier, delta: recent - earlier };
    }) ?? [];
  const byTrend = [...clubs].sort((a, b) => b.delta - a.delta || b.recent - a.recent);
  return {
    clubs,
    span,
    rising: byTrend.filter((row) => row.delta > 0),
    falling: byTrend.filter((row) => row.delta < 0).reverse(),
  };
}

export function leagueRecords(steps: readonly RaceStep[]) {
  const wins: LeagueRecord[] = [];
  const unbeaten: LeagueRecord[] = [];
  const rescued: LeagueRecord[] = [];
  const dropped: LeagueRecord[] = [];
  const climbs: LeagueRecord[] = [];
  const falls: LeagueRecord[] = [];
  const surprises: LeagueRecord[] = [];
  let halfSamples = 0;
  const closeRounds = steps
    .map(({ matchday, rows }) => ({
      matchday,
      games: rows.length / 2,
      close:
        rows.filter(({ result }) => result && Math.abs(result.scored - result.conceded) <= 1)
          .length / 2,
    }))
    .sort((a, b) => b.close - a.close);

  for (const { team } of steps.at(-1)?.rows ?? []) {
    let won = 0,
      undefeated = 0,
      gained = 0,
      lost = 0,
      behind = 0,
      ahead = 0;
    let bestWins = 0,
      bestUnbeaten = 0;
    let winEnd = 0,
      unbeatenEnd = 0;
    for (const [index, day] of steps.entries()) {
      const { result, change, position } = day.byId.get(team.id)!;
      if (!result) continue;
      const { scored, conceded, halfLead, opponent } = result;
      const pts = leaguePoints(scored, conceded);
      const n = day.matchday;
      won = pts === 3 ? won + 1 : 0;
      undefeated = pts > 0 ? undefeated + 1 : 0;
      if (won > bestWins) {
        bestWins = won;
        winEnd = n;
      }
      if (undefeated > bestUnbeaten) {
        bestUnbeaten = undefeated;
        unbeatenEnd = n;
      }
      if (halfLead !== null) {
        halfSamples++;
        if (halfLead < 0) {
          gained += pts;
          behind++;
        }
        if (halfLead > 0) {
          lost += 3 - pts;
          ahead++;
        }
      }
      if (change) {
        const detail = "Kolejka " + n + " · " + (position + change) + ". → " + position + ".";
        (change > 0 ? climbs : falls).push({ team, value: Math.abs(change), detail });
      }
      if (pts === 3 && index > 0) {
        const prev = steps[index - 1].byId;
        const gap = prev.get(team.id)!.position - prev.get(opponent.id)!.position;
        if (gap > 0)
          surprises.push({
            team,
            value: gap,
            detail: "Kolejka " + n + " · " + scored + " : " + conceded + " z " + opponent.name,
          });
      }
    }
    const streak = (end: number, length: number) =>
      length === 1 ? "Kolejka " + end : "Kolejki " + (end - length + 1) + "–" + end;
    if (bestWins) wins.push({ team, value: bestWins, detail: streak(winEnd, bestWins) });
    if (bestUnbeaten)
      unbeaten.push({ team, value: bestUnbeaten, detail: streak(unbeatenEnd, bestUnbeaten) });
    if (gained)
      rescued.push({ team, value: gained, detail: "Mecze ze stratą do przerwy · " + behind });
    if (lost) dropped.push({ team, value: lost, detail: "Prowadzenia do przerwy · " + ahead });
  }
  return {
    wins: wins.sort(byValue),
    unbeaten: unbeaten.sort(byValue),
    rescued: rescued.sort(byValue),
    dropped: dropped.sort(byValue),
    climbs: climbs.sort(byValue),
    falls: falls.sort(byValue),
    surprises: surprises.sort(byValue),
    closeRounds,
    halfGames: halfSamples / 2,
  };
}
