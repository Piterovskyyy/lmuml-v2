import { describe, expect, it } from "vitest";
import { TournamentStage } from "@/features/matches/model/competition-stage";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import { homeMatch, rankingEntry, standings } from "@/test/home-server";
import { MatchState } from "@/features/matches/model/match-status";
import { seasonResult } from "./season-result";

const capturedAt = "2027-06-05T21:10:00Z";
const final = {
  ...homeMatch(1, "Barcelona", "2027-06-05T19:00:00Z", MatchState.Finished, [2, 1]),
  tournamentRound: TournamentStage.Final as string,
};
const ranking = (
  entries: PlayerRanking["entries"],
  fixturesCapturedAt: string | null = capturedAt,
) =>
  ({
    seasonName: "Sezon",
    rounds: [],
    roundId: null,
    fixturesCapturedAt,
    entries,
  }) as PlayerRanking;

describe("seasonResult", () => {
  it.each([
    ["another player", standings, "Sezon się skończył. Wygrywa Daria, 60 pkt."],
    ["the viewer", [rankingEntry(1, 1, "Ala", 1516)], "Sezon się skończył. Wygrywasz, 1516 pkt."],
    [
      "two players together",
      [rankingEntry(1, 1, "Ala", 60), rankingEntry(1, 2, "Bartek", 60)],
      "Sezon się skończył. Wygrywają Ala i Bartek, po 60 pkt.",
    ],
    ["nobody", [], "Sezon się skończył."],
  ])("names %s after the final", (_, entries, expected) => {
    const result = seasonResult([final], ranking(entries), capturedAt);
    expect(result?.replaceAll("\u00a0", " ")).toBe(expected);
  });

  it("names no winner until the ranking counts the final", () => {
    const earlier = ranking(standings, "2027-06-05T21:09:00Z");
    expect(seasonResult([final], earlier, capturedAt)).toBe("Sezon się skończył.");
    expect(seasonResult([final], undefined, capturedAt)).toBe("Sezon się skończył.");
  });

  it("names no winner while the final has no score after 90 minutes", () => {
    const scores = { ...final.scores, regulationTime: { home: null, away: null } };
    const result = seasonResult([{ ...final, scores }], ranking(standings), capturedAt);
    expect(result).toBe("Sezon się skończył.");
  });

  it("names the winner after a walkover, which gives no points", () => {
    const walkover = {
      ...homeMatch(1, "Barcelona", "2027-06-05T19:00:00Z", MatchState.Awarded),
      tournamentRound: TournamentStage.Final,
    };
    expect(seasonResult([walkover], ranking(standings), capturedAt)).toContain("Wygrywa Daria");
  });

  it("says nothing before the end of the final", () => {
    const live = { ...final, status: { ...final.status, state: MatchState.Live } };
    expect(seasonResult([live], ranking(standings), capturedAt)).toBeUndefined();
    const semiFinal = { ...final, tournamentRound: TournamentStage.SemiFinal };
    expect(seasonResult([semiFinal], ranking(standings), capturedAt)).toBeUndefined();
  });
});
