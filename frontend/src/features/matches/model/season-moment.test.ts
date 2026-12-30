import { describe, expect, it } from "vitest";
import type { FootballMatch } from "../api/season-matches";
import { seasonSchedule } from "@/test/season-schedule";
import { isFinal, TournamentStage } from "./competition-stage";
import { MatchState } from "./match-status";
import { nextMatchesLabel, seasonEnded, seasonOver, stageBreak } from "./season-moment";

const afterLeague = "2027-01-28T09:00:00Z";
const at = (now: string, matches: FootballMatch[]) => {
  const pause = stageBreak(matches, Date.parse(now));
  return pause && nextMatchesLabel(pause.nextMatch);
};

describe("a break between stages", () => {
  it("starts when every known match is over and the next pairs are not drawn", () => {
    const matches = seasonSchedule(afterLeague, TournamentStage.League);
    expect(seasonEnded(matches)).toBe(false);
    expect(at(afterLeague, matches)).toBe("Terminów następnych meczów jeszcze nie ma.");
  });

  it("gives the date of the first match of the next stage", () => {
    const matches = seasonSchedule(afterLeague, TournamentStage.KnockoutPlayOff);
    expect(at(afterLeague, matches)).toBe("Następne mecze 16 lutego.");
  });

  it("calls a date without a confirmed time provisional", () => {
    const matches = seasonSchedule(afterLeague, TournamentStage.KnockoutPlayOff).map((match) =>
      match.status.state === MatchState.Scheduled
        ? { ...match, status: { ...match.status, state: MatchState.TimeUnconfirmed } }
        : match,
    );
    expect(at(afterLeague, matches)).toBe("Następne mecze wstępnie 16 lutego.");
  });

  it("names the final, the only match of its stage", () => {
    const now = "2027-05-20T09:00:00Z";
    expect(at(now, seasonSchedule(now, TournamentStage.Final))).toBe("Finał 5 czerwca.");
  });

  it("uses the Polish date of a match that starts after midnight", () => {
    const matches = seasonSchedule(afterLeague, TournamentStage.KnockoutPlayOff).map((match) =>
      match.status.state === MatchState.Scheduled
        ? { ...match, kickoffAt: "2027-02-16T23:30:00Z" }
        : match,
    );
    expect(at(afterLeague, matches)).toBe("Następne mecze 17 lutego.");
  });

  it.each([
    ["between matchdays of the league", "2027-01-22T09:00:00Z", TournamentStage.League],
    ["between the legs of a stage", "2027-02-18T09:00:00Z", TournamentStage.KnockoutPlayOff],
    ["during a match", "2027-01-27T21:00:00Z", TournamentStage.League],
    ["before the first match", "2027-01-10T09:00:00Z", TournamentStage.League],
    ["during the final", "2027-06-05T20:00:00Z", TournamentStage.Final],
    ["after the final", "2027-06-06T09:00:00Z", TournamentStage.Final],
  ])("is not announced %s", (_, now, drawnUntil) => {
    expect(at(now, seasonSchedule(now, drawnUntil))).toBeUndefined();
  });

  it("counts down from the last whistle, not from a postponed match", () => {
    const matches = seasonSchedule(afterLeague, TournamentStage.League).map((match, index) =>
      index === 0 ? { ...match, status: { ...match.status, state: MatchState.Postponed } } : match,
    );
    expect(at(afterLeague, matches)).toBe("Terminów następnych meczów jeszcze nie ma.");
  });
});

describe("a season without a decided final", () => {
  // The semi-finals end on 4 May, the final is on 5 June: the longest break of the season.
  const semiFinals = seasonSchedule("2027-05-05T09:00:00Z", TournamentStage.SemiFinal);
  const withFinal = (state: MatchState) =>
    seasonSchedule("2027-05-05T09:00:00Z", TournamentStage.Final).map((match) =>
      isFinal(match) ? { ...match, status: { ...match.status, state } } : match,
    );

  it("goes on through the longest break, also when the provider has not added the final", () => {
    const now = "2027-06-05T18:00:00Z";
    expect(at(now, semiFinals)).toBe("Terminów następnych meczów jeszcze nie ma.");
    expect(seasonOver(semiFinals, Date.parse(now))).toBe(false);
  });

  it.each([
    ["the final is missing", semiFinals],
    ["the final was called off", withFinal(MatchState.Cancelled)],
  ])("is over after a longer silence when %s", (_, matches) => {
    const now = "2027-06-09T09:00:00Z";
    expect(at(now, matches)).toBeUndefined();
    expect(seasonOver(matches, Date.parse(now))).toBe(true);
    // The results of the game need the final itself.
    expect(seasonEnded(matches)).toBe(false);
  });

  it.each([MatchState.Postponed, MatchState.TimeUnconfirmed, MatchState.Unknown])(
    "claims nothing after a longer silence when the final is %s",
    (state) => {
      const now = "2027-07-20T09:00:00Z";
      expect(at(now, withFinal(state))).toBeUndefined();
      expect(seasonOver(withFinal(state), Date.parse(now))).toBe(false);
    },
  );

  it("waits for a known next match, however far it is", () => {
    const now = "2027-05-05T09:00:00Z";
    const later = seasonSchedule(now, TournamentStage.Final).map((match) =>
      isFinal(match) ? { ...match, kickoffAt: "2027-08-23T19:00:00Z" } : match,
    );
    expect(at("2027-07-20T09:00:00Z", later)).toBe("Finał 23 sierpnia.");
    expect(seasonOver(later, Date.parse("2027-07-20T09:00:00Z"))).toBe(false);
  });

  it("is not over before its first match", () => {
    const now = "2027-01-10T09:00:00Z";
    expect(seasonOver(seasonSchedule(now, TournamentStage.League), Date.parse(now))).toBe(false);
    expect(seasonOver([], Date.parse(now))).toBe(false);
  });
});

describe("the end of the season", () => {
  const now = "2027-06-06T09:00:00Z";
  const matches = seasonSchedule(now, TournamentStage.Final);

  it("comes with the result of the final", () => {
    expect(seasonEnded(matches)).toBe(true);
    expect(seasonEnded(matches.slice(0, -1))).toBe(false);
  });

  it("does not wait for a match that was called off", () => {
    const [first, ...rest] = matches;
    const cancelled = { ...first, status: { ...first.status, state: MatchState.Cancelled } };
    expect(seasonEnded([cancelled, ...rest])).toBe(true);
  });
});
