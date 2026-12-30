import { ArrowDown, Check, ChevronRight, ListFilter } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import type { FootballMatch, ScorePair } from "@/features/matches/api/season-matches";
import { MatchDetailsDialog } from "@/features/matches/components/MatchDetailsDialog";
import { teamFormLegend } from "@/features/matches/components/TeamFormResults";
import { isKnockoutMatch } from "@/features/matches/model/competition-stage";
import {
  countedScoreNote,
  primaryScore,
  primaryScoreLabel,
  scoreCorrectionLabel,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { roundLabel } from "@/features/matches/model/round-label";
import { commonCopy } from "@/lib/common-copy";
import { canRevealPrediction } from "../model/prediction-availability";
import { predictionCopy } from "../model/prediction-copy";
import type { PublishedRounds } from "../api/published-rounds";
import {
  closedMatchHint,
  pickNotice,
  roundSaveStatus,
  summarizeRoundPicks,
} from "../model/round-picks";
import { editableMatch, useRoundPredictions } from "../model/use-round-predictions";
import { draftChanged, scoreFromDraft } from "../model/prediction-score";
import { PredictionCard } from "./PredictionCard";
import { ConfirmPredictionWithdrawal } from "./ConfirmPredictionWithdrawal";
import { PublishedRoundMatches } from "./PublishedRoundMatches";
import { picksPending, RoundPicksPending } from "./RoundPicksPending";
import "../predictions.css";

function completeScore({ home, away }: ScorePair) {
  return home === null || away === null ? null : { home, away };
}

export function PlayerRoundPredictions({
  playerId,
  round,
  seasonCode,
  active,
  checkingSession = false,
  csrfToken,
  refreshSession,
  refreshFixtures,
  onEdit,
}: {
  playerId: string;
  round: PublishedRounds["rounds"][number];
  seasonCode?: string;
  active: boolean;
  checkingSession?: boolean;
  csrfToken: string;
  refreshSession: () => void;
  refreshFixtures: () => void;
  onEdit?: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [missingRoundId, setMissingRoundId] = useState<string | null>(null);
  const [openedMatch, setOpenedMatch] = useState<FootballMatch | null>(null);
  const [focusMatch, setFocusMatch] = useState<{
    roundId: string;
    matchId: string;
    halfFilled: boolean;
    review?: boolean;
  }>();
  const lastJump = useRef<typeof focusMatch>(undefined);
  const predictions = useRoundPredictions(
    playerId,
    round.id,
    round.matches,
    active,
    csrfToken,
    refreshSession,
    refreshFixtures,
  );
  const { editor, entry, now, updateDraft, confirmDraft, resetDrafts, draftSnapshot, temporary } =
    predictions;
  const { save, withdraw, withdrawMany } = predictions;

  if (!(active || checkingSession)) return null;
  if (picksPending(editor)) {
    return (
      <>
        {active && (
          <RoundPicksPending
            editor={editor}
            playerId={playerId}
            roundId={round.id}
            onRetry={refreshSession}
          />
        )}
        <PublishedRoundMatches matches={round.matches} seasonCode={seasonCode} />
      </>
    );
  }

  const picks = summarizeRoundPicks(predictions, round.matches);
  const { openMatches, missingMatches, changed, tooLate, tooLateChanges, ready } = picks;
  const { savedCount, countedCount } = picks;
  const incomplete = picks.incompleteCount;
  const openWithdrawals = openMatches.flatMap((match) => {
    const saved = entry(match).saved;
    return saved ? [{ matchId: match.id, expectedRevision: saved.revision }] : [];
  });
  const unfinishedMatches = missingMatches.filter(
    (match) => scoreFromDraft(entry(match).draft) === null,
  );
  const closedWithoutPick = countedCount - savedCount - missingMatches.length;
  const showMissing = missingRoundId === round.id;
  const visibleMatches = showMissing
    ? round.matches.filter(
        (match) => match.id === openedMatch?.id || missingMatches.includes(match),
      )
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
  const feedback = editor.feedback;
  const idle = !editor.loading && !editor.saving && !editor.withdrawing;
  const editing = changed.length > 0 && !feedback && idle;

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
        {countedCount > 0 && (
          <div className="prediction-round-progress">
            <div aria-live="polite" aria-atomic="true">
              <p>
                {predictionCopy.savedCount}{" "}
                <strong>
                  {savedCount} z {countedCount}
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
        {(openMatches.length > 0 || tooLate.length > 0 || editor.saving || feedback) && (
          <div className="prediction-save-bar">
            <div className="prediction-save-copy" data-editing={editing}>
              <p role="status">{roundSaveStatus(editor, picks, round.unavailableMatchCount)}</p>
              {feedback?.kind === "saved" && missingMatches.length > 0 && (
                <p>Do uzupełnienia: {missingMatches.length}</p>
              )}
              {editing && tooLate.length > 0 && (
                // The status above says it too. It is hidden on that screen, but not from readers.
                <p className="prediction-missed-kickoff" aria-hidden="true">
                  {predictionCopy.missedKickoff(
                    tooLate.length - tooLateChanges.length,
                    tooLateChanges.length,
                  )}
                </p>
              )}
              {changed.length > 0 && (
                <p data-repeats-status={idle && ready.length === changed.length}>
                  <span className={incomplete > 0 ? "prediction-unsaved-partial" : undefined}>
                    {predictionCopy.unsavedCount(changed.length)}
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
          <p className="prediction-form-legend">Ostatnie mecze: {teamFormLegend}</p>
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
            openedMatch={openedMatch}
            focusRequest={focusMatch?.roundId === round.id ? focusMatch : undefined}
            onMatchFocused={() => setFocusMatch(undefined)}
            renderMatch={(match) => {
              const currentEntry = entry(match);
              const { saved, draft, needsReview } = currentEntry;
              const points = saved?.points;
              const score = completeScore(primaryScore(match));
              const live =
                match.status.state === MatchState.Live || match.status.state === MatchState.Break;
              const nextGoal = live && !editor.loadError ? saved?.nextGoal : undefined;
              const editable = editableMatch(editor, match, now);
              const closedHint = closedMatchHint(match, draftChanged(draft, saved), now);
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
                    scoreNote: scoreCorrectionLabel(match) ?? countedScoreNote(match),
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
                  rejection={pickNotice(predictions, match)}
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
                        onOpenMatchChange={setOpenedMatch}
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
