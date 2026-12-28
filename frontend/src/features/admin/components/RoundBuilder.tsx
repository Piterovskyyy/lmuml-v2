import { Checkbox } from "@/components/ui/checkbox";
import { FieldSelect } from "@/components/ui/field-select";
import { useId, useState, type FormEvent } from "react";
import { CalendarDays, CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { polishCount } from "@/lib/polish-count";
import type { AdminRound, MatchGroup, RoundWorkspace, SaveDraft } from "../api/admin-rounds";

const minimumRoundNumber = 1;
const maximumRoundNumber = 9999;
const unknownKickoffLabel = "Termin do ustalenia";

const polishDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeZone: DISPLAY_TIME_ZONE,
});
const polishKickoff = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});
const calendarDate = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: "UTC" });

function GroupChoice({
  group,
  selected,
  assignedRound,
  busy,
  onSelect,
}: {
  group: MatchGroup;
  selected: boolean;
  assignedRound?: AdminRound;
  busy: boolean;
  onSelect: (key: string, selected: boolean) => void;
}) {
  const choiceId = useId();
  const dates = [
    ...new Set(
      group.matches.flatMap((match) =>
        match.kickoffAt ? [polishDate.format(new Date(match.kickoffAt))] : [],
      ),
    ),
  ];
  return (
    <div className="admin-group" data-selected={selected}>
      <label className="admin-group-choice">
        <Checkbox
          checked={selected}
          disabled={busy || !!group.assignedRoundId}
          aria-labelledby={`${choiceId}-title`}
          aria-describedby={`${choiceId}-description`}
          onChange={(event) => onSelect(group.key, event.target.checked)}
        />
        <span>
          <strong id={`${choiceId}-title`}>{group.label}</strong>
          <span className="admin-group-meta" id={`${choiceId}-description`}>
            {group.assignedRoundId
              ? assignedRound
                ? `Przypisany do rundy ${assignedRound.number}`
                : "Blok przypisany do rundy"
              : group.matches.length === 0
                ? "Rezerwacja finału. Spotkanie dodasz, gdy pojawi się w terminarzu."
                : `${polishCount(group.matches.length, "mecz", "mecze", "meczów")} · ${dates.join(", ") || unknownKickoffLabel}`}
          </span>
        </span>
      </label>
      {group.matches.length > 0 && (
        <details className="admin-fixtures">
          <summary>Podgląd spotkań</summary>
          <ul>
            {group.matches.map((match) => (
              <li key={match.id}>
                <span>
                  {match.homeTeam} – {match.awayTeam}
                </span>
                {match.kickoffAt ? (
                  <time dateTime={match.kickoffAt}>
                    {polishKickoff.format(new Date(match.kickoffAt))}
                  </time>
                ) : (
                  <span className="admin-muted">{unknownKickoffLabel}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export type RoundSelection = { customNumber?: string; selectedKeys: string[] };

export function RoundBuilder({
  selection,
  onSelectionChange,
  workspace,
  busy,
  onSave,
}: {
  workspace: RoundWorkspace;
  selection: RoundSelection;
  onSelectionChange: (selection: RoundSelection) => void;
  busy: boolean;
  onSave: (draft: SaveDraft) => void;
}) {
  const { customNumber, selectedKeys } = selection;
  const number = customNumber ?? String(workspace.nextNumber);
  function setSelectedKeys(keys: string[]) {
    onSelectionChange({ ...selection, selectedKeys: keys });
  }
  const [phaseFilter, setPhaseFilter] = useState("");
  const phase = workspace.calendar.find((item) => item.tournamentRound === phaseFilter);
  const visibleGroups = phase
    ? workspace.groups.filter((group) => group.tournamentRound === phase.tournamentRound)
    : workspace.groups;
  const groups = workspace.groups.filter(
    (group) => selectedKeys.includes(group.key) && !group.assignedRoundId,
  );
  const hiddenSelectionCount = phase
    ? groups.filter((group) => group.tournamentRound !== phase.tournamentRound).length
    : 0;
  const matchCount = groups.reduce((total, group) => total + group.matches.length, 0);
  const selectedNumber = Number(number);
  const validNumber =
    Number.isInteger(selectedNumber) &&
    selectedNumber >= minimumRoundNumber &&
    selectedNumber <= maximumRoundNumber;
  const numberTaken = workspace.rounds.some((round) => round.number === selectedNumber);
  const missingSelection = groups.length !== selectedKeys.length;
  const canSave = !busy && !missingSelection && validNumber && !numberTaken && matchCount > 0;

  function selectGroup(key: string, selected: boolean) {
    setSelectedKeys(
      selected ? [...selectedKeys, key] : selectedKeys.filter((item) => item !== key),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    onSave({
      seasonCode: workspace.season.code,
      number: selectedNumber,
      groups: groups.map((group) => ({
        key: group.key,
        matchIds: group.matches.map((match) => match.id),
      })),
    });
  }

  return (
    <form
      className="admin-panel admin-builder"
      onSubmit={submit}
      aria-labelledby="round-builder-title"
    >
      <h2 id="round-builder-title">
        <CalendarDays size={20} aria-hidden="true" /> Nowa runda
      </h2>
      {missingSelection && (
        <p role="alert">
          Część wybranych bloków jest już niedostępna.
          <Button
            type="button"
            variant="outline"
            onClick={() => setSelectedKeys(groups.map((group) => group.key))}
          >
            Zostaw dostępne bloki
          </Button>
        </p>
      )}
      <p className="admin-muted">
        Wybierz jeden lub kilka całych bloków. Możesz przejrzeć mecze przed zapisem. Bloki dwumeczów
        pojawiają się, gdy terminarz zawiera wszystkie pary i oba spotkania.
      </p>
      <label className="admin-field admin-round-number">
        Numer rundy
        <Input
          type="number"
          min={minimumRoundNumber}
          max={maximumRoundNumber}
          value={number}
          required
          disabled={busy}
          aria-invalid={numberTaken || undefined}
          aria-describedby={numberTaken ? "round-number-error" : undefined}
          onChange={(event) =>
            onSelectionChange({ ...selection, customNumber: event.target.value })
          }
        />
      </label>
      {numberTaken && (
        <p className="admin-error" id="round-number-error">
          Ten numer jest już używany.
        </p>
      )}
      <fieldset className="admin-groups">
        <legend>Bloki meczowe</legend>
        {workspace.calendar.length > 0 && (
          <div className="admin-round-calendar">
            <label className="admin-field">
              Etap rozgrywek
              <FieldSelect
                label="Etap rozgrywek"
                value={phase?.tournamentRound ?? ""}
                disabled={busy}
                onChange={setPhaseFilter}
                options={[
                  { value: "", label: "Wszystkie etapy" },
                  ...workspace.calendar.map((item) => ({
                    value: item.tournamentRound,
                    label: item.label,
                  })),
                ]}
              />
            </label>
            {phase && phase.dates.length > 0 && (
              <dl className="admin-calendar-dates">
                <dt>Daty etapu w kalendarzu API-Football</dt>
                <dd>
                  {phase.dates.map((date) => (
                    <time key={date} dateTime={date}>
                      {calendarDate.format(new Date(date))}
                    </time>
                  ))}
                </dd>
              </dl>
            )}
          </div>
        )}
        {visibleGroups.length === 0 && (
          <p>
            {phase
              ? "Brak gotowych bloków dla tego etapu."
              : "Brak bloków do wyboru w tym sezonie."}
          </p>
        )}
        {visibleGroups.map((group) => (
          <GroupChoice
            key={group.key}
            group={group}
            selected={selectedKeys.includes(group.key)}
            assignedRound={workspace.rounds.find((round) => round.id === group.assignedRoundId)}
            busy={busy}
            onSelect={selectGroup}
          />
        ))}
      </fieldset>
      <div className="admin-builder-footer">
        <p role="status">
          <strong>{polishCount(groups.length, "blok", "bloki", "bloków")}</strong>,{" "}
          <strong>{polishCount(matchCount, "mecz", "mecze", "meczów")}</strong>
          {hiddenSelectionCount > 0 && (
            <span className="admin-group-meta">
              Wybrane w innych etapach ({hiddenSelectionCount})
            </span>
          )}
          {groups.length > 0 && matchCount === 0 && (
            <span className="admin-group-meta">Dodaj też blok z zaplanowanym spotkaniem.</span>
          )}
        </p>
        <Button type="submit" disabled={!canSave}>
          <CircleCheck aria-hidden="true" /> Zapisz szkic
        </Button>
      </div>
    </form>
  );
}
