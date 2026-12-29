import type { FootballMatch } from "@/features/matches/api/season-matches";
import { tournamentStage, TournamentStage } from "@/features/matches/model/competition-stage";
import { MatchState } from "@/features/matches/model/match-status";
import { homeMatch } from "./home-server";

const FULL_TIME_MS = 2 * 60 * 60_000;

/** The last two league matchdays and every knockout leg, one match each. */
const schedule: readonly [round: string, home: string, kickoffAt: string][] = [
  ["League Stage - 7", "Porto", "2027-01-20T20:00:00Z"],
  ["League Stage - 8", "Celtic", "2027-01-27T20:00:00Z"],
  [TournamentStage.KnockoutPlayOff, "Benfica", "2027-02-16T20:00:00Z"],
  [TournamentStage.KnockoutPlayOff, "Brugge", "2027-02-23T20:00:00Z"],
  [TournamentStage.RoundOf16, "Inter", "2027-03-09T20:00:00Z"],
  [TournamentStage.RoundOf16, "Ajax", "2027-03-16T20:00:00Z"],
  [TournamentStage.QuarterFinal, "Bayern", "2027-04-06T19:00:00Z"],
  [TournamentStage.QuarterFinal, "Lyon", "2027-04-13T19:00:00Z"],
  [TournamentStage.SemiFinal, "Arsenal", "2027-04-27T19:00:00Z"],
  [TournamentStage.SemiFinal, "Roma", "2027-05-04T19:00:00Z"],
  [TournamentStage.Final, "Barcelona", "2027-06-05T19:00:00Z"],
];

/** The matches known at the given moment, up to the last stage with drawn pairs. */
export function seasonSchedule(now: string, drawnUntil: TournamentStage): FootballMatch[] {
  const stages = Object.values(TournamentStage);
  const drawn = stages.slice(0, stages.indexOf(drawnUntil) + 1);
  const known = schedule.filter(([round]) =>
    drawn.some((stage) => stage === tournamentStage(round)),
  );
  return known.map(([round, home, kickoffAt], index) => {
    const sinceKickoff = Date.parse(now) - Date.parse(kickoffAt);
    const match =
      sinceKickoff >= FULL_TIME_MS
        ? homeMatch(index + 1, home, kickoffAt, MatchState.Finished, [2, 1])
        : sinceKickoff >= 0
          ? homeMatch(index + 1, home, kickoffAt, MatchState.Live, [1, 0])
          : homeMatch(index + 1, home, kickoffAt);
    return { ...match, tournamentRound: round };
  });
}
