import { Check, ChevronRight } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import type { ScorePair } from "@/features/matches/api/season-matches";
import { MatchDetailsDialog } from "@/features/matches/components/MatchDetailsDialog";
import {
  primaryScore,
  primaryScoreLabel,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { roundLabel } from "@/features/matches/model/round-label";
import { canRevealPrediction } from "@/features/players-predictions/model/prediction-visibility";
import type { PublishedRounds } from "../api/published-rounds";
import { currentRejection, editableMatch, useRoundPredictions } from "../api/use-round-predictions";
import { draftChanged, scoreFromDraft } from "../model/prediction-score";
import { PredictionCard } from "./PredictionCard";
import { PublishedRoundMatches } from "./PublishedRoundMatches";
import "../predictions.css";

function completeScore({ home, away }: ScorePair) {
  return home === null || away === null ? null : { home, away };
}

export function PlayerRoundPredictions({
  round,
  active,
  csrfToken,
  refreshSession,
}: {
  round: PublishedRounds["rounds"][number];
  active: boolean;
  csrfToken: string;
  refreshSession: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const { editor, entry, now, updateDraft, resetDrafts, save, withdraw, withdrawMany } =
    useRoundPredictions(round.id, round.matches, active, csrfToken, refreshSession);
  if (!active) return null;
  if (!editor.clock) {
    return (
      <>
        {editor.loadError ? (
          <div className="published-message">
            <p role="alert">Nie udało się pobrać Twoich typów.</p>
            <Button type="button" variant="outline" onClick={refreshSession}>
              Spróbuj ponownie
            </Button>
          </div>
        ) : (
          <p className="published-message" role="status">
            Wczytuję Twoje typy…
          </p>
        )}
        <PublishedRoundMatches matches={round.matches} />
      </>
    );
  }

  const openMatches = round.matches.filter((match) => editableMatch(editor, match, now));
  const openSavedMatches = openMatches.filter(({ id }) => entry(id).saved !== null);
  const changed = openMatches.filter(({ id }) => {
    const { draft, saved } = entry(id);
    return draftChanged(draft, saved);
  });
  const ready = changed.flatMap(({ id }) => {
    const score = scoreFromDraft(entry(id).draft);
    return score ? [{ matchId: id, homeGoals: score.home, awayGoals: score.away }] : [];
  });
  const incomplete = changed.length - ready.length;
  const feedback = editor.feedback;
  const feedbackText = feedback
    ? "message" in feedback
      ? feedback.message
      : [
          feedback.saved > 0 ? `Zapisane typy: ${feedback.saved}.` : "",
          feedback.rejected > 0 ? `Odrzucone typy: ${feedback.rejected}.` : "",
        ]
          .filter(Boolean)
          .join(" ")
    : "";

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
            Spróbuj ponownie
          </Button>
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
                        ? `Gotowe do zapisania: ${ready.length}.`
                        : "Wpisz wynik i zapisz typy.")}
              {incomplete > 0 && " Uzupełnij oba pola w pozostałych typach."}
            </p>
          </div>
          {openMatches.length > 0 && (
            <Button
              type="submit"
              disabled={editor.saving || editor.loading || editor.loadError || ready.length === 0}
            >
              <Check aria-hidden="true" /> Zapisz typy
              {ready.length > 0 && ` (${ready.length})`}
            </Button>
          )}
        </div>
      )}
      {(changed.length > 0 || openSavedMatches.length > 0) && (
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
          {openSavedMatches.length > 0 && (
            <ConfirmAction
              label="Wycofaj otwarte typy"
              title="Wycofać zapisane typy otwartych meczów?"
              description={`Wycofasz zapisane typy dla ${openSavedMatches.length} spotkań ze wszystkich dni tej rundy. Po rozpoczęciu meczu zapisany typ obowiązuje.`}
              busy={editor.saving || editor.loading || editor.loadError}
              destructive
              onConfirm={() => void withdrawMany(openSavedMatches)}
              focusAfterConfirm={() => form.current}
            />
          )}
        </div>
      )}
      <PublishedRoundMatches
        matches={round.matches}
        renderMatch={(match) => {
          const currentEntry = entry(match.id);
          const { saved, draft } = currentEntry;
          const points = saved?.points;
          const editable = editableMatch(editor, match, now);
          const reason = currentRejection(editor, match);
          const rejection =
            reason === "NOT_IN_ROUND"
              ? "Mecz nie należy już do tej rundy."
              : reason === "LOCKED" || (!editable && draftChanged(draft, saved))
                ? "Mecz został zamknięty przed zapisaniem zmian."
                : undefined;
          return (
            <PredictionCard
              key={match.id}
              match={{
                ...match,
                context: [roundLabel(match.tournamentRound)],
                statusLabel: statusLabel(match),
                score: completeScore(primaryScore(match)),
                scoreLabel: primaryScoreLabel(match),
                halfTimeScore: completeScore(match.scores.halfTime),
              }}
              editable={editable}
              entry={currentEntry}
              outcomeCounts={
                editor.outcomesCheckedAt !== null &&
                canRevealPrediction(match, editor.outcomesCheckedAt)
                  ? editor.outcomeCounts[match.id]
                  : undefined
              }
              points={
                points === null && match.status.state !== MatchState.Finished ? undefined : points
              }
              provisionalPoints={
                match.status.state === MatchState.Live || match.status.state === MatchState.Break
                  ? saved?.provisionalPoints
                  : undefined
              }
              rejection={rejection}
              onChange={(draft) => updateDraft(match.id, draft)}
              actions={
                <div className="prediction-card-actions">
                  {editable && saved && (
                    <ConfirmAction
                      label="Wycofaj typ"
                      title="Wycofać typ?"
                      description={
                        `${match.homeTeam.name} — ${match.awayTeam.name}. Zapisany wynik ${saved.home} : ${saved.away} zostanie wycofany.` +
                        (draftChanged(draft, saved) ? " Bieżąca edycja pozostanie szkicem." : "")
                      }
                      busy={editor.saving || editor.loading || editor.loadError}
                      destructive
                      onConfirm={() => void withdraw(match)}
                      focusAfterConfirm={() =>
                        document.getElementById(`${match.id}-home`) ??
                        document.getElementById(`${match.id}-details`)
                      }
                    />
                  )}
                  <MatchDetailsDialog match={match}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      id={`${match.id}-details`}
                      aria-label={`Szczegóły: ${match.homeTeam.name} — ${match.awayTeam.name}`}
                    >
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  </MatchDetailsDialog>
                </div>
              }
            />
          );
        }}
      />
    </form>
  );
}
