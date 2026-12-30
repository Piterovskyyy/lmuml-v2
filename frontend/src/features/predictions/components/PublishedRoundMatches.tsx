import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDaySelect } from "@/features/matches/components/MatchDaySelect";
import { MatchRow } from "@/features/matches/components/MatchRow";
import { isFinal, isResolvedMatch } from "@/features/matches/model/competition-stage";
import {
  groupMatchesByDate,
  type MatchDateGroup,
} from "@/features/matches/model/match-presentation";
import { ALL_MATCH_DAYS, useMatchDayFilter } from "@/features/matches/model/use-match-day-filter";

/** A final can share its round with semi-finals from a month earlier. */
function finalFirst(days: MatchDateGroup[]) {
  const finalDay = days.find(({ matches }) => matches.some(isFinal));
  const earlier = days.filter((day) => day !== finalDay);
  // Until they are over, the semi-finals are what the round is about.
  const semiFinalsOver = earlier.every(({ matches }) => matches.every(isResolvedMatch));
  return finalDay && semiFinalsOver ? [finalDay, ...earlier] : days;
}

export function PublishedRoundMatches({
  matches,
  seasonCode,
  renderMatch,
  openMatches,
  openedMatch,
  focusRequest,
  onMatchFocused,
}: {
  matches: readonly FootballMatch[];
  seasonCode?: string;
  renderMatch?: (match: FootballMatch) => ReactNode;
  /** Matches that still take picks. */
  openMatches?: readonly FootballMatch[];
  /** The match whose details are open in a row from `renderMatch`. */
  openedMatch?: FootballMatch | null;
  focusRequest?: { matchId: string; review?: boolean };
  onMatchFocused?: () => void;
}) {
  const headingPrefix = useId();
  const targetSection = useRef<HTMLElement>(null);
  const [openedRow, setOpenedRow] = useState<FootballMatch | null>(null);
  const open = new Set(openMatches?.map((match) => match.id));
  const openDays: MatchDateGroup[] = [];
  const closedDays: MatchDateGroup[] = [];
  for (const day of groupMatchesByDate(matches, openedMatch ?? openedRow)) {
    (day.matches.some((match) => open.has(match.id)) ? openDays : closedDays).push(day);
  }
  const days = [...openDays, ...finalFirst(closedDays)];
  const { day, selectDay, visibleDays } = useMatchDayFilter(days);
  const targetDay =
    focusRequest &&
    days.find(({ matches: dayMatches }) =>
      dayMatches.some((match) => match.id === focusRequest.matchId),
    );

  useLayoutEffect(() => {
    if (!focusRequest) return;
    if (targetDay && day !== ALL_MATCH_DAYS && day !== targetDay.key) {
      selectDay(targetDay.key);
      return;
    }
    const card = Array.from(
      targetSection.current?.querySelectorAll<HTMLElement>("[data-prediction-match]") ?? [],
    ).find((element) => element.dataset.predictionMatch === focusRequest.matchId);
    const fields = Array.from(
      card?.querySelectorAll<HTMLInputElement>("input[inputmode=numeric]") ?? [],
    );
    const field = fields.find((input) => input.value === "") ?? fields[0];
    const confirm =
      focusRequest.review && card?.querySelector<HTMLButtonElement>("[data-review-draft]");
    const control = confirm || field;
    control?.focus({ preventScroll: true });
    const target = confirm || field?.closest(".prediction-matchup") || card;
    target?.scrollIntoView?.({ block: "center", behavior: "instant" });
    onMatchFocused?.();
  }, [day, focusRequest, onMatchFocused, selectDay, targetDay]);

  if (days.length === 0) return <p className="published-message">Brak meczów w tej kolejce.</p>;

  return (
    <>
      <MatchDaySelect
        className="match-day-select-separated"
        groups={days}
        value={day}
        onChange={selectDay}
      />
      {visibleDays.map((day) => (
        <section
          className="published-day"
          key={day.key}
          ref={day.key === targetDay?.key ? targetSection : undefined}
          aria-labelledby={`${headingPrefix}-${day.key}`}
        >
          <div className="date-heading">
            <h3 id={`${headingPrefix}-${day.key}`}>{day.label}</h3>
            {day.key !== "unknown" && <span>Czas polski</span>}
          </div>
          <div className={renderMatch ? "prediction-cards" : "match-day-list"}>
            {day.matches.map((match) =>
              renderMatch ? (
                renderMatch(match)
              ) : (
                <MatchRow
                  key={match.id}
                  match={match}
                  seasonCode={seasonCode}
                  onOpenMatchChange={setOpenedRow}
                />
              ),
            )}
          </div>
        </section>
      ))}
    </>
  );
}
