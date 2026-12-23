import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDaySelect } from "@/features/matches/components/MatchDaySelect";
import { MatchRow } from "@/features/matches/components/MatchRow";
import { groupMatchesByDate } from "@/features/matches/model/match-presentation";
import { ALL_MATCH_DAYS, useMatchDayFilter } from "@/features/matches/model/use-match-day-filter";

export function PublishedRoundMatches({
  matches,
  seasonCode,
  renderMatch,
  focusRequest,
  onMatchFocused,
}: {
  matches: readonly FootballMatch[];
  seasonCode?: string;
  renderMatch?: (match: FootballMatch) => ReactNode;
  focusRequest?: { matchId: string };
  onMatchFocused?: () => void;
}) {
  const headingPrefix = useId();
  const targetSection = useRef<HTMLElement>(null);
  const days = groupMatchesByDate(matches);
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
    field?.focus({ preventScroll: true });
    if (field) {
      // On short screens center the actual field, even when large text makes the card taller.
      const target =
        window.innerHeight < 650 ? field : (field.closest(".prediction-matchup") ?? card);
      target?.scrollIntoView?.({ block: "center", behavior: "instant" });
    }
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
            <CalendarDays size={16} aria-hidden="true" />
            <h3 id={`${headingPrefix}-${day.key}`}>{day.label}</h3>
            {day.key !== "unknown" && <span>Czas polski</span>}
          </div>
          <div className={renderMatch ? "prediction-cards" : "match-day-list"}>
            {day.matches.map((match) =>
              renderMatch ? (
                renderMatch(match)
              ) : (
                <MatchRow key={match.id} match={match} seasonCode={seasonCode} />
              ),
            )}
          </div>
        </section>
      ))}
    </>
  );
}
