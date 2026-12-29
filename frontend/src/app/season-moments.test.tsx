import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HomePage } from "@/features/home/HomePage";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchesPage } from "@/features/matches/components/MatchesPage";
import { TournamentStage } from "@/features/matches/model/competition-stage";
import { homeRound, homeSeason, inExtraTime, playerId, serveHome } from "@/test/home-server";
import { mockIntersectionObserver } from "@/test/mock-intersection-observer";
import { mockWebSocket } from "@/test/mock-web-socket";
import { seasonSchedule } from "@/test/season-schedule";

const { League, KnockoutPlayOff, RoundOf16, Final } = TournamentStage;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  mockWebSocket();
  mockIntersectionObserver();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Each matchday of the league and each knockout stage makes one betting round. */
function publishedRounds(matches: readonly FootballMatch[]) {
  const names = [...new Set(matches.map(({ tournamentRound }) => tournamentRound))];
  return names
    .map((name, index) =>
      homeRound(
        index + 1,
        matches.filter(({ tournamentRound }) => tournamentRound === name),
      ),
    )
    .reverse();
}

type Moment = {
  moment: string;
  now: string;
  /** The last stage with known pairs. */
  drawn: TournamentStage;
  /** The organiser publishes a round later than its pairs are known. */
  unpublished?: TournamentStage;
  extraTime?: boolean;
  start: RegExp[];
  /** The notice about the season above the matches. */
  competitions: RegExp | null;
};

it.each<Moment>([
  {
    moment: "matchday 8",
    now: "2027-01-27T20:30:00Z",
    drawn: League,
    start: [/Na żywo: 4\. miejsce/, /Teraz grają.*Celtic/],
    competitions: null,
  },
  {
    moment: "the break before the play-off draw",
    now: "2027-01-28T09:00:00Z",
    drawn: League,
    start: [/Teraz nie ma meczów do typowania\./],
    competitions: /trwa\. Terminów następnych meczów jeszcze nie ma\./,
  },
  {
    moment: "the days after the draw",
    now: "2027-01-30T09:00:00Z",
    drawn: KnockoutPlayOff,
    start: [/Brakuje 2 typów/],
    competitions: /trwa\. Następne mecze 16 lutego\./,
  },
  {
    moment: "the play-offs between their legs",
    now: "2027-02-18T09:00:00Z",
    drawn: KnockoutPlayOff,
    start: [/Brakuje 1 typu/],
    competitions: null,
  },
  {
    moment: "the break before the round of 16",
    now: "2027-02-25T09:00:00Z",
    drawn: RoundOf16,
    unpublished: RoundOf16,
    start: [/Teraz nie ma meczów do typowania\./],
    competitions: /trwa\. Następne mecze 9 marca\./,
  },
  {
    moment: "the break before the final",
    now: "2027-05-06T09:00:00Z",
    drawn: Final,
    start: [/Brakuje 1 typu/],
    competitions: /trwa\. Finał 5 czerwca\./,
  },
  {
    moment: "extra time of the final",
    now: "2027-06-05T20:58:00Z",
    drawn: Final,
    extraTime: true,
    start: [/Na żywo: 4\. miejsce/, /Twój typ 1 : 1, 10 pkt za wynik po 90 min \(1 : 1\)/],
    competitions: null,
  },
  {
    moment: "the day after the final",
    now: "2027-06-06T09:00:00Z",
    drawn: Final,
    start: [/Sezon się skończył\. Wygrywa Daria, 60 pkt\./],
    competitions: /archiwum\. Przeglądasz historyczne mecze i wyniki\./,
  },
])("tells what is going on during $moment", async (season) => {
  vi.setSystemTime(new Date(season.now));
  let matches = seasonSchedule(season.now, season.drawn);
  if (season.extraTime) {
    matches = matches.map((match) =>
      match.tournamentRound === Final ? inExtraTime(match, [1, 1], [2, 1]) : match,
    );
  }
  const pick = { matchId: matches.at(-1)!.id, homeGoals: 1, awayGoals: 1, points: null };
  serveHome({
    rounds: publishedRounds(
      matches.filter(({ tournamentRound }) => tournamentRound !== season.unpublished),
    ),
    shared: [
      {
        id: playerId(1),
        displayName: "Ala",
        isCurrentPlayer: true,
        predictions: season.extraTime ? [{ ...pick, provisionalPoints: 10 }] : [],
      },
    ],
  });
  const page = () => screen.getByRole("main").textContent?.replaceAll("\u00a0", " ");

  render(<HomePage seasonCode={homeSeason} />);
  for (const sentence of season.start) await waitFor(() => expect(page()).toMatch(sentence));
  if (!season.start.some((sentence) => sentence.source.includes("skończył"))) {
    expect(page()).not.toContain("Sezon się skończył");
  }
  cleanup();

  vi.stubGlobal("fetch", async () =>
    Response.json({
      season: {
        id: "10000000-0000-4000-8000-000000000001",
        code: homeSeason,
        name: "Sezon testowy",
        startYear: 2026,
      },
      competition: {
        id: "20000000-0000-4000-8000-000000000001",
        code: "sample",
        name: "Liga Mistrzów",
        logoUrl: null,
      },
      fixturesCapturedAt: season.now,
      matches,
    }),
  );
  render(<MatchesPage seasonCode={homeSeason} />);
  await screen.findByRole("heading", { name: "Mecze sezonu", hidden: true });
  await screen.findByText(/Liga Mistrzów · sezon 2026\/27/);
  if (season.competitions) expect(page()).toMatch(season.competitions);
  else expect(page()).not.toMatch(/Sezon 2026\/27/);
});
