import { ArrowDown, Check, ChevronRight, ListFilter } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import type { ScorePair } from "@/features/matches/api/season-matches";
import { MatchDetailsDialog } from "@/features/matches/components/MatchDetailsDialog";
import { teamFormLegend } from "@/features/matches/components/TeamFormResults";
import {
  primaryScore,
  primaryScoreLabel,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { roundLabel } from "@/features/matches/model/round-label";
import { commonCopy } from "@/lib/common-copy";
import { canRevealPrediction } from "../model/prediction-availability";
import { formatPredictionFeedback, predictionCopy } from "../model/prediction-copy";
import { PredictionWriteStatus } from "../model/prediction-status";
import type { PublishedRounds } from "../api/published-rounds";
import {
  currentRejection,
  editableMatch,
  predictionParticipants,
  useRoundPredictions,
} from "../model/use-round-predictions";
import { draftChanged, scoreFromDraft } from "../model/prediction-score";
import { PredictionCard } from "./PredictionCard";
import { ConfirmPredictionWithdrawal } from "./ConfirmPredictionWithdrawal";
import { PublishedRoundMatches } from "./PublishedRoundMatches";
import "../predictions.css";

function completeScore({ home, away }: ScorePair) {
  return home === null || away === null ? null : { home, away };
}

function closedMatchHint(state: MatchState, hasDraft: boolean) {
  if (state === MatchState.Postponed) {
    return hasDraft ? predictionCopy.postponedDraft : predictionCopy.postponed;
  }
  if (state === MatchState.Cancelled) {
    return hasDraft ? predictionCopy.cancelledDraft : predictionCopy.cancelled;
  }
}

export function PlayerRoundPredictions({
  playerId,
  round,
  seasonCode,
  active,
  visible = true,
  csrfToken,
  refreshSession,
  refreshFixtures,
  onMissingCount,
  onEdit,
}: {
  playerId: string;
  round: PublishedRounds["rounds"][number];
  seasonCode?: string;
  active: boolean;
  visible?: boolean;
  csrfToken: string;
  refreshSession: () => void;
  refreshFixtures: () => void;
  onMissingCount?: (roundId: string, count: number | null) => void;
  onEdit?: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [missingRoundId, setMissingRoundId] = useState<string | null>(null);
  const [focusMatch, setFocusMatch] = useState<{ roundId: string; matchId: string }>();
  const lastJump = useRef<typeof focusMatch>(undefined);
  const {
    editor,
    entry,
    now,
    updateDraft,
    confirmDraft,
    resetDrafts,
    save,
    withdraw,
    withdrawMany,
  } = useRoundPredictions(
    playerId,
    round.id,
    round.matches,
    active,
    csrfToken,
    refreshSession,
    refreshFixtures,
  );
  const openMatches = round.matches.filter((match) => editableMatch(editor, match, now));
  const missingMatches = openMatches.filter((match) => entry(match).saved === null);
  const missingCount = active && editor.clock && !editor.loadError ? missingMatches.length : null;
  useEffect(() => {
    onMissingCount?.(round.id, missingCount);
  }, [missingCount, onMissingCount, round.id]);

  if (!active || !visible) return null;
  if (!editor.clock) {
    return (
      <>
        {editor.loadError ? (
          <div className="published-message">
            <p role="alert">Nie udało się pobrać Twoich typów.</p>
            <Button type="button" variant="outline" onClick={refreshSession}>
              {commonCopy.retry}
            </Button>
          </div>
        ) : (
          <p className="published-message" role="status">
            Wczytuję Twoje typy…
          </p>
        )}
        <PublishedRoundMatches matches={round.matches} seasonCode={seasonCode} />
      </>
    );
  }

  const openWithdrawals = openMatches.flatMap((match) => {
    const saved = entry(match).saved;
    return saved ? [{ matchId: match.id, expectedRevision: saved.revision }] : [];
  });
  const unfinishedMatches = missingMatches.filter(
    (match) => scoreFromDraft(entry(match).draft) === null,
  );
  const savedCount = round.matches.filter((match) => entry(match).saved !== null).length;
  const closedWithoutPick = round.matches.length - savedCount - missingMatches.length;
  const showMissing = missingRoundId === round.id;
  const visibleMatches = showMissing ? missingMatches : round.matches;
  const previewSummaries = new Map(
    round.previewSummaries?.map((summary) => [summary.matchId, summary]),
  );
  const showsRecentMatches = (showMissing ? missingMatches : openMatches).some(({ id }) => {
    const preview = previewSummaries.get(id);
    return preview?.home.recentMatches?.length || preview?.away.recentMatches?.length;
  });
  const changed = openMatches.filter((match) => {
    const { draft, saved } = entry(match);
    return draftChanged(draft, saved);
  });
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
  const incomplete = changed.filter((match) => !scoreFromDraft(entry(match).draft)).length;
  const feedback = editor.feedback;
  const feedbackText = feedback ? formatPredictionFeedback(feedback) : "";

  function focusNextMissing() {
    const previous = lastJump.current;
    const previousIndex =
      previous?.roundId === round.id
        ? round.matches.findIndex((match) => match.id === previous.matchId)
        : -1;
    const match =
      round.matches
        .slice(previousIndex + 1)
        .find((candidate) => unfinishedMatches.includes(candidate)) ?? unfinishedMatches[0];
    if (!match) return;
    const target = { roundId: round.id, matchId: match.id };
    lastJump.current = target;
    setFocusMatch(target);
  }

  return (
    <form
      ref={form}
      className="published-prediction-form"
      aria-label="Typy w kolejce"
      tabIndex={-1}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save(ready);
      }}
    >
      {editor.loadError && (
        <div className="published-message">
          <p role="alert">Nie udało się odświeżyć Twoich typów.</p>
          <Button type="button" variant="outline" onClick={refreshSession}>
            {commonCopy.retry}
          </Button>
        </div>
      )}
      {round.matches.length > 0 && (
        <div className="prediction-round-progress">
          <div aria-live="polite" aria-atomic="true">
            <p>
              {predictionCopy.savedCount}{" "}
              <strong>
                {savedCount} z {round.matches.length}
              </strong>
            </p>
            {closedWithoutPick > 0 && (
              <p>
                {predictionCopy.closedWithoutPick} <strong>{closedWithoutPick}</strong>
              </p>
            )}
          </div>
          {(openMatches.length > 0 || showMissing) && (
            <Button
              type="button"
              variant="outline"
              aria-pressed={showMissing}
              onClick={() => setMissingRoundId(showMissing ? null : round.id)}
            >
              <ListFilter aria-hidden="true" /> {predictionCopy.missingCount(missingMatches.length)}
            </Button>
          )}
        </div>
      )}
      {(openMatches.length > 0 || editor.saving || feedback) && (
        <div className="prediction-save-bar">
          <div className="prediction-save-copy">
            <p role="status">
              {editor.withdrawing
                ? "Wycofuję typy…"
                : editor.saving
                  ? "Zapisuję typy…"
                  : editor.loading
                    ? "Odświeżam Twoje typy…"
                    : feedbackText ||
                      (ready.length > 0
                        ? predictionCopy.readyToSave(ready.length)
                        : "Wpisz wynik i zapisz typy.")}
              {incomplete > 0 && " Uzupełnij oba pola w pozostałych typach."}
            </p>
            {changed.length > 0 && <p>Niezapisane zmiany: {changed.length}</p>}
          </div>
          {openMatches.length > 0 && (
            <div className="prediction-save-actions">
              {unfinishedMatches.length > 0 && (
                <Button type="button" variant="outline" onClick={focusNextMissing}>
                  <ArrowDown aria-hidden="true" /> Następny typ
                </Button>
              )}
              <Button
                type="submit"
                disabled={editor.saving || editor.loading || editor.loadError || ready.length === 0}
              >
                <Check aria-hidden="true" /> {predictionCopy.save}
                {ready.length > 0 && ` (${ready.length})`}
              </Button>
            </div>
          )}
        </div>
      )}
      {(changed.length > 0 || openWithdrawals.length > 0) && (
        <div className="prediction-round-actions">
          {changed.length > 0 && (
            <ConfirmAction
              label="Cofnij zmiany rundy"
              title="Cofnąć niezapisane zmiany?"
              description="Przywrócisz zapisane wyniki i usuniesz nowe szkice dla otwartych meczów ze wszystkich dni tej rundy."
              busy={editor.saving || editor.loading || editor.loadError}
              onConfirm={resetDrafts}
              focusAfterConfirm={() => form.current}
            />
          )}
          {openWithdrawals.length > 0 && (
            <ConfirmPredictionWithdrawal
              label="Wycofaj otwarte typy"
              title="Wycofać zapisane typy otwartych meczów?"
              description={`Wycofasz zapisane typy dla ${openWithdrawals.length} spotkań ze wszystkich dni tej rundy. Po rozpoczęciu meczu zapisany typ obowiązuje.`}
              busy={editor.saving || editor.loading || editor.loadError}
              withdrawals={openWithdrawals}
              onWithdraw={withdrawMany}
              focusAfterConfirm={() => form.current}
            />
          )}
        </div>
      )}
      {showsRecentMatches && (
        <p className="prediction-form-legend">Ostatnie mecze · {teamFormLegend}</p>
      )}
      {showMissing && visibleMatches.length === 0 ? (
        <p className="published-message" role="status">
          {openMatches.length ? predictionCopy.noMissingPicks : predictionCopy.noOpenMatches}
        </p>
      ) : (
        <PublishedRoundMatches
          key={`${round.id}-${showMissing}`}
          matches={visibleMatches}
          focusRequest={focusMatch?.roundId === round.id ? focusMatch : undefined}
          onMatchFocused={() => setFocusMatch(undefined)}
          renderMatch={(match) => {
            const currentEntry = entry(match);
            const { saved, draft, previous, needsReview } = currentEntry;
            const points = saved?.points;
            const score = completeScore(primaryScore(match));
            const live =
              match.status.state === MatchState.Live || match.status.state === MatchState.Break;
            const nextGoal = live && !editor.loadError ? saved?.nextGoal : undefined;
            const editable = editableMatch(editor, match, now);
            const reason = currentRejection(editor, match);
            const hasDraft = draftChanged(draft, saved);
            const closedHint = closedMatchHint(match.status.state, hasDraft);
            let rejection;
            if (reason === PredictionWriteStatus.NotInRound) {
              rejection = predictionCopy.matchUnavailable;
            } else if (reason === PredictionWriteStatus.ParticipantsChanged) {
              rejection = predictionCopy.participantsChanged;
            } else if (editable && needsReview) {
              const latest = saved
                ? predictionCopy.reviewSavedScore(saved.home, saved.away)
                : predictionCopy.reviewNoSavedScore;
              rejection = `${latest} ${predictionCopy.reviewDraft}`;
            } else if (!editable && hasDraft) {
              rejection = closedHint ?? predictionCopy.lockedDraft;
            } else if (previous) {
              const notice = editable
                ? predictionCopy.participantsChanged
                : predictionCopy.previousPickClosed;
              rejection = `${notice} ${predictionCopy.previousPick(previous.home, previous.away)}`;
            }
            return (
              <PredictionCard
                key={match.id}
                match={{
                  ...match,
                  context: [roundLabel(match.tournamentRound)],
                  statusLabel: statusLabel(match),
                  score,
                  scoreLabel: primaryScoreLabel(match),
                  halfTimeScore: completeScore(match.scores.halfTime),
                }}
                editable={editable}
                entry={currentEntry}
                previewSummary={
                  match.status.state === MatchState.Scheduled
                    ? previewSummaries.get(match.id)
                    : undefined
                }
                outcomeCounts={
                  editor.outcomesCheckedAt !== null &&
                  canRevealPrediction(match, editor.outcomesCheckedAt)
                    ? editor.outcomeCounts[match.id]
                    : undefined
                }
                points={
                  points === null && match.status.state !== MatchState.Finished ? undefined : points
                }
                provisionalPoints={live ? saved?.provisionalPoints : undefined}
                nextGoal={
                  nextGoal &&
                  score?.home === nextGoal.homeGoals &&
                  score.away === nextGoal.awayGoals
                    ? nextGoal
                    : undefined
                }
                rejection={rejection}
                closedHint={closedHint}
                onChange={(draft) => {
                  onEdit?.();
                  updateDraft(match, draft);
                }}
                actions={
                  <div className="prediction-card-actions">
                    {editable && needsReview && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={editor.saving || editor.loading || editor.loadError}
                        onClick={() => confirmDraft(match)}
                      >
                        {predictionCopy.confirmDraft}
                      </Button>
                    )}
                    {editable && saved && (
                      <ConfirmPredictionWithdrawal
                        label="Wycofaj typ"
                        title="Wycofać typ?"
                        description={
                          `${match.homeTeam.name} — ${match.awayTeam.name}. Zapisany wynik ${saved.home} : ${saved.away} zostanie wycofany.` +
                          (draftChanged(draft, saved) ? " Bieżąca edycja pozostanie szkicem." : "")
                        }
                        busy={editor.saving || editor.loading || editor.loadError}
                        withdrawals={[{ matchId: match.id, expectedRevision: saved.revision }]}
                        onWithdraw={withdraw}
                        focusAfterConfirm={() =>
                          document.getElementById(`${match.id}-home`) ??
                          document.getElementById(`${match.id}-details`)
                        }
                      />
                    )}
                    <MatchDetailsDialog match={match} seasonCode={seasonCode}>
                      <Button
                        type="button"
                        variant="ghost"
                        className="prediction-card-details"
                        id={`${match.id}-details`}
                        aria-label={`${predictionCopy.matchDetails}: ${match.homeTeam.name} — ${match.awayTeam.name}`}
                      >
                        {predictionCopy.matchDetails}
                        <ChevronRight aria-hidden="true" />
                      </Button>
                    </MatchDetailsDialog>
                  </div>
                }
              />
            );
          }}
        />
      )}
    </form>
  );
}
