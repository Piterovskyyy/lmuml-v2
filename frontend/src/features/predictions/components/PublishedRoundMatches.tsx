import { useId, type ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDaySelect } from "@/features/matches/components/MatchDaySelect";
import { MatchRow } from "@/features/matches/components/MatchRow";
import { groupMatchesByDate } from "@/features/matches/model/match-presentation";
import { useMatchDayFilter } from "@/features/matches/model/use-match-day-filter";

export function PublishedRoundMatches({
  matches,
  seasonCode,
  renderMatch,
}: {
  matches: readonly FootballMatch[];
  seasonCode?: string;
  renderMatch?: (match: FootballMatch) => ReactNode;
}) {
  const headingPrefix = useId();
  const days = groupMatchesByDate(matches);
  const { day, selectDay, visibleDays } = useMatchDayFilter(days);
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
