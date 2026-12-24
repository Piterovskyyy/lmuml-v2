import { polishCount } from "@/lib/polish-count";
import { useId, type Ref } from "react";
import { RankingSort, type PlayerRanking } from "../api/player-ranking";

type LiveEntry = NonNullable<PlayerRanking["liveEntries"]>[number];
type ProjectedEntry = NonNullable<PlayerRanking["projectedEntries"]>[number];

const pointsFormat = new Intl.NumberFormat("pl-PL");

export function LiveRanking({
  entries,
  projected,
  sort,
  sectionRef,
}: {
  entries: LiveEntry[];
  projected?: ProjectedEntry[];
  sort: RankingSort;
  sectionRef: Ref<HTMLElement>;
}) {
  const titleId = useId();
  return (
    <section ref={sectionRef} tabIndex={-1} className="ranking-live" aria-labelledby={titleId}>
      <div className="ranking-scope">
        <h2 id={titleId}>Punkty na żywo</h2>
        <p>
          {projected
            ? "Przewidywane miejsca przy obecnych wynikach. Oficjalna klasyfikacja zmieni się po rozliczeniu spotkań."
            : "Punkty z trwających meczów. Trafią do klasyfikacji po rozliczeniu spotkań."}
        </p>
      </div>
      {projected && projected.length > 0 ? (
        <ol className="ranking-live-list ranking-projected-list">
          {projected.map((entry, index) => (
            <li key={`${entry.displayName}-${index}`}>
              <span className="ranking-position" aria-label={`${entry.position}. miejsce na żywo`}>
                {entry.position}
              </span>
              <div className="ranking-projected-player">
                <span className="ranking-player-name">
                  {entry.displayName}
                  {entry.isCurrentPlayer && <span className="ranking-player-self">Ty</span>}
                </span>
                <small>
                  {entry.officialPosition === null
                    ? "Nowy w klasyfikacji"
                    : `Oficjalnie: ${entry.officialPosition}. miejsce`}
                </small>
              </div>
              <div className="ranking-projected-points">
                <strong data-negative={entry.points < 0}>
                  {pointsFormat.format(entry.points)} pkt
                </strong>
                {entry.livePredictions > 0 && (
                  <small>{pointsFormat.format(entry.livePoints)} pkt na żywo</small>
                )}
                {sort === RankingSort.ExactScores && <small>{entry.exactScores} dokł. wyn.</small>}
                {sort === RankingSort.Outcomes && (
                  <small>
                    {polishCount(entry.correctOutcomes, "trafienie", "trafienia", "trafień")} 1/X/2
                  </small>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : !projected && entries.length > 0 ? (
        <ul className="ranking-live-list">
          {entries.map((entry, index) => (
            <li key={`${entry.displayName}-${index}`}>
              <span className="ranking-player-name">
                {entry.displayName}
                {entry.isCurrentPlayer && <span className="ranking-player-self">Ty</span>}
              </span>
              <strong data-negative={entry.points < 0}>
                {pointsFormat.format(entry.points)} pkt
              </strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ranking-status">Brak punktów na żywo dla tej nazwy.</p>
      )}
    </section>
  );
}
