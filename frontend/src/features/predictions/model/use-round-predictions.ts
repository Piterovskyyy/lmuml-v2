import { useEffect, useRef, useState } from "react";
import { HttpStatus, isAccessDeniedStatus } from "@/lib/http-status";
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
  type PredictionWithdrawal,
  type ScoredPlayerPrediction,
  type SubmittedPrediction,
} from "../api/player-predictions";
import { useTokenRenewal } from "../api/use-token-renewal";
import { useRoundDrafts, type RoundDrafts } from "./round-draft-store";

type ServerClock = { time: number; receivedAt: number };
type MatchRejection = PredictionParticipants & {
  reason: PredictionRejection["reason"];
  kickoffAt: string | null;
};
type SavedPrediction = PredictionScore &
  Partial<PredictionParticipants> &
  Pick<
    ScoredPlayerPrediction,
    "points" | "provisionalPoints" | "requiresConfirmation" | "nextGoal" | "revision"
  >;
type RoundEditor = {
  saved: Record<string, SavedPrediction>;
  outcomeCounts: Record<string, MatchPredictionOutcome>;
  outcomesCheckedAt: number | null;
  rejected: Record<string, MatchRejection>;
  clock: ServerClock | null;
  loading: boolean;
  loadError: boolean;
  saving: boolean;
  withdrawing: string | null;
  recovering?: boolean;
  pendingSave?: readonly SubmittedPrediction[];
  feedback?: PredictionFeedback;
};

const emptyEditor: RoundEditor = {
  saved: {},
  outcomeCounts: {},
  outcomesCheckedAt: null,
  rejected: {},
  clock: null,
  loading: true,
  loadError: false,
  saving: false,
  withdrawing: null,
};

function sessionRejected(error: unknown) {
  return error instanceof PlayerAccountError && isAccessDeniedStatus(error.status);
}

function requiresFixtureRefresh(status: PredictionWriteStatus) {
  return (
    status === PredictionWriteStatus.Locked ||
    status === PredictionWriteStatus.ParticipantsChanged ||
    status === PredictionWriteStatus.NotInRound
  );
}

function serverClock(time: string): ServerClock {
  return { time: Date.parse(time), receivedAt: performance.now() };
}

function serverTimeAt(clock: ServerClock, at = performance.now()) {
  return clock.time + (at - clock.receivedAt);
}

// A response delayed in transit must not move the editor back across kickoff.
function advanceClock(current: ServerClock | null, sample: ServerClock): ServerClock {
  if (!current) return sample;
  return {
    time: Math.max(sample.time, serverTimeAt(current, sample.receivedAt)),
    receivedAt: sample.receivedAt,
  };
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

/** The matches whose current teams have no pick in the answer, or a different score in a draft. */
export function compareWithSaved(
  predictions: ScoredPlayerPrediction[],
  drafts: RoundDrafts,
  matches: readonly FootballMatch[],
) {
  const scores = savedScores(predictions);
  const saved = (match: FootballMatch) => currentSaved(scores[match.id], match);
  return {
    missing: matches.filter((match) => saved(match) === null),
    unsaved: matches.filter((match) => {
      const draft = drafts[match.id];
      return draft && matchesParticipants(draft, match) && draftChanged(draft.score, saved(match));
    }),
  };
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

function checkPendingSave(
  submitted: readonly SubmittedPrediction[],
  saved: RoundEditor["saved"],
  matches: readonly FootballMatch[],
): PredictionFeedback {
  const byId = new Map(matches.map((match) => [match.id, match]));
  const matching = submitted.filter((pick) => {
    const match = byId.get(pick.matchId);
    if (!match || !matchesParticipants(pick, match)) return false;
    const stored = currentSaved(saved[pick.matchId], match);
    return stored?.home === pick.homeGoals && stored.away === pick.awayGoals;
  });
  return { kind: "save-checked", matching: matching.length, total: submitted.length };
}

export function useRoundPredictions(
  playerId: string,
  roundId: string,
  matches: readonly FootballMatch[],
  active: boolean,
  csrfToken: string,
  refreshSession: () => void,
  refreshFixtures: () => void,
) {
  const [editors, setEditors] = useState<Record<string, RoundEditor>>({});
  const [readRequest, setReadRequest] = useState(0);
  const pendingWrites = useRef(new Set<string>());
  const savedVersions = useRef(new Map<string, number>());
  const checkedFixtures = useRef(new Map<string, readonly FootballMatch[]>());
  const sessionRetry = useRef<string | null>(null);
  const write = useTokenRenewal(playerId, csrfToken);
  const draftStore = useRoundDrafts(playerId, roundId);
  const { drafts, read: readDrafts, update: updateDrafts } = draftStore;
  const { savedKey } = draftStore;
  useEffect(() => {
    if (!active) return;
    function savedElsewhere(event: StorageEvent) {
      if (event.key === savedKey && event.newValue !== null)
        setReadRequest((previous) => previous + 1);
    }
    window.addEventListener("storage", savedElsewhere);
    return () => window.removeEventListener("storage", savedElsewhere);
  }, [active, savedKey]);
  const otherEditorWriting = draftStore.writing && !pendingWrites.current.has(roundId);
  const currentEditor = editors[roundId] ?? emptyEditor;
  const editor = otherEditorWriting ? { ...currentEditor, saving: true } : currentEditor;
  const { clock, outcomesCheckedAt, loading, loadError, saving } = editor;
  const now = useRoundServerTime(clock, matches, active);

  useEffect(() => {
    if (!active || !loadError) return;
    window.addEventListener("online", refreshSession);
    return () => window.removeEventListener("online", refreshSession);
  }, [active, loadError, refreshSession]);

  useEffect(() => {
    if (!active || otherEditorWriting) return;
    const controller = new AbortController();
    const version = savedVersions.current.get(roundId);
    const observedDrafts = readDrafts();
    const canApply = () =>
      !controller.signal.aborted && version === savedVersions.current.get(roundId);
    setEditors((previous) => ({
      ...previous,
      [roundId]: { ...(previous[roundId] ?? emptyEditor), loading: true, loadError: false },
    }));
    fetchPlayerPredictions(roundId, playerId, controller.signal)
      .then((result) => {
        if (!canApply()) return;
        sessionRetry.current = null;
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
            feedback: previous[roundId].pendingSave
              ? checkPendingSave(previous[roundId].pendingSave, saved, matches)
              : previous[roundId].feedback,
            recovering: false,
            pendingSave: undefined,
            outcomeCounts,
            // Only the actual read timestamp tells us which picks the server revealed.
            outcomesCheckedAt: clock.time,
            clock: advanceClock(previous[roundId].clock, clock),
            rejected: refreshedFixtures ? {} : previous[roundId].rejected,
            loading: false,
            loadError: false,
          },
        }));
        // A refresh can confirm a save whose response was lost. Keep edits made after the read.
        updateDrafts((current) => {
          let next = current;
          for (const match of matches) {
            const draft = current[match.id];
            if (!draft || draft !== observedDrafts[match.id]) continue;
            if (
              !matchesParticipants(draft, match) ||
              !draftChanged(draft.score, currentSaved(saved[match.id], match))
            ) {
              if (next === current) next = { ...current };
              delete next[match.id];
            }
          }
          return next;
        });
      })
      .catch((error: unknown) => {
        if (!canApply()) return;
        const sessionChanged =
          error instanceof PlayerAccountError &&
          (error.status === HttpStatus.Conflict || error.status === HttpStatus.Unauthorized);
        if (sessionChanged && sessionRetry.current !== roundId) {
          sessionRetry.current = roundId;
          refreshSession();
          return;
        }
        const hideScores =
          sessionChanged || sessionRejected(error) || sessionRetry.current === roundId;
        setEditors((previous) => ({
          ...previous,
          [roundId]: {
            ...previous[roundId],
            clock: hideScores ? null : previous[roundId].clock,
            outcomeCounts: hideScores ? {} : previous[roundId].outcomeCounts,
            loading: false,
            loadError: true,
          },
        }));
      });
    return () => controller.abort();
  }, [
    active,
    readRequest,
    matches,
    otherEditorWriting,
    playerId,
    readDrafts,
    refreshSession,
    roundId,
    updateDrafts,
  ]);

  useEffect(() => {
    if (!active || outcomesCheckedAt === null || loading || loadError || saving) return;
    if (checkedFixtures.current.get(roundId) !== matches) return;
    const revealedSinceRead = matches.some(
      (match) => canRevealPrediction(match, now) && !canRevealPrediction(match, outcomesCheckedAt),
    );
    if (revealedSinceRead) setReadRequest((previous) => previous + 1);
  }, [active, loading, loadError, matches, now, outcomesCheckedAt, roundId, saving]);

  function updateDraft(match: FootballMatch, draft: PredictionDraft) {
    const matchId = match.id;
    updateDrafts((current) => {
      const next = { ...current };
      if (
        !draftChanged(draft, currentSaved(editor.saved[matchId], match)) &&
        !draftStore.isWriting() &&
        !editor.loading &&
        !editor.loadError
      ) {
        delete next[matchId];
      } else {
        const existing = current[matchId];
        next[matchId] = {
          score: draft,
          ...predictionParticipants(match),
          expectedRevision:
            existing && matchesParticipants(existing, match)
              ? existing.expectedRevision
              : (editor.saved[matchId]?.revision ?? null),
        };
      }
      return next;
    });
    setEditors((previous) => {
      const current = previous[roundId];
      return current?.feedback
        ? { ...previous, [roundId]: { ...current, feedback: undefined } }
        : previous;
    });
  }

  function confirmDraft(match: FootballMatch) {
    if (!active || editor.loading || editor.loadError || draftStore.isWriting()) return;
    const displayed = drafts[match.id];
    if (!displayed || !matchesParticipants(displayed, match)) return;
    updateDrafts((current) =>
      current[match.id] === displayed
        ? {
            ...current,
            [match.id]: {
              ...displayed,
              expectedRevision: editor.saved[match.id]?.revision ?? null,
            },
          }
        : current,
    );
  }

  function beginWrite(withdrawing: string | null = null) {
    if (!active || !editor.clock || editor.recovering || pendingWrites.current.has(roundId))
      return false;
    pendingWrites.current.add(roundId);
    if (!draftStore.beginWrite()) {
      pendingWrites.current.delete(roundId);
      return false;
    }
    setEditors((previous) => ({
      ...previous,
      [roundId]: { ...previous[roundId], saving: true, withdrawing, feedback: undefined },
    }));
    return true;
  }

  function resetDrafts() {
    if (!active || !editor.clock || draftStore.isWriting() || editor.loading || editor.loadError) {
      return;
    }
    if (readDrafts() !== drafts) return;
    const currentTime = serverTimeAt(editor.clock);
    updateDrafts((current) => {
      const next = { ...current };
      for (const match of matches) {
        if (editableMatch(editor, match, currentTime)) delete next[match.id];
      }
      return next;
    });
    setEditors((previous) => ({
      ...previous,
      [roundId]: { ...previous[roundId], feedback: { kind: "drafts-reset" } },
    }));
  }

  function refreshAfterUnknownWrite(
    error: unknown,
    action:
      | { kind: "check-save"; predictions: readonly SubmittedPrediction[] }
      | Extract<PredictionFeedback, { kind: "write-unconfirmed" }>,
  ) {
    const recovery = sessionRejected(error) ? { kind: "session-refresh" as const } : action;
    savedVersions.current.set(roundId, (savedVersions.current.get(roundId) ?? 0) + 1);
    setEditors((previous) => ({
      ...previous,
      [roundId]: {
        ...previous[roundId],
        saving: false,
        withdrawing: null,
        loading: true,
        // Preserve the clock for layout only. Keep the form inert until the server confirms the save.
        recovering: true,
        pendingSave: recovery.kind === "check-save" ? recovery.predictions : undefined,
        feedback: recovery.kind === "check-save" ? undefined : recovery,
      },
    }));
    // Read the stored scores again, since the request may have committed before the response was lost.
    refreshSession();
  }

  async function save(predictions: SubmittedPrediction[]) {
    // The server checks the revision and deadline, so a refresh in progress need not delay a save.
    if (!predictions.length || !beginWrite()) return;
    try {
      const result = await write((token) => savePlayerPredictions(roundId, token, predictions));
      const clock = serverClock(result.serverNow);
      const submitted = new Map(predictions.map((prediction) => [prediction.matchId, prediction]));
      const conflicts = result.rejected.filter(
        ({ reason }) => reason === PredictionWriteStatus.PredictionChanged,
      ).length;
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
        const rejected = { ...current.rejected };
        for (const { matchId, reason } of result.rejected) {
          if (reason === PredictionWriteStatus.PredictionChanged) continue;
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
            saved: { ...current.saved, ...saved },
            rejected,
            clock: advanceClock(current.clock, clock),
            loading: conflicts > 0,
            loadError: false,
            saving: false,
            feedback: {
              kind: "saved",
              saved: result.saved.length,
              rejectedMatchIds: result.rejected.map(({ matchId }) => matchId),
              conflicts,
            },
          },
        };
      });
      updateDrafts((current) => {
        let next = current;
        for (const [id, score] of Object.entries(saved)) {
          const draft = current[id];
          if (
            !draft ||
            draft.homeTeamId !== score.homeTeamId ||
            draft.awayTeamId !== score.awayTeamId
          )
            continue;
          if (!draftChanged(draft.score, score)) {
            if (next === current) next = { ...current };
            delete next[id];
          } else if (draft.expectedRevision === submitted.get(id)?.expectedRevision) {
            // A correction typed during this save continues from the version it has just created.
            if (next === current) next = { ...current };
            next[id] = { ...draft, expectedRevision: score.revision ?? null };
          }
        }
        return next;
      });
      // The write can reveal a schedule change before the live update reaches this tab.
      if (result.rejected.some(({ reason }) => requiresFixtureRefresh(reason))) {
        refreshFixtures();
      }
      // This write also discards the answer to a refresh that was still in progress.
      if (conflicts > 0 || editor.loading || editor.loadError) {
        setReadRequest((previous) => previous + 1);
      }
    } catch (error) {
      refreshAfterUnknownWrite(error, { kind: "check-save", predictions });
    } finally {
      pendingWrites.current.delete(roundId);
      draftStore.finishWrite();
    }
  }

  async function submitWithdrawal(selected: PredictionWithdrawal[], batch: boolean) {
    const first = selected[0];
    if (!first || editor.loading || editor.loadError || !beginWrite(first.matchId)) return;
    try {
      const matchById = new Map(matches.map((match) => [match.id, match]));
      const expectedRevisions = new Map(
        selected.map((item) => [item.matchId, item.expectedRevision]),
      );
      const response = batch
        ? await write((token) => withdrawPlayerPredictions(roundId, selected, token))
        : await write((token) => withdrawPlayerPrediction(roundId, first, token)).then(
            ({ status, serverNow }) => ({
              results: [{ matchId: first.matchId, status }],
              serverNow,
            }),
          );
      const { results, serverNow } = response;
      const conflicts = results.filter(
        ({ status }) => status === PredictionWriteStatus.PredictionChanged,
      ).length;
      const clock = serverClock(serverNow);
      savedVersions.current.set(roundId, (savedVersions.current.get(roundId) ?? 0) + 1);
      setEditors((previous) => {
        const current = previous[roundId];
        const saved = { ...current.saved };
        const rejected = { ...current.rejected };
        let withdrawn = 0;
        for (const { matchId, status } of results) {
          if (status === PredictionWriteStatus.Withdrawn) {
            delete saved[matchId];
            delete rejected[matchId];
            withdrawn += 1;
          } else {
            const match = matchById.get(matchId);
            if (!match || status === PredictionWriteStatus.PredictionChanged) continue;
            rejected[matchId] = {
              reason: status,
              kickoffAt: match.kickoffAt,
              ...predictionParticipants(match),
            };
          }
        }
        const status = results[0].status;
        const feedback: PredictionFeedback = batch
          ? { kind: "batch-withdrawn", withdrawn, missed: results.length - withdrawn, conflicts }
          : status === PredictionWriteStatus.Withdrawn
            ? { kind: "withdrawn" }
            : { kind: "withdrawal-rejected", reason: status };
        return {
          ...previous,
          [roundId]: {
            ...current,
            saved,
            rejected,
            clock: advanceClock(current.clock, clock),
            loading: conflicts > 0,
            loadError: false,
            saving: false,
            withdrawing: null,
            feedback,
          },
        };
      });
      updateDrafts((current) => {
        let next = current;
        for (const { matchId, status } of results) {
          const draft = current[matchId];
          const match = matchById.get(matchId);
          if (
            status === PredictionWriteStatus.Withdrawn &&
            draft &&
            match &&
            matchesParticipants(draft, match) &&
            draft.expectedRevision === expectedRevisions.get(matchId)
          ) {
            if (next === current) next = { ...current };
            const saved = editor.saved[matchId];
            if (saved?.revision === draft.expectedRevision && !draftChanged(draft.score, saved)) {
              delete next[matchId];
            } else {
              next[matchId] = { ...draft, expectedRevision: null };
            }
          }
        }
        return next;
      });
      if (results.some(({ status }) => requiresFixtureRefresh(status))) refreshFixtures();
      if (conflicts > 0) setReadRequest((previous) => previous + 1);
    } catch (error) {
      refreshAfterUnknownWrite(error, {
        kind: "write-unconfirmed",
        operation: batch ? "batch-withdraw" : "withdraw",
      });
    } finally {
      pendingWrites.current.delete(roundId);
      draftStore.finishWrite();
    }
  }

  return {
    editor,
    now,
    entry: (match: FootballMatch) => {
      const stored = editor.saved[match.id];
      const saved = currentSaved(stored, match);
      const candidate = drafts[match.id];
      const draft = candidate && matchesParticipants(candidate, match) ? candidate : undefined;
      return {
        saved,
        previous: saved ? undefined : stored,
        draft: draft?.score ?? draftFromScore(saved),
        expectedRevision: draft?.expectedRevision,
        needsReview: Boolean(draft && draft.expectedRevision !== (stored?.revision ?? null)),
      };
    },
    updateDraft,
    confirmDraft,
    resetDrafts,
    draftSnapshot: drafts,
    temporary: draftStore.temporary,
    save,
    withdraw: (selected: PredictionWithdrawal[]) => submitWithdrawal(selected, false),
    withdrawMany: (selected: PredictionWithdrawal[]) => submitWithdrawal(selected, true),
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
      const time = serverTimeAt(currentClock);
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
