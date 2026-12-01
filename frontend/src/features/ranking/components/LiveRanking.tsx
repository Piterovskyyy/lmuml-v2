import { useId } from "react";
import type { PlayerRanking } from "../api/player-ranking";

type LiveEntry = NonNullable<PlayerRanking["liveEntries"]>[number];

const pointsFormat = new Intl.NumberFormat("pl-PL");

export function LiveRanking({ entries }: { entries: LiveEntry[] }) {
  const titleId = useId();
  return (
    <section className="ranking-live" aria-labelledby={titleId}>
      <div className="ranking-scope">
        <h2 id={titleId}>Punkty na żywo</h2>
        <p>Punkty z trwających meczów. Trafią do klasyfikacji po rozliczeniu spotkań.</p>
      </div>
      {entries.length > 0 ? (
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
