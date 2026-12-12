import { ChevronDown, Trophy } from "lucide-react";
import { useId } from "react";
import type { CareerTrophy } from "../api/career-trophies";
import "./career-trophies.css";

const visibleTrophyCount = 4;

function CareerTrophyList({ items }: { items: readonly CareerTrophy[] }) {
  return (
    <ul className="career-trophy-list" role="list">
      {items.map(({ competition, country, season }) => (
        <li key={JSON.stringify([competition, country, season])}>
          <div className="career-trophy-name">
            <strong>{competition}</strong>
            {country && <span>{country}</span>}
          </div>
          <span className="career-trophy-season">{season}</span>
        </li>
      ))}
    </ul>
  );
}

export function CareerTrophies({
  items,
  heading: Heading,
  className,
}: {
  items: readonly CareerTrophy[];
  heading: "h4" | "h5";
  className?: string;
}) {
  const headingId = useId();
  if (items.length === 0) return null;

  const remaining = items.slice(visibleTrophyCount);
  return (
    <section className={className} aria-labelledby={headingId}>
      <Heading id={headingId} className="career-trophy-heading">
        <Trophy aria-hidden="true" size={16} /> Trofea w karierze
      </Heading>
      <CareerTrophyList items={items.slice(0, visibleTrophyCount)} />
      {remaining.length > 0 && (
        <details className="career-trophy-more">
          <summary>
            Pozostałe trofea ({remaining.length}) <ChevronDown aria-hidden="true" size={16} />
          </summary>
          <CareerTrophyList items={remaining} />
        </details>
      )}
    </section>
  );
}
