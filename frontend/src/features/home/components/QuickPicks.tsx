import { Check } from "lucide-react";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { isKnockoutMatch } from "@/features/matches/model/competition-stage";
import { PredictionScoreInputs } from "@/features/predictions/components/PredictionScoreInputs";
import {
  picksPending,
  RoundPicksPending,
} from "@/features/predictions/components/RoundPicksPending";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import { draftChanged, scoreFromDraft } from "@/features/predictions/model/prediction-score";
import {
  pickNotice,
  roundSaveStatus,
  summarizeRoundPicks,
} from "@/features/predictions/model/round-picks";
import { useRoundPredictions } from "@/features/predictions/model/use-round-predictions";
import { commonCopy } from "@/lib/common-copy";
import { AppPage, roundHash } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import type { HomeRound } from "../model/home-stage";
import { kickoffGroups } from "../model/kickoff-groups";
import { Deadline } from "./Deadline";
import { HomeTeam } from "./HomeFixtureRow";
import "@/features/predictions/predictions.css";
import "./quick-picks.css";

export type QuickPicksHandle = { showMissing: () => void };
/** What the server does not have yet. Unsaved picks are already typed in on this device. */
export type MissingPicks = { count: number; kickoff: string; unsaved: boolean };

type Props = {
  ref?: Ref<QuickPicksHandle>;
  playerId: string;
  round: HomeRound;
  active: boolean;
  csrfToken: string;
  refreshSession: () => void;
  refreshFixtures: () => void;
  onEdit: (roundId: string) => void;
  onMissingChange: (missing: MissingPicks | undefined) => void;
};

const checkingSave = "Sprawdzam zapis…";

/** One digit completes most scores, so move on to the next empty field. */
function focusNextEmpty({ target, nativeEvent, currentTarget }: FormEvent<HTMLElement>) {
  if (!(target instanceof HTMLInputElement) || !/^\d$/.test(target.value)) return;
  if (nativeEvent instanceof InputEvent && nativeEvent.inputType.startsWith("delete")) return;
  const fields = [...currentTarget.querySelectorAll("input")];
  const next: HTMLInputElement | undefined = fields[fields.indexOf(target) + 1];
  if (next && !next.value) next.focus({ preventScroll: true });
}

export function QuickPicks({
  ref,
  playerId,
  round,
  active,
  csrfToken,
  refreshSession,
  refreshFixtures,
  onEdit,
  onMissingChange,
}: Props) {
  const titleId = useId();
  const card = useRef<HTMLElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const [chosenKickoff, setChosenKickoff] = useState<string>();
  const predictions = useRoundPredictions(
    playerId,
    round.id,
    round.matches,
    active,
    csrfToken,
    refreshSession,
    refreshFixtures,
  );
  const { editor, entry, updateDraft, confirmDraft, temporary, save } = predictions;
  const pending = picksPending(editor);
  const picks = summarizeRoundPicks(predictions, round.matches);
  const { openMatches, missingMatches, changed, tooLate, ready, savedCount } = picks;
  const groups = kickoffGroups(openMatches);
  const missingIn = (matches: readonly FootballMatch[]) =>
    matches.filter((match) => missingMatches.includes(match)).length;
  const firstMissing = groups.find(({ matches }) => missingIn(matches) > 0);
  const selected =
    groups.find(({ kickoff }) => kickoff === chosenKickoff) ?? firstMissing ?? groups.at(0);

  const unsaved = changed.length > 0;
  // After a failed refresh a pick that looks missing may be saved. A typed one still is not,
  // unless its save lost the answer.
  const missingUnknown = pending || editor.recovering || (editor.loadError && !unsaved);
  const missingCount = missingUnknown ? 0 : (unsaved ? changed : missingMatches).length;
  const missingKickoff = unsaved
    ? groups.find(({ matches }) => matches.some((match) => changed.includes(match)))?.kickoff
    : firstMissing?.kickoff;
  useEffect(() => {
    onMissingChange(
      missingCount > 0 && missingKickoff
        ? { count: missingCount, kickoff: missingKickoff, unsaved }
        : undefined,
    );
  }, [missingCount, missingKickoff, unsaved, onMissingChange]);

  useImperativeHandle(ref, () => ({
    showMissing() {
      // Phones open the keyboard only when the field gains focus within the tap itself.
      if (ready.length === 0) flushSync(() => setChosenKickoff(missingKickoff));
      const nextStep =
        ready.length > 0
          ? saveButton.current
          : card.current?.querySelector<HTMLButtonElement>("[data-review-draft]");
      if (nextStep) {
        nextStep.scrollIntoView({ block: "center", behavior: "instant" });
        nextStep.focus({ preventScroll: true });
        return;
      }
      card.current?.scrollIntoView?.({ block: "start", behavior: "instant" });
      const fields = [...(card.current?.querySelectorAll("input") ?? [])];
      fields.find(({ value }) => !value)?.focus({ preventScroll: true });
    },
  }));

  if (pending) {
    return active ? (
      <div className={editor.loadError ? undefined : "home-loading-picks"}>
        <RoundPicksPending
          editor={editor}
          playerId={playerId}
          roundId={round.id}
          onRetry={refreshSession}
        />
      </div>
    ) : null;
  }

  if (!selected && tooLate.length === 0) return null;
  const heading = editor.recovering
    ? "Twoje typy"
    : unsaved
      ? predictionCopy.unsavedCount(changed.length)
      : missingMatches.length > 0
        ? `Brakuje ${polishCount(missingMatches.length, "typu", "typów", "typów")}`
        : tooLate.length > 0
          ? "Nie wszystkie typy są zapisane"
          : "Masz wszystkie typy";
  const maybeSaved = (match: FootballMatch) =>
    editor.pendingSave?.some(({ matchId }) => matchId === match.id);

  function pickState(match: FootballMatch) {
    const { draft, saved } = entry(match);
    if (maybeSaved(match)) return { text: checkingSave };
    if (draftChanged(draft, saved)) {
      return { tone: "warning", text: scoreFromDraft(draft) ? "Niezapisany" : "Wpisz oba wyniki" };
    }
    return saved
      ? { tone: "success", text: "Zapisany" }
      : { tone: "warning", text: predictionCopy.noPick };
  }

  function pickRow(match: FootballMatch) {
    const stateId = `${match.id}-state`;
    const { tone, text } = pickState(match);
    const { draft, needsReview } = entry(match);
    const notice = pickNotice(predictions, match);
    return (
      <div
        key={match.id}
        className="home-pick"
        role="group"
        aria-label={`Twój typ: ${match.homeTeam.name} – ${match.awayTeam.name}`}
      >
        <div className="home-pick-teams">
          <HomeTeam team={match.homeTeam} />
          <HomeTeam team={match.awayTeam} />
        </div>
        <PredictionScoreInputs
          match={match}
          draft={draft}
          describedBy={stateId}
          onChange={(next) => {
            setChosenKickoff(selected?.kickoff);
            onEdit(round.id);
            updateDraft(match, next);
          }}
        />
        <p className="home-pick-state" id={stateId} data-tone={tone}>
          {text}
          {notice && <span>{notice}</span>}
        </p>
        {needsReview && (
          <Button
            type="button"
            variant="outline"
            data-review-draft
            disabled={editor.saving || editor.loading || editor.loadError}
            onClick={() => confirmDraft(match)}
          >
            {predictionCopy.confirmDraft}
          </Button>
        )}
      </div>
    );
  }

  return (
    <section ref={card} className="home-card home-picks" aria-labelledby={titleId}>
      <header className="home-card-title">
        <h2 className="home-card-heading" id={titleId}>
          {heading}
        </h2>
        {selected && (
          <span className="home-picks-count">
            <span className="sr-only">Zapisane typy: </span>
            {savedCount} z {savedCount + missingMatches.length}
          </span>
        )}
      </header>
      {editor.loadError && (
        <div className="home-picks-problem">
          <p role="alert">Nie udało się odświeżyć Twoich typów.</p>
          <Button type="button" variant="outline" onClick={refreshSession}>
            {commonCopy.retry}
          </Button>
        </div>
      )}
      {tooLate.map((match) => (
        <p key={match.id} role="status">
          {match.homeTeam.name} – {match.awayTeam.name}:{" "}
          {maybeSaved(match) ? checkingSave : pickNotice(predictions, match)}
        </p>
      ))}
      {selected && (
        <form
          // An unconfirmed save must be checked before the player sends the same scores again.
          inert={Boolean(editor.recovering)}
          aria-label="Szybkie typowanie"
          noValidate
          onInput={focusNextEmpty}
          onSubmit={(event) => {
            event.preventDefault();
            setChosenKickoff(selected.kickoff);
            void save(ready);
          }}
        >
          {groups.length > 1 && (
            <div className="home-kickoffs" role="group" aria-label="Godzina meczów">
              {groups.map(({ kickoff, label, matches }) => {
                const missing = missingIn(matches);
                return (
                  <button
                    key={kickoff}
                    type="button"
                    aria-pressed={kickoff === selected.kickoff}
                    onClick={() => setChosenKickoff(kickoff)}
                  >
                    <strong>{label}</strong>
                    <span data-missing={missing > 0}>
                      {missing > 0 ? `brakuje ${missing}` : `${matches.length} z ${matches.length}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <p>
            <Deadline kickoff={selected.kickoff} />
          </p>
          {selected.matches.some(isKnockoutMatch) && <p>{predictionCopy.regulationTimeOnly}</p>}
          <div className="home-pick-list">{selected.matches.map(pickRow)}</div>
          <div className="home-picks-save">
            <div>
              <p role="status">
                {editor.recovering
                  ? checkingSave
                  : roundSaveStatus(editor, picks, round.unavailableMatchCount)}
              </p>
              {changed.length > 0 && temporary && (
                <p role="alert">Szkic tylko w tej karcie. Zapisz typy przed jej zamknięciem.</p>
              )}
            </div>
            <Button ref={saveButton} type="submit" disabled={editor.saving || ready.length === 0}>
              <Check aria-hidden="true" /> {predictionCopy.save}
              {ready.length > 0 && ` (${ready.length})`}
            </Button>
          </div>
        </form>
      )}
      <Button asChild variant="link">
        <a href={roundHash(AppPage.Predictions, round.id)}>Wszystkie typy rundy {round.number}</a>
      </Button>
    </section>
  );
}
