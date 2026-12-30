import { Check } from "lucide-react";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type Ref,
  type SetStateAction,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { isKnockoutMatch } from "@/features/matches/model/competition-stage";
import { OtherOpenRounds } from "@/features/predictions/components/OtherOpenRounds";
import { PredictionScoreInputs } from "@/features/predictions/components/PredictionScoreInputs";
import {
  picksPending,
  RoundPicksPending,
} from "@/features/predictions/components/RoundPicksPending";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import { draftChanged, scoreFromDraft } from "@/features/predictions/model/prediction-score";
import { useRoundDrafts } from "@/features/predictions/model/round-draft-store";
import {
  pickNotice,
  roundSaveStatus,
  summarizeRoundPicks,
} from "@/features/predictions/model/round-picks";
import type { OpenRound } from "@/features/predictions/model/use-other-open-rounds";
import { useRoundPredictions } from "@/features/predictions/model/use-round-predictions";
import { commonCopy } from "@/lib/common-copy";
import { AppPage, roundHash } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import { useFrozen } from "@/lib/use-frozen";
import type { HomeRound } from "../model/home-stage";
import { kickoffGroups } from "../model/kickoff-groups";
import { useEditingHold } from "../model/use-editing-hold";
import { Deadline } from "./Deadline";
import { HomeTeam } from "./HomeFixtureRow";
import "@/features/predictions/predictions.css";
import "./quick-picks.css";

export type QuickPicksHandle = { showMissing: () => void };
/**
 * What the server does not have yet. Unsaved picks are already typed in on this device.
 * A zero count only keeps the place until the player leaves the card.
 */
export type MissingPicks = { count: number; kickoff: string; unsaved: boolean };

type Props = {
  ref?: Ref<QuickPicksHandle>;
  playerId: string;
  round: HomeRound;
  /** Rounds the card showed earlier, until their last kickoff. */
  closedRounds: readonly HomeRound[];
  /** Other open rounds with missing picks. */
  otherRounds: readonly OpenRound[];
  active: boolean;
  csrfToken: string;
  refreshSession: () => void;
  refreshFixtures: () => void;
  onEdit: (roundId: string) => void;
  onMissingChange: Dispatch<SetStateAction<MissingPicks | undefined>>;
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

/** Reads the round again, because a save that lost its answer can still have stored the picks. */
function MissedPicks({
  playerId,
  round,
  active,
  csrfToken,
  refreshSession,
  refreshFixtures,
}: Omit<Props, "ref" | "closedRounds" | "otherRounds" | "onEdit" | "onMissingChange">) {
  const { drafts } = useRoundDrafts(playerId, round.id);
  const predictions = useRoundPredictions(
    playerId,
    round.id,
    round.matches,
    active && round.matches.some(({ id }) => drafts[id]),
    csrfToken,
    refreshSession,
    refreshFixtures,
  );
  const { tooLate } = summarizeRoundPicks(predictions, round.matches);
  if (picksPending(predictions.editor) || tooLate.length === 0) return null;
  const names = (withSavedPick: boolean) =>
    tooLate
      .filter((match) => (predictions.entry(match).saved !== null) === withSavedPick)
      .map(({ homeTeam, awayTeam }) => `${homeTeam.name} – ${awayTeam.name}`)
      .join(", ");
  const missing = names(false);
  const outdated = names(true);
  return (
    <p role="status">
      {[
        missing && predictionCopy.missedKickoff(missing),
        outdated && predictionCopy.missedChange(outdated),
      ]
        .filter(Boolean)
        .join(" ")}
    </p>
  );
}

export function QuickPicks({
  ref,
  playerId,
  round,
  closedRounds,
  otherRounds,
  active,
  csrfToken,
  refreshSession,
  refreshFixtures,
  onEdit,
  onMissingChange,
}: Props) {
  const titleId = useId();
  const { card, cardRef, fieldsRef, held, hold } = useEditingHold<MissingPicks | undefined>();
  const saveButton = useRef<HTMLButtonElement>(null);
  const listedRounds = useFrozen(otherRounds, Boolean(held)).filter(({ id }) => id !== round.id);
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
  // A save that lost its answer may have stored the picks. After a failed refresh a pick that looks
  // missing may be saved too, while a typed one still is not.
  const unknown = pending || editor.recovering;
  const missingShortcut: MissingPicks | undefined =
    !unknown && !editor.loadError && firstMissing
      ? { count: missingMatches.length, kickoff: firstMissing.kickoff, unsaved: false }
      : undefined;
  const unsavedKickoffs = groups
    .filter(({ matches }) => matches.some((match) => changed.includes(match)))
    .map(({ kickoff }) => kickoff);
  // The shortcut is above the fields and WebKit does not make up for a change of its height, so the
  // next tap would land in another match. Until the player leaves the card it keeps its kind, and
  // its place once that is no longer true.
  const heldKickoff = unsavedKickoffs.find((kickoff) => kickoff === held?.value?.kickoff);
  const unsavedShortcut: MissingPicks | undefined =
    !unknown && unsaved
      ? { count: changed.length, kickoff: heldKickoff ?? unsavedKickoffs[0], unsaved }
      : undefined;
  let shortcut = unsavedShortcut ?? missingShortcut;
  if (held) {
    shortcut = held.value && (held.value.unsaved ? unsavedShortcut : missingShortcut);
  }
  const { count, kickoff, unsaved: shortcutToSaving = false } = shortcut ?? {};
  const keepPlace = Boolean(held);
  useEffect(() => {
    onMissingChange((shown) => {
      if (count && kickoff) return { count, kickoff, unsaved: shortcutToSaving };
      return keepPlace && shown ? { ...shown, count: 0 } : undefined;
    });
  }, [count, kickoff, shortcutToSaving, keepPlace, onMissingChange]);
  const startTyping = () => hold(shortcut);

  useImperativeHandle(ref, () => ({
    showMissing() {
      const toType = shortcutToSaving
        ? undefined
        : groups.find(({ matches }) =>
            matches.some(
              (match) => missingMatches.includes(match) && !scoreFromDraft(entry(match).draft),
            ),
          );
      const toSave = !toType && ready.length > 0;
      // Phones open the keyboard only when the field gains focus within the tap itself.
      if (!toSave) flushSync(() => setChosenKickoff(toType?.kickoff ?? unsavedKickoffs[0]));
      const nextStep = toSave
        ? saveButton.current
        : !toType && card.current?.querySelector<HTMLButtonElement>("[data-review-draft]");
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
            startTyping();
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
    <section ref={cardRef} className="home-card home-picks" aria-labelledby={titleId}>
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
      <OtherOpenRounds rounds={listedRounds} />
      {editor.loadError && (
        <div className="home-picks-problem">
          <p role="alert">Nie udało się odświeżyć Twoich typów.</p>
          <Button type="button" variant="outline" onClick={refreshSession}>
            {commonCopy.retry}
          </Button>
        </div>
      )}
      {closedRounds.map((closed) => (
        <MissedPicks
          key={closed.id}
          round={closed}
          {...{ playerId, active, csrfToken, refreshSession, refreshFixtures }}
        />
      ))}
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
          onFocus={startTyping}
          onInput={focusNextEmpty}
          onSubmit={(event) => {
            event.preventDefault();
            startTyping();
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
          <div ref={fieldsRef} className="home-pick-list">
            {selected.matches.map(pickRow)}
          </div>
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
