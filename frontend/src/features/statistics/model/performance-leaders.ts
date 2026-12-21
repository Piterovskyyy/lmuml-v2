import type { MatchStatistics } from "@/features/matches/api/match-statistics";
import { validHalfTime, type TeamRecord } from "./team-statistics";

export enum Performance {
  Shots = "shotsTotal",
  OnTarget = "shotsOnTarget",
  Conversion = "conversion",
  Accuracy = "accuracy",
  Possession = "possessionPercent",
  Corners = "corners",
  Fouls = "fouls",
  Saves = "saves",
  First = "first",
  Second = "second",
  Leading = "leading",
  Level = "level",
  Trailing = "trailing",
}
type Snapshots = ReadonlyMap<string, MatchStatistics>;
export function performanceLeaders(clubs: TeamRecord[], snapshots: Snapshots, metric: Performance) {
  const rows = clubs
    .flatMap(({ team, games }) => {
      let total = 0,
        divisor = 0,
        sample = 0;
      for (const game of games) {
        const snapshot = snapshots.get(game.match.id);
        const stats = game.home ? snapshot?.home : snapshot?.away;
        switch (metric) {
          case Performance.First:
          case Performance.Second:
          case Performance.Leading:
          case Performance.Level:
          case Performance.Trailing: {
            const half = validHalfTime(game.match);
            if (!half) continue;
            const lead = game.home ? half.home - half.away : half.away - half.home;
            const diff = metric === Performance.Second ? game.scored - game.conceded - lead : lead;
            if (metric === Performance.First || metric === Performance.Second)
              total += diff > 0 ? 3 : diff === 0 ? 1 : 0;
            else
              total += Number(
                metric === Performance.Leading
                  ? lead > 0
                  : metric === Performance.Level
                    ? lead === 0
                    : lead < 0,
              );
            divisor++;
            break;
          }
          case Performance.Conversion:
          case Performance.Accuracy: {
            if (stats?.shotsTotal == null) continue;
            const hits = metric === Performance.Conversion ? game.scored : stats.shotsOnTarget;
            if (hits === null) continue;
            total += hits;
            divisor += stats.shotsTotal;
            break;
          }
          default: {
            const value = stats?.[metric];
            if (value == null) continue;
            total += value;
            divisor++;
          }
        }
        sample++;
      }
      return divisor ? [{ team, value: total / divisor, sample }] : [];
    })
    .sort(
      (a, b) =>
        b.value - a.value || b.sample - a.sample || a.team.name.localeCompare(b.team.name, "pl"),
    );
  let rank = 0;
  return rows.map((row, index) => {
    if (row.value !== rows[index - 1]?.value) rank = index + 1;
    return { ...row, rank };
  });
}
