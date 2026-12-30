import { Input } from "@/components/ui/input";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import {
  isPredictionGoalDraft,
  PREDICTION_GOAL_DIGITS,
  PREDICTION_GOAL_PATTERN,
  type PredictionDraft,
} from "../model/prediction-score";

// WebKit can collapse the selection after a tap. Restore it before the first edit
// or on the next frame, whichever comes first. Never reselect an already typed digit.
export function selectScoreOnEntry(input: HTMLInputElement | null) {
  if (!input) return;
  let frame: number | undefined;
  const cancel = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };
  const restore = () => {
    if (frame === undefined) return;
    cancel();
    input.select();
  };
  const select = () => {
    cancel();
    if (!input.value) return;
    input.select();
    frame = requestAnimationFrame(restore);
  };
  const controller = new AbortController();
  const options = { signal: controller.signal };
  input.addEventListener("focus", select, options);
  input.addEventListener("click", select, options);
  input.addEventListener("keydown", restore, options);
  input.addEventListener("beforeinput", restore, options);
  input.addEventListener("blur", cancel, options);
  return () => {
    cancel();
    controller.abort();
  };
}

// WebKit stops scrolling when a field reached with Tab touches the edge of the screen, and leaves it
// under the fixed menu. Tapping and typing never come here, so they cannot move the card.
function uncover(field: HTMLInputElement) {
  const { left, top, bottom, width } = field.getBoundingClientRect();
  const center = left + width / 2;
  const covered = [top + 1, bottom - 1].some(
    (edge) => document.elementFromPoint(center, edge) !== field,
  );
  if (covered) field.scrollIntoView({ block: "center", behavior: "instant" });
}

type Team = Pick<FootballMatch["homeTeam"], "name">;

export function PredictionScoreInputs({
  match,
  draft,
  describedBy,
  onChange,
}: {
  match: { id: string; homeTeam: Team; awayTeam: Team };
  draft: PredictionDraft;
  describedBy?: string;
  onChange: (draft: PredictionDraft) => void;
}) {
  const label = `${match.homeTeam.name} — ${match.awayTeam.name}`;
  const field = (side: keyof PredictionDraft, team: Team) => (
    <Input
      id={side === "home" ? `${match.id}-home` : undefined}
      aria-label={`Gole: ${team.name}, mecz ${label}`}
      aria-describedby={describedBy}
      inputMode="numeric"
      pattern={PREDICTION_GOAL_PATTERN}
      maxLength={PREDICTION_GOAL_DIGITS}
      autoComplete="off"
      placeholder="–"
      value={draft[side]}
      ref={selectScoreOnEntry}
      onKeyUp={({ key, currentTarget }) => {
        if (key === "Tab") uncover(currentTarget);
      }}
      onChange={({ target }) => {
        if (isPredictionGoalDraft(target.value)) onChange({ ...draft, [side]: target.value });
      }}
    />
  );
  return (
    <div className="prediction-inputs">
      {field("home", match.homeTeam)}
      <span aria-hidden="true">:</span>
      {field("away", match.awayTeam)}
    </div>
  );
}
