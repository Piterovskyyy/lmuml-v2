import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchState } from "@/features/matches/model/match-status";
import { isUnderway } from "@/features/matches/model/match-underway";
import { isExcludedFromScoring } from "./prediction-availability";
import { formatPredictionFeedback, predictionCopy } from "./prediction-copy";
import { draftChanged, scoreFromDraft } from "./prediction-score";
import { PredictionWriteStatus } from "./prediction-status";
import {
  currentRejection,
  editableMatch,
  predictionParticipants,
  type useRoundPredictions,
} from "./use-round-predictions";

type RoundPredictions = ReturnType<typeof useRoundPredictions>;

/** What is saved, missing and ready to send in one round. Shared by My Picks and Start. */
export function summarizeRoundPicks(
  { editor, entry, now }: Pick<RoundPredictions, "editor" | "entry" | "now">,
  matches: readonly FootballMatch[],
) {
  const openMatches = matches.filter((match) => editableMatch(editor, match, now));
  const missingMatches = openMatches.filter((match) => entry(match).saved === null);
  const unsaved = matches.filter((match) => {
    const { draft, saved } = entry(match);
    return draftChanged(draft, saved);
  });
  const changed = unsaved.filter((match) => openMatches.includes(match));
  const ready = changed.flatMap((match) => {
    const { draft, expectedRevision, needsReview } = entry(match);
    const score = scoreFromDraft(draft);
    return score && !needsReview && expectedRevision !== undefined
      ? [
          {
            matchId: match.id,
            homeGoals: score.home,
            awayGoals: score.away,
            expectedRevision,
            ...predictionParticipants(match),
          },
        ]
      : [];
  });
  // The draft stays on the device, so report it only while that match is on.
  const tooLate = unsaved.filter((match) => !openMatches.includes(match) && isUnderway(match, now));
  const counted = matches.filter((match) => !isExcludedFromScoring(match));
  return {
    openMatches,
    missingMatches,
    changed,
    tooLate,
    tooLateChanges: tooLate.filter((match) => entry(match).saved !== null),
    ready,
    incompleteCount: changed.filter((match) => !scoreFromDraft(entry(match).draft)).length,
    countedCount: counted.length,
    savedCount: counted.filter((match) => entry(match).saved !== null).length,
  };
}

export type RoundPicks = ReturnType<typeof summarizeRoundPicks>;

export function roundSaveStatus(
  editor: RoundPredictions["editor"],
  { ready, missingMatches, changed, tooLate, tooLateChanges, incompleteCount }: RoundPicks,
  unavailableMatchCount = 0,
) {
  const incomplete = incompleteCount > 0 ? " Uzupełnij oba pola w pozostałych typach." : "";
  if (editor.withdrawing) return "Wycofuję typy…" + incomplete;
  if (editor.saving) return "Zapisuję typy…" + incomplete;
  // Any other refresh changes nothing for the player, and readers would announce each one.
  if (editor.recovering) return "Odświeżam Twoje typy…" + incomplete;
  let { feedback } = editor;
  if (feedback?.kind === "saved") {
    // A pick refused at kickoff is one of those too late to save, so name it once.
    const rejectedMatchIds = feedback.rejectedMatchIds.filter(
      (id) => !tooLate.some((match) => match.id === id),
    );
    feedback = { ...feedback, rejectedMatchIds };
  }
  // The result of the last action does not hide picks that still wait on this device.
  const messages = [
    feedback ? formatPredictionFeedback(feedback) : "",
    ready.length > 0 ? predictionCopy.readyToSave(ready.length) : "",
    predictionCopy.missedKickoff(tooLate.length - tooLateChanges.length, tooLateChanges.length),
  ].filter(Boolean);
  if (messages.length > 0) return messages.join(" ") + incomplete;
  if (missingMatches.length || changed.length) return "Wpisz wynik i zapisz typy." + incomplete;
  return unavailableMatchCount ? "Typy dostępnych meczów zapisane." : "Wszystkie typy zapisane.";
}

export function closedMatchHint(match: FootballMatch, hasDraft: boolean, now: number) {
  const state = match.status.state;
  if (state === MatchState.Awarded) return predictionCopy.awarded;
  if (
    match.predictionsLocked &&
    (state === MatchState.Postponed ||
      (state === MatchState.Scheduled && match.kickoffAt && Date.parse(match.kickoffAt) > now))
  ) {
    return hasDraft ? predictionCopy.alreadyRevealedDraft : predictionCopy.alreadyRevealed;
  }
  if (state === MatchState.Postponed) {
    return hasDraft ? predictionCopy.postponedDraft : predictionCopy.postponed;
  }
  if (state === MatchState.Cancelled) {
    return hasDraft ? predictionCopy.cancelledDraft : predictionCopy.cancelled;
  }
}

/** Why a pick needs the player's attention, if it does. */
export function pickNotice(
  { editor, entry, now }: Pick<RoundPredictions, "editor" | "entry" | "now">,
  match: FootballMatch,
) {
  const { saved, draft, previous, needsReview } = entry(match);
  const editable = editableMatch(editor, match, now);
  const reason = currentRejection(editor, match);
  if (reason === PredictionWriteStatus.NotInRound) return predictionCopy.matchUnavailable;
  if (reason === PredictionWriteStatus.ParticipantsChanged) {
    return predictionCopy.participantsChanged;
  }
  if (editable && needsReview) {
    const latest = saved
      ? predictionCopy.reviewSavedScore(saved.home, saved.away)
      : predictionCopy.reviewNoSavedScore;
    return `${latest} ${predictionCopy.reviewDraft}`;
  }
  if (!editable && draftChanged(draft, saved)) {
    return closedMatchHint(match, true, now) ?? predictionCopy.lockedDraft;
  }
  if (previous) {
    const notice = editable
      ? predictionCopy.participantsChanged
      : predictionCopy.previousPickClosed;
    return `${notice} ${predictionCopy.previousPick(previous.home, previous.away)}`;
  }
}
