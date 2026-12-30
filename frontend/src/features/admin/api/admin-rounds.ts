import { z } from "zod";
import { footballMonitorSchema } from "./football-monitor";
import { HttpStatus, isAccessDeniedStatus } from "@/lib/http-status";
import { checkLoginLimit } from "@/lib/login-limit";
import { requestSignal } from "@/lib/request-signal";
import { activeSeasonSchema } from "@/features/matches/api/active-season";
import {
  matchesRankingScope,
  playerRankingSchema,
  rankingScopeParams,
  type RankingScope,
} from "@/features/ranking/api/player-ranking";

export const ADMIN_USERNAME = "admin";

export enum RoundStatus {
  Draft = "DRAFT",
  Published = "PUBLISHED",
}

export enum RoundConflictCode {
  StaleDraft = "STALE_DRAFT",
  MatchStarted = "MATCH_STARTED",
  NoConfirmedKickoff = "NO_CONFIRMED_KICKOFF",
}

export enum SyncAttemptOutcome {
  Succeeded = "SUCCEEDED",
  Failed = "FAILED",
}

export enum ManualSyncKind {
  Details = "DETAILS",
  Results = "RESULTS",
  Standings = "STANDINGS",
}

export enum ManualSyncState {
  Queued = "QUEUED",
  Running = "RUNNING",
  Succeeded = "SUCCEEDED",
  Failed = "FAILED",
  Limited = "LIMITED",
}

const seasonSchema = z.object({ code: z.string().min(1), name: z.string().min(1) });
const roundConflictSchema = z.object({ code: z.enum(RoundConflictCode) });
const sessionSchema = z.object({ authenticated: z.boolean(), csrfToken: z.string().min(1) });
const instant = z.iso.datetime({ offset: true });
const seasonSyncStatusSchema = z.object({
  staleFixtures: z.int().nonnegative().optional(),
  skippedFixtures: z
    .object({ count: z.int().nonnegative(), matches: z.array(z.string().min(1)) })
    .optional(),
  monitor: footballMonitorSchema.optional(),
  lastSuccessfulAt: instant.nullable(),
  lastAttempt: z
    .object({ startedAt: instant, finishedAt: instant, outcome: z.enum(SyncAttemptOutcome) })
    .nullable(),
  manual: z
    .object({
      available: z.boolean(),
      requests: z.array(
        z.object({
          kind: z.enum(ManualSyncKind),
          state: z.enum(ManualSyncState),
          changedAt: instant,
        }),
      ),
    })
    .optional(),
});
const fixtureSchema = z.object({
  id: z.guid(),
  kickoffAt: instant.nullable(),
  homeTeam: z.string().min(1),
  awayTeam: z.string().min(1),
});
const groupSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  tournamentRound: z.string().min(1),
  matches: z.array(fixtureSchema),
  assignedRoundId: z.guid().nullable(),
  warning: z.string().nullish(),
});
const calendarPhaseSchema = z.object({
  tournamentRound: z.string().min(1),
  label: z.string().min(1),
  dates: z.array(z.iso.date()),
});
const roundSchema = z.object({
  id: z.guid(),
  number: z.number().int().positive(),
  name: z.string().min(1),
  status: z.enum(RoundStatus),
  groupKeys: z.array(z.string().min(1)),
  matchCount: z.number().int().nonnegative(),
  publishedAt: instant.nullable(),
  awaitingFinal: z.boolean(),
  pendingFinalMatch: fixtureSchema.nullable(),
  firstKickoffAt: instant.nullish(),
});
const proposalSchema = z.object({
  draftId: z.guid().nullable(),
  number: z.number().int().positive(),
  groupKeys: z.array(z.string().min(1)),
  firstKickoffAt: instant.nullable(),
  obstacle: z.string().nullable(),
});
const workspaceSchema = z.object({
  season: seasonSchema,
  nextNumber: z.number().int().positive(),
  groups: z.array(groupSchema),
  rounds: z.array(roundSchema),
  calendar: z.array(calendarPhaseSchema).default([]),
  proposal: proposalSchema.nullish(),
  noProposalReason: z.string().nullish(),
  problems: z.array(z.object({ message: z.string().min(1), urgent: z.boolean() })).default([]),
  remindersEnabled: z.boolean().optional(),
  remindersProblem: z.string().nullish(),
});

export type AdminSession = z.infer<typeof sessionSchema>;
export type AdminSeason = z.infer<typeof seasonSchema>;
export type SeasonSyncStatus = z.infer<typeof seasonSyncStatusSchema>;
export type AdminRound = z.infer<typeof roundSchema>;
export type MatchGroup = z.infer<typeof groupSchema>;
export type RoundWorkspace = z.infer<typeof workspaceSchema>;
export type RoundProposal = z.infer<typeof proposalSchema>;
export type GroupSelection = { key: string; matchIds: string[] };
export type SaveDraft = {
  seasonCode: string;
  number: number;
  groups: GroupSelection[];
};

/** Warnings of the selected blocks, ready to be put after another sentence. */
export function groupWarnings(groups: readonly MatchGroup[]): string {
  return groups
    .flatMap(({ label, warning }) => (warning ? [` Uwaga, ${label}: ${warning}`] : []))
    .join("");
}

/** The server rejects a request whose matches differ from the current schedule. */
export function selectGroups(groups: readonly MatchGroup[]): GroupSelection[] {
  return groups.map(({ key, matches }) => ({ key, matchIds: matches.map(({ id }) => id) }));
}

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: RoundConflictCode,
  ) {
    super("Nie udało się wykonać operacji w panelu.");
  }
}

export function isAdminSessionError(error: unknown): boolean {
  return error instanceof AdminApiError && isAccessDeniedStatus(error.status);
}

async function request(path: string, options?: RequestInit): Promise<Response> {
  const response = await fetch(`/api/admin/${path}`, {
    cache: "no-store",
    ...options,
    signal: requestSignal(options?.signal),
  });
  if (!response.ok) {
    if (path === "login") checkLoginLimit(response);
    if (response.status === HttpStatus.Conflict) {
      const conflict = roundConflictSchema.safeParse(await response.json().catch(() => null));
      if (conflict.success) throw new AdminApiError(response.status, conflict.data.code);
    }
    throw new AdminApiError(response.status);
  }
  return response;
}

async function read<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  const response = await request(path, { signal, headers: { Accept: "application/json" } });
  return schema.parse(await response.json());
}

function change(
  path: string,
  csrfToken: string,
  method: "POST" | "PUT" | "DELETE",
  body?:
    | URLSearchParams
    | SaveDraft
    | { groups: GroupSelection[] }
    | { matchId: string }
    | { seasonCode: string },
) {
  return request(path, {
    method,
    headers: {
      "X-CSRF-TOKEN": csrfToken,
      ...(body && !(body instanceof URLSearchParams) ? { "Content-Type": "application/json" } : {}),
    },
    body: body instanceof URLSearchParams ? body : body && JSON.stringify(body),
  });
}

export const adminApi = {
  session: (signal?: AbortSignal) => read("session", sessionSchema, signal),
  seasons: (signal?: AbortSignal) => read("rounds/seasons", z.array(seasonSchema), signal),
  seasonSyncStatus: (seasonCode: string, signal?: AbortSignal) =>
    read(`seasons/${encodeURIComponent(seasonCode)}/sync-status`, seasonSyncStatusSchema, signal),
  queueManualSync: (csrfToken: string, seasonCode: string, kind: ManualSyncKind) =>
    change(`seasons/${encodeURIComponent(seasonCode)}/sync-status/${kind}`, csrfToken, "POST"),
  setActiveSeason: async (csrfToken: string, seasonCode: string) => {
    const response = await change("seasons/active", csrfToken, "PUT", { seasonCode });
    const active = activeSeasonSchema.parse(await response.json());
    if (active.seasonCode !== seasonCode) throw new Error("Unexpected active season");
    return active;
  },
  rounds: async (seasonCode: string, signal?: AbortSignal) => {
    const workspace = await read(
      `rounds?${new URLSearchParams({ season: seasonCode })}`,
      workspaceSchema,
      signal,
    );
    if (workspace.season.code !== seasonCode) throw new Error("Unexpected round workspace season");
    return workspace;
  },
  ranking: async (seasonCode: string, scope: RankingScope, signal?: AbortSignal) => {
    const query = rankingScopeParams(scope).toString();
    const path = `seasons/${encodeURIComponent(seasonCode)}/ranking`;
    const ranking = await read(query ? `${path}?${query}` : path, playerRankingSchema, signal);
    if (!matchesRankingScope(ranking, scope)) throw new Error("Nieprawidłowy zakres rankingu.");
    return ranking;
  },
  login: (csrfToken: string, password: string) =>
    change("login", csrfToken, "POST", new URLSearchParams({ username: ADMIN_USERNAME, password })),
  logout: (csrfToken: string) => change("logout", csrfToken, "POST"),
  save: (csrfToken: string, draft: SaveDraft) => change("rounds", csrfToken, "POST", draft),
  // A repeated request returns the round that already exists, possibly under another number.
  approve: async (csrfToken: string, round: SaveDraft) => {
    const response = await change("rounds/approve", csrfToken, "POST", round);
    return roundSchema.parse(await response.json());
  },
  publish: async (csrfToken: string, id: string, groups: GroupSelection[]) => {
    const response = await change(`rounds/${id}/publish`, csrfToken, "POST", { groups });
    return roundSchema.parse(await response.json());
  },
  discard: (csrfToken: string, id: string) => change(`rounds/${id}`, csrfToken, "DELETE"),
  attachFinal: (csrfToken: string, id: string, matchId: string) =>
    change(`rounds/${id}/final`, csrfToken, "POST", { matchId }),
};
