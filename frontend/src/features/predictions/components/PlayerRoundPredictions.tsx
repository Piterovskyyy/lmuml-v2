import { ArrowDown, Check, ChevronRight, ListFilter } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import type { FootballMatch, ScorePair } from "@/features/matches/api/season-matches";
import { MatchDetailsDialog } from "@/features/matches/components/MatchDetailsDialog";
import { teamFormLegend } from "@/features/matches/components/TeamFormResults";
import { isKnockoutMatch } from "@/features/matches/model/competition-stage";
import {
  primaryScore,
  primaryScoreLabel,
  scoreCorrectionLabel,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { roundLabel } from "@/features/matches/model/round-label";
import { commonCopy } from "@/lib/common-copy";
import { cn } from "@/lib/utils";
import { canRevealPrediction, isExcludedFromScoring } from "../model/prediction-availability";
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
import { PredictionInterruption } from "./PredictionInterruption";
import { ConfirmPredictionWithdrawal } from "./ConfirmPredictionWithdrawal";
import { PublishedRoundMatches } from "./PublishedRoundMatches";
import "../predictions.css";

function completeScore({ home, away }: ScorePair) {
  return home === null || away === null ? null : { home, away };
}

function closedMatchHint(match: FootballMatch, hasDraft: boolean, now: number) {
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

export function PlayerRoundPredictions({
  playerId,
  round,
  seasonCode,
  active,
  visible = true,
  checkingSession = false,
  csrfToken,
  refreshSession,
  refreshFixtures,
  onProgress,
  onEdit,
}: {
  playerId: string;
  round: PublishedRounds["rounds"][number];
  seasonCode?: string;
  active: boolean;
  visible?: boolean;
  checkingSession?: boolean;
  csrfToken: string;
  refreshSession: () => void;
  refreshFixtures: () => void;
  onProgress?: (roundId: string, missing: number | null, unsaved: number) => void;
  onEdit?: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [missingRoundId, setMissingRoundId] = useState<string | null>(null);
  const [openMatchId, setOpenMatchId] = useState<string | null>(null);
  const [focusMatch, setFocusMatch] = useState<{
    roundId: string;
    matchId: string;
    halfFilled: boolean;
    review?: boolean;
  }>();
  const lastJump = useRef<typeof focusMatch>(undefined);
  const {
    editor,
    entry,
    now,
    updateDraft,
    confirmDraft,
    resetDrafts,
    draftSnapshot,
    temporary,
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
  const changed = openMatches.filter((match) => {
    const { draft, saved } = entry(match);
    return draftChanged(draft, saved);
  });
  useEffect(() => {
    onProgress?.(round.id, missingCount, changed.length);
  }, [changed.length, missingCount, onProgress, round.id]);

  if (!visible || !(active || checkingSession)) return null;
  if (!editor.clock || (editor.recovering && editor.loadError)) {
    const interrupted = editor.outcomesCheckedAt !== null;
    return (
      <>
        {!active ? null : editor.loadError && interrupted ? (
          <PredictionInterruption
            playerId={playerId}
            roundId={round.id}
            message={predictionCopy.picksUnavailable}
            onRetry={refreshSession}
          />
        ) : editor.loadError ? (
          <div className="published-message">
            <p role="alert">{predictionCopy.picksUnavailable}</p>
            <Button type="button" variant="outline" onClick={refreshSession}>
              {commonCopy.retry}
            </Button>
          </div>
        ) : (
          <p
            className={cn("published-message", interrupted && "prediction-interruption")}
            role="status"
          >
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
  const counted = round.matches.filter((match) => !isExcludedFromScoring(match));
  const savedCount = counted.filter((match) => entry(match).saved !== null).length;
  const closedWithoutPick = counted.length - savedCount - missingMatches.length;
  const showMissing = missingRoundId === round.id;
  const visibleMatches = showMissing
    ? round.matches.filter((match) => match.id === openMatchId || missingMatches.includes(match))
    : round.matches;
  const previewSummaries = new Map(
    round.previewSummaries?.map((summary) => [summary.matchId, summary]),
  );
  const showsRecentMatches = (showMissing ? missingMatches : openMatches).some(({ id }) => {
    const preview = previewSummaries.get(id);
    return preview?.home.recentMatches?.length || preview?.away.recentMatches?.length;
  });
  const review = changed.filter((match) => entry(match).needsReview);
  const interactive = active && !editor.recovering;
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
    const previousMatch = round.matches[previousIndex];
    // Return once to a score that got only one number after the last jump, so it is not left behind.
    const leftHalfFilled =
      !previous?.halfFilled &&
      unfinishedMatches.includes(previousMatch) &&
      changed.includes(previousMatch);
    const match = leftHalfFilled
      ? previousMatch
      : (round.matches
          .slice(previousIndex + 1)
          .find((candidate) => unfinishedMatches.includes(candidate)) ?? unfinishedMatches[0]);
    if (!match) return;
    const target = { roundId: round.id, matchId: match.id, halfFilled: changed.includes(match) };
    lastJump.current = target;
    setFocusMatch(target);
  }

  return (
    <>
      {active && editor.recovering && (
        <p className="published-message prediction-interruption" role="status">
          Wczytuję Twoje typy…
        </p>
      )}
      <form
        ref={form}
        // Hide personal data until the session is confirmed, but keep the player's place in the list.
        inert={!interactive}
        style={{ visibility: interactive ? undefined : "hidden" }}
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
        {counted.length > 0 && (
          <div className="prediction-round-progress">
            <div aria-live="polite" aria-atomic="true">
              <p>
                {predictionCopy.savedCount}{" "}
                <strong>
                  {savedCount} z {counted.length}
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
                <ListFilter aria-hidden="true" />{" "}
                {predictionCopy.missingCount(missingMatches.length)}
              </Button>
            )}
          </div>
        )}
        {(openMatches.length > 0 || editor.saving || feedback) && (
          <div className="prediction-save-bar">
            <div
              className="prediction-save-copy"
              data-editing={
                changed.length > 0 &&
                !feedback &&
                !editor.loading &&
                !editor.saving &&
                !editor.withdrawing
              }
            >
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
                          : !missingMatches.length && !changed.length
                            ? round.unavailableMatchCount
                              ? "Typy dostępnych meczów zapisane."
                              : "Wszystkie typy zapisane."
                            : "Wpisz wynik i zapisz typy.")}
                {incomplete > 0 && " Uzupełnij oba pola w pozostałych typach."}
              </p>
              {feedback?.kind === "saved" && missingMatches.length > 0 && (
                <p>Do uzupełnienia: {missingMatches.length}</p>
              )}
              {changed.length > 0 && (
                <p>
                  <span className={incomplete > 0 ? "prediction-unsaved-partial" : undefined}>
                    Niezapisane zmiany: {changed.length}
                  </span>
                  {incomplete > 0 && (
                    <span className="prediction-incomplete-hint">Uzupełnij oba pola</span>
                  )}
                </p>
              )}
              {changed.length > 0 && temporary && (
                <p role="alert">Szkic tylko w tej karcie. Zapisz typy przed jej zamknięciem.</p>
              )}
            </div>
            {openMatches.length > 0 && (
              <div className="prediction-save-actions">
                {review.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setMissingRoundId(null);
                      setFocusMatch({
                        roundId: round.id,
                        matchId: review[0].id,
                        halfFilled: false,
                        review: true,
                      });
                    }}
                  >
                    Do potwierdzenia: {review.length}
                  </Button>
                ) : (
                  unfinishedMatches.length > 0 && (
                    <Button type="button" variant="outline" onClick={focusNextMissing}>
                      <ArrowDown aria-hidden="true" /> Następny typ
                    </Button>
                  )
                )}
                <Button type="submit" disabled={editor.saving || ready.length === 0}>
                  <Check aria-hidden="true" /> {predictionCopy.save}
                  {ready.length > 0 && ` (${ready.length})`}
                </Button>
              </div>
            )}
          </div>
        )}
        {openMatches.some(isKnockoutMatch) && (
          <p className="prediction-form-legend">{predictionCopy.regulationTimeOnly}</p>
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
            openMatches={openMatches}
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
              const closedHint = closedMatchHint(match, hasDraft, now);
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
                    started:
                      live ||
                      match.status.state === MatchState.Finished ||
                      match.status.state === MatchState.Suspended,
                    correction: scoreCorrectionLabel(match),
                    halfTimeScore: completeScore(match.scores.halfTime),
                  }}
                  now={now}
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
                    points === null && match.status.state !== MatchState.Finished
                      ? undefined
                      : points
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
                          data-review-draft
                          onClick={() => confirmDraft(match)}
                        >
                          {predictionCopy.confirmDraft}
                        </Button>
                      )}
                      {active && editable && saved && (
                        <ConfirmPredictionWithdrawal
                          label="Wycofaj typ"
                          title="Wycofać typ?"
                          description={
                            `${match.homeTeam.name} — ${match.awayTeam.name}. Zapisany wynik ${saved.home} : ${saved.away} zostanie wycofany.` +
                            (draftChanged(draft, saved)
                              ? " Bieżąca edycja pozostanie szkicem."
                              : "")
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
                      <MatchDetailsDialog
                        match={match}
                        seasonCode={seasonCode}
                        onOpenMatchChange={setOpenMatchId}
                      >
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
        {(changed.length > 0 || openWithdrawals.length > 0) && (
          <div className="prediction-round-actions">
            {changed.length > 0 && (
              <ConfirmAction
                key={JSON.stringify(draftSnapshot)}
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
                description={`Liczba typów do wycofania ze wszystkich dni rundy: ${openWithdrawals.length}. Po rozpoczęciu meczu zapisany typ obowiązuje.`}
                busy={editor.saving || editor.loading || editor.loadError}
                withdrawals={openWithdrawals}
                onWithdraw={withdrawMany}
                focusAfterConfirm={() => form.current}
              />
            )}
          </div>
        )}
      </form>
    </>
  );
}
