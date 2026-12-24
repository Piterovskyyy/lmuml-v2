import { absenceReason } from "../model/absence-reason";
import { ChevronDown } from "lucide-react";
import { useId } from "react";
import type { CareerAbsence } from "../api/player-career";
import { formatCareerDate } from "../model/career-date";

const visibleAbsenceCount = 3;

function AbsenceList({ items }: { items: readonly CareerAbsence[] }) {
  return (
    <ul className="player-career-list" role="list">
      {items.map(({ reason, startDate, endDate }) => (
        <li key={JSON.stringify([reason, startDate, endDate])} className="player-career-absence">
          <strong>{absenceReason(reason)}</strong>
          <span>
            <time dateTime={startDate}>{formatCareerDate(startDate)}</time>
            {endDate ? (
              endDate !== startDate && (
                <>
                  {" – "}
                  <time dateTime={endDate}>{formatCareerDate(endDate)}</time>
                </>
              )
            ) : (
              <>{" · "}Brak daty zakończenia</>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PlayerCareerAbsences({ items }: { items: readonly CareerAbsence[] }) {
  const heading = useId();
  if (items.length === 0) return null;

  const remaining = items.slice(visibleAbsenceCount);
  return (
    <section aria-labelledby={heading}>
      <h5 id={heading}>Historia nieobecności</h5>
      <AbsenceList items={items.slice(0, visibleAbsenceCount)} />
      {remaining.length > 0 && (
        <details className="player-career-more">
          <summary>
            Pozostałe nieobecności ({remaining.length}) <ChevronDown aria-hidden="true" size={14} />
          </summary>
          <AbsenceList items={remaining} />
        </details>
      )}
    </section>
  );
}
