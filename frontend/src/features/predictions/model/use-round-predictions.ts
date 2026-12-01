import { useEffect, useRef, useState } from "react";
import { PlayerAccountError } from "@/features/account/api/player-account";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import { canEditPrediction, canRevealPrediction } from "./prediction-availability";
import { PredictionWriteStatus, type PredictionFeedback } from "./prediction-status";
import {
  draftChanged,
  draftFromScore,
  type PredictionDraft,
  type PredictionScore,
} from "./prediction-score";
import {
  fetchPlayerPredictions,
  savePlayerPredictions,
  withdrawPlayerPrediction,
  withdrawPlayerPredictions,
  type MatchPredictionOutcome,
  type PredictionParticipants,
  type PredictionRejection,
  type ScoredPlayerPrediction,
  type SubmittedPrediction,
} from "../api/player-predictions";

type ServerClock = { time: number; receivedAt: number };
type MatchRejection = PredictionParticipants & {
  reason: PredictionRejection["reason"];
  kickoffAt: string | null;
};
type SavedPrediction = PredictionScore &
  Partial<PredictionParticipants> & {
    points: number | null;
    provisionalPoints?: number;
    requiresConfirmation?: boolean;
  };
type MatchDraft = PredictionParticipants & { score: PredictionDraft };

type RoundEditor = {
  saved: Record<string, SavedPrediction>;
  outcomeCounts: Record<string, MatchPredictionOutcome>;
  outcomesCheckedAt: number | null;
  drafts: Record<string, MatchDraft>;
  rejected: Record<string, MatchRejection>;
  clock: ServerClock | null;
  loading: boolean;
  loadError: boolean;
  saving: boolean;
  withdrawing: string | null;
  feedback?: PredictionFeedback;
};

const emptyEditor: RoundEditor = {
  saved: {},
  outcomeCounts: {},
  outcomesCheckedAt: null,
  drafts: {},
  rejected: {},
  clock: null,
  loading: true,
  loadError: false,
  saving: false,
  withdrawing: null,
};

function sessionRejected(error: unknown) {
  return error instanceof PlayerAccountError && (error.status === 401 || error.status === 403);
}

function serverClock(time: string): ServerClock {
  return { time: Date.parse(time), receivedAt: performance.now() };
}

function serverTimeNow(clock: ServerClock) {
  return clock.time + performance.now() - clock.receivedAt;
}

export function predictionParticipants(match: FootballMatch): PredictionParticipants {
  return { homeTeamId: match.homeTeam.id, awayTeamId: match.awayTeam.id };
}

function matchesParticipants(participants: Partial<PredictionParticipants>, match: FootballMatch) {
  return (
    participants.homeTeamId === match.homeTeam.id && participants.awayTeamId === match.awayTeam.id
  );
}

function currentSaved(saved: SavedPrediction | undefined, match: FootballMatch) {
  if (!saved || saved.requiresConfirmation) return null;
  if (saved.homeTeamId === undefined && saved.awayTeamId === undefined) return saved;
  return matchesParticipants(saved, match) ? saved : null;
}

function savedScores(predictions: ScoredPlayerPrediction[]): Record<string, SavedPrediction> {
  return Object.fromEntries(
    predictions.map(({ matchId, homeGoals, awayGoals, ...details }) => [
      matchId,
      { home: homeGoals, away: awayGoals, ...details },
    ]),
  );
}

export function currentRejection(editor: RoundEditor, match: FootballMatch) {
  const rejection = editor.rejected[match.id];
  return rejection?.kickoffAt === match.kickoffAt && matchesParticipants(rejection, match)
    ? rejection.reason
    : undefined;
}

export function editableMatch(editor: RoundEditor, match: FootballMatch, serverTime: number) {
  return canEditPrediction(match, serverTime) && !currentRejection(editor, match);
}

export function useRoundPredictions(
  roundId: string,
  matches: readonly FootballMatch[],
  active: boolean,
  csrfToken: string,
  refreshSession: () => void,
  refreshFixtures: () => void,
) {
  const [editors, setEditors] = useState<Record<string, RoundEditor>>({});
  const [kickoffRefresh, setKickoffRefresh] = useState(0);
  const pendingWrites = useRef(new Set<string>());
  const savedVersions = useRef(new Map<string, number>());
  const checkedFixtures = useRef(new Map<string, readonly FootballMatch[]>());
  const editor = editors[roundId] ?? emptyEditor;
  const { clock, outcomesCheckedAt, loading, loadError, saving } = editor;
  const now = useRoundServerTime(clock, matches, active);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const version = savedVersions.current.get(roundId);
    const canApply = () =>
      !controller.signal.aborted && version === savedVersions.current.get(roundId);
    setEditors((previous) => ({
      ...previous,
      [roundId]: { ...(previous[roundId] ?? emptyEditor), loading: true, loadError: false },
    }));
    fetchPlayerPredictions(roundId, controller.signal)
      .then((result) => {
        if (!canApply()) return;
        const clock = serverClock(result.serverNow);
        const saved = savedScores(result.predictions);
        const outcomeCounts = Object.fromEntries(
          result.outcomeCounts.map((counts) => [counts.matchId, counts]),
        );
        const refreshedFixtures = checkedFixtures.current.get(roundId) !== matches;
        checkedFixtures.current.set(roundId, matches);
        setEditors((previous) => ({
          ...previous,
          [roundId]: {
            ...previous[roundId],
            saved,
            outcomeCounts,
            outcomesCheckedAt: clock.time,
            clock,
            rejected: refreshedFixtures ? {} : previous[roundId].rejected,
            loading: false,
            loadError: false,
          },
        }));
      })
      .catch((error: unknown) => {
        if (!canApply()) return;
        setEditors((previous) => ({
          ...previous,
          [roundId]: {
            ...previous[roundId],
            clock: sessionRejected(error) ? null : previous[roundId].clock,
            outcomeCounts: sessionRejected(error) ? {} : previous[roundId].outcomeCounts,
            loading: false,
            loadError: true,
          },
        }));
      });
    return () => controller.abort();
  }, [active, kickoffRefresh, matches, roundId]);

  useEffect(() => {
    if (!active || outcomesCheckedAt === null || loading || loadError || saving) return;
    if (checkedFixtures.current.get(roundId) !== matches) return;
    const revealedSinceRead = matches.some(
      (match) => canRevealPrediction(match, now) && !canRevealPrediction(match, outcomesCheckedAt),
    );
    if (revealedSinceRead) setKickoffRefresh((previous) => previous + 1);
  }, [active, loading, loadError, matches, now, outcomesCheckedAt, roundId, saving]);

  function updateDraft(match: FootballMatch, draft: PredictionDraft) {
    const matchId = match.id;
    setEditors((previous) => {
      const current = previous[roundId] ?? emptyEditor;
      const drafts = { ...current.drafts };
      if (
        !draftChanged(draft, currentSaved(current.saved[matchId], match)) &&
        !current.saving &&
        !current.loading &&
        !current.loadError
      ) {
        delete drafts[matchId];
      } else {
        drafts[matchId] = { score: draft, ...predictionParticipants(match) };
      }
      return { ...previous, [roundId]: { ...current, drafts, feedback: undefined } };
    });
  }

  function beginWrite(withdrawing: string | null = null) {
    if (!active || editor.loading || editor.loadError || pendingWrites.current.has(roundId)) {
      return false;
    }
    pendingWrites.current.add(roundId);
    setEditors((previous) => ({
      ...previous,
      [roundId]: { ...previous[roundId], saving: true, withdrawing, feedback: undefined },
    }));
    return true;
  }

  function resetDrafts() {
    setEditors((previous) => {
      const current = previous[roundId];
      if (!active || !current?.clock || current.saving || current.loading || current.loadError) {
        return previous;
      }
      const currentTime = serverTimeNow(current.clock);
      const drafts = { ...current.drafts };
      for (const match of matches) {
        if (editableMatch(current, match, currentTime)) delete drafts[match.id];
      }
      return {
        ...previous,
        [roundId]: { ...current, drafts, feedback: { kind: "drafts-reset" } },
      };
    });
  }

  function refreshAfterUnknownWrite(
    error: unknown,
    operation: Extract<PredictionFeedback, { kind: "write-unconfirmed" }>["operation"],
  ) {
    savedVersions.current.set(roundId, (savedVersions.current.get(roundId) ?? 0) + 1);
    setEditors((previous) => ({
      ...previous,
      [roundId]: {
        ...previous[roundId],
        saving: false,
        withdrawing: null,
        loading: true,
        feedback: sessionRejected(error)
          ? { kind: "session-refresh" }
          : { kind: "write-unconfirmed", operation },
      },
    }));
    // Read the stored scores again, since the request may have committed before the response was lost.
    refreshSession();
  }

  async function save(predictions: SubmittedPrediction[]) {
    if (!predictions.length || !beginWrite()) return;
    try {
      const result = await savePlayerPredictions(roundId, csrfToken, predictions);
      const clock = serverClock(result.serverNow);
      const submitted = new Map(predictions.map((prediction) => [prediction.matchId, prediction]));
      const saved = savedScores(
        result.saved.map((prediction) => {
          const participants = submitted.get(prediction.matchId);
          return {
            ...prediction,
            homeTeamId: participants?.homeTeamId,
            awayTeamId: participants?.awayTeamId,
            points: null,
          };
        }),
      );
      savedVersions.current.set(roundId, (savedVersions.current.get(roundId) ?? 0) + 1);
      setEditors((previous) => {
        const current = previous[roundId];
        const drafts = { ...current.drafts };
        for (const [id, score] of Object.entries(saved)) {
          const draft = drafts[id];
          if (
            draft &&
            draft.homeTeamId === score.homeTeamId &&
            draft.awayTeamId === score.awayTeamId &&
            !draftChanged(draft.score, score)
          )
            delete drafts[id];
        }
        const rejected = { ...current.rejected };
        for (const { matchId, reason } of result.rejected) {
          const match = matches.find(({ id }) => id === matchId);
          if (match)
            rejected[matchId] = {
              reason,
              kickoffAt: match.kickoffAt,
              ...predictionParticipants(match),
            };
        }
        return {
          ...previous,
          [roundId]: {
            ...current,
            drafts,
            saved: { ...current.saved, ...saved },
            rejected,
            clock,
            loading: false,
            loadError: false,
            saving: false,
            feedback: {
              kind: "saved",
              saved: result.saved.length,
              rejected: result.rejected.length,
            },
          },
        };
      });
      if (
        result.rejected.some(({ reason }) => reason === PredictionWriteStatus.ParticipantsChanged)
      ) {
        refreshFixtures();
      }
    } catch (error) {
      refreshAfterUnknownWrite(error, "save");
    } finally {
      pendingWrites.current.delete(roundId);
    }
  }

  async function withdraw(match: FootballMatch) {
    await submitWithdrawal([match], false);
  }

  async function withdrawMany(selected: readonly FootballMatch[]) {
    await submitWithdrawal(selected, true);
  }

  async function submitWithdrawal(selected: readonly FootballMatch[], batch: boolean) {
    const savedMatches = selected.filter((match) => currentSaved(editor.saved[match.id], match));
    const first = savedMatches[0];
    if (!first || !beginWrite(first.id)) return;
    try {
      const matchById = new Map(savedMatches.map((match) => [match.id, match]));
      const response = batch
        ? await withdrawPlayerPredictions(roundId, [...matchById.keys()], csrfToken)
        : await withdrawPlayerPrediction(roundId, first.id, csrfToken).then(
            ({ status, serverNow }) => ({ results: [{ matchId: first.id, status }], serverNow }),
          );
      const { results, serverNow } = response;
      const clock = serverClock(serverNow);
      savedVersions.current.set(roundId, (savedVersions.current.get(roundId) ?? 0) + 1);
      setEditors((previous) => {
        const current = previous[roundId];
        const saved = { ...current.saved };
        const drafts = { ...current.drafts };
        const rejected = { ...current.rejected };
        let withdrawn = 0;
        for (const { matchId, status } of results) {
          if (status === PredictionWriteStatus.Withdrawn) {
            if (drafts[matchId] && !draftChanged(drafts[matchId].score, saved[matchId])) {
              delete drafts[matchId];
            }
            delete saved[matchId];
            delete rejected[matchId];
            withdrawn += 1;
          } else if (matchById.has(matchId)) {
            const match = matchById.get(matchId)!;
            rejected[matchId] = {
              reason: status,
              kickoffAt: match.kickoffAt,
              ...predictionParticipants(match),
            };
          }
        }
        const status = results[0].status;
        const feedback: PredictionFeedback = batch
          ? { kind: "batch-withdrawn", withdrawn, missed: results.length - withdrawn }
          : status === PredictionWriteStatus.Withdrawn
            ? { kind: "withdrawn" }
            : { kind: "withdrawal-rejected", reason: status };
        return {
          ...previous,
          [roundId]: {
            ...current,
            saved,
            drafts,
            rejected,
            clock,
            loading: false,
            loadError: false,
            saving: false,
            withdrawing: null,
            feedback,
          },
        };
      });
    } catch (error) {
      refreshAfterUnknownWrite(error, batch ? "batch-withdraw" : "withdraw");
    } finally {
      pendingWrites.current.delete(roundId);
    }
  }

  return {
    editor,
    now,
    entry: (match: FootballMatch) => {
      const stored = editor.saved[match.id];
      const saved = currentSaved(stored, match);
      const draft = editor.drafts[match.id];
      return {
        saved,
        previous: saved ? undefined : stored,
        draft: draft && matchesParticipants(draft, match) ? draft.score : draftFromScore(saved),
      };
    },
    updateDraft,
    resetDrafts,
    save,
    withdraw,
    withdrawMany,
  };
}

const MAX_TIMEOUT_MS = 2_147_483_647;

function useRoundServerTime(
  clock: ServerClock | null,
  matches: readonly FootballMatch[],
  active: boolean,
) {
  const [reading, setReading] = useState<{ clock: ServerClock; time: number }>();
  useEffect(() => {
    if (!active || !clock) return;
    const currentClock = clock;
    let timer: number | undefined;
    function update() {
      const time = serverTimeNow(currentClock);
      setReading({ clock: currentClock, time });
      const nextKickoff = matches.reduce((next, match) => {
        if (!match.kickoffAt || match.status.state !== MatchState.Scheduled) return next;
        const kickoff = Date.parse(match.kickoffAt);
        return kickoff > time ? Math.min(next, kickoff) : next;
      }, Infinity);
      if (Number.isFinite(nextKickoff)) {
        timer = window.setTimeout(update, Math.min(MAX_TIMEOUT_MS, Math.ceil(nextKickoff - time)));
      }
    }
    update();
    return () => window.clearTimeout(timer);
  }, [active, clock, matches]);
  return reading && reading.clock === clock ? reading.time : (clock?.time ?? Infinity);
}
