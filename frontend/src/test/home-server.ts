import { vi } from "vitest";
import type { PlayerSession } from "@/features/account/api/player-account";
import type { RoundRecap } from "@/features/home/api/round-recap";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { FinishType, MatchState } from "@/features/matches/model/match-status";
import type { PlayersPredictions } from "@/features/players-predictions/api/players-predictions";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";

export const homeSeason = "sample-2026";
const id = (group: number, number: number) =>
  `${group}0000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
export const roundId = (number: number) => id(4, number);
export const matchId = (number: number) => id(3, number);
export const playerId = (number: number) => id(7, number);

export const guest: PlayerSession = { authenticated: false, player: null, csrfToken: "guest" };
export const signedIn: PlayerSession = {
  authenticated: true,
  csrfToken: "player-csrf",
  player: { id: playerId(1), displayName: "Ala", email: "ala@example.test" },
};

const none = { home: null, away: null };

export function homeMatch(
  number: number,
  home: string,
  kickoffAt: string,
  state = MatchState.Scheduled,
  goals?: [number, number],
): FootballMatch {
  const score = goals ? { home: goals[0], away: goals[1] } : none;
  const finished = state === MatchState.Finished;
  return {
    id: matchId(number),
    tournamentRound: null,
    kickoffAt,
    status: {
      state,
      finishType: finished ? FinishType.RegulationTime : null,
      elapsedMinutes: state === MatchState.Live ? 30 : null,
      extraMinutes: null,
    },
    homeTeam: { id: id(5, number), name: home, logoUrl: null },
    awayTeam: { id: id(6, number), name: "Milan", logoUrl: null },
    scores: {
      total: score,
      regulationTime: finished ? score : none,
      halfTime: none,
      extraTime: none,
      penalties: none,
    },
    homeWinner: null,
    awayWinner: null,
  };
}

/** Extra time of a knockout match. Points still count the score after 90 minutes. */
export function inExtraTime(
  match: FootballMatch,
  regulationTime: [number, number],
  total: [number, number],
): FootballMatch {
  const pair = ([home, away]: [number, number]) => ({ home, away });
  return {
    ...match,
    status: { ...match.status, state: MatchState.Live, elapsedMinutes: 105 },
    scores: { ...match.scores, regulationTime: pair(regulationTime), total: pair(total) },
  };
}

export function homeRound(number: number, matches: FootballMatch[]) {
  return {
    id: roundId(number),
    number,
    name: `Runda ${number}`,
    publishedAt: "2026-10-01T10:00:00Z",
    awaitingFinal: false,
    matches,
  };
}

/** Ala (1) is fourth by default. Bartek is 2 points ahead, Celina 5 behind. */
export function rankingEntry(
  position: number,
  number: number,
  displayName: string,
  points: number,
): PlayerRanking["entries"][number] {
  return {
    position,
    playerId: playerId(number),
    displayName,
    points,
    latestRoundPoints: 9,
    exactScores: 1,
    correctOutcomes: 3,
    settledPredictions: 8,
    isCurrentPlayer: number === 1,
  };
}

export const standings = [
  rankingEntry(1, 4, "Daria", 60),
  rankingEntry(2, 5, "Ewa", 50),
  rankingEntry(3, 2, "Bartek", 42),
  rankingEntry(4, 1, "Ala", 40),
  rankingEntry(5, 3, "Celina", 35),
];

type HomeState = {
  session: PlayerSession;
  rounds: PublishedRounds["rounds"];
  ranking: Partial<PlayerRanking>;
  recap: RoundRecap | null;
  shared: PlayersPredictions["players"];
  /** The signed-in player's saved picks, by match. */
  saved: Record<string, [number, number]>;
  /** When the provider last answered. By default a minute ago. */
  capturedAt?: string;
  /** How far the clock of the server is ahead of this device, in minutes. */
  serverAheadBy?: number;
  failing: ("session" | "rounds" | "ranking" | "recap" | "shared" | "picks" | "save")[];
};

/** Answers the requests Start makes. Change the returned state between refreshes. */
export function serveHome(initial: Partial<HomeState> = {}) {
  const state: HomeState = {
    session: signedIn,
    rounds: [],
    ranking: {},
    recap: null,
    shared: [],
    saved: {},
    failing: [],
    ...initial,
  };
  const requests: { path: string; init?: RequestInit }[] = [];
  let writes = 0;

  function respond(source: HomeState["failing"][number], body: unknown) {
    if (state.failing.includes(source)) return new Response(null, { status: 503 });
    const { serverAheadBy } = state;
    if (serverAheadBy === undefined) return Response.json(body);
    const date = new Date(Date.now() + serverAheadBy * 60_000).toUTCString();
    return Response.json(body, { headers: { Date: date } });
  }

  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    requests.push({ path, init });
    const now = new Date().toISOString();
    const fixturesCapturedAt = state.capturedAt ?? new Date(Date.now() - 60_000).toISOString();
    if (path === "/api/v1/player/session") return respond("session", state.session);
    if (/\/seasons\/[^/]+\/betting-rounds$/.test(path)) {
      return respond("rounds", {
        season: { id: id(1, 1), code: homeSeason, name: "Sezon testowy", startYear: 2026 },
        competition: { id: id(2, 1), code: "sample", name: "Liga Mistrzów", logoUrl: null },
        fixturesCapturedAt,
        fixturesRevision: 1,
        rounds: state.rounds,
      });
    }
    if (/\/seasons\/[^/]+\/ranking$/.test(path)) {
      const entries = state.ranking.entries ?? standings;
      return respond("ranking", {
        seasonName: "Sezon testowy",
        rounds: [],
        roundId: null,
        fixturesCapturedAt,
        ...state.ranking,
        entries: state.session.authenticated
          ? entries
          : entries.map(({ playerId: _, ...entry }) => ({ ...entry, isCurrentPlayer: false })),
      });
    }
    if (path.endsWith("/round-recap")) return respond("recap", { recap: state.recap });
    if (path.endsWith("/players-predictions")) {
      const round = path.split("/").at(-2);
      return respond("shared", { roundId: round, serverNow: now, players: state.shared });
    }
    if (path.endsWith("/predictions")) {
      if (init?.method === "POST") {
        if (state.failing.includes("save")) return new Response(null, { status: 503 });
        const { predictions } = JSON.parse(String(init.body)) as {
          predictions: { matchId: string; homeGoals: number; awayGoals: number }[];
        };
        writes += 1;
        const saved = predictions.map((pick) => ({ ...pick, revision: id(8, 100 + writes) }));
        for (const pick of saved) state.saved[pick.matchId] = [pick.homeGoals, pick.awayGoals];
        return Response.json({ saved, rejected: [], serverNow: now });
      }
      return respond("picks", {
        serverNow: now,
        predictions: Object.entries(state.saved).map(([match, [homeGoals, awayGoals]]) => ({
          matchId: match,
          homeGoals,
          awayGoals,
          points: null,
          revision: id(8, 1),
        })),
      });
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  return {
    state,
    requests,
    countRequests: (ending: string) => requests.filter(({ path }) => path.endsWith(ending)).length,
  };
}
