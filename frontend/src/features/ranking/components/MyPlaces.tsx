import { ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RankingSort, type PlayerRanking } from "../api/player-ranking";
import { polishCount } from "@/lib/polish-count";
import { rankingModes } from "../model/ranking-columns";
import { playerPlaces } from "../model/player-places";

function formatPlaceValue(sort: RankingSort, value: number) {
  return sort === RankingSort.Points
    ? value + "\u00a0pkt"
    : polishCount(value, "trafienie", "trafienia", "trafień");
}

type Props = {
  ranking: PlayerRanking;
  sort: RankingSort;
  onSort: (sort: RankingSort) => void;
  onShowPlayer: () => void;
  /** The table with the player's row is on the page. */
  tableReady: boolean;
  filtered: boolean;
};

export function MyPlaces({ ranking, sort, onSort, onShowPlayer, tableReady, filtered }: Props) {
  const places = playerPlaces(ranking.entries);
  if (!places.length) return null;
  const live = ranking.projectedEntries?.find((entry) => entry.isCurrentPlayer);
  return (
    <section className="my-places" aria-label="Twoje miejsca">
      <div className="my-places-heading">
        <h3>Twoje miejsca</h3>
        <Button type="button" variant="ghost" disabled={!tableReady} onClick={onShowPlayer}>
          {filtered ? "Wyczyść filtr i pokaż mnie" : "Pokaż mnie"} <ArrowDown aria-hidden="true" />
        </Button>
      </div>
      <div className="my-places-list">
        {places.map((place) => (
          <Button
            type="button"
            key={place.sort}
            variant="outline"
            aria-pressed={place.sort === sort}
            onClick={() => onSort(place.sort)}
            aria-label={`Sortuj według: ${place.label}. Twoje miejsce: ${place.position}. Wynik: ${place.value}`}
          >
            <span>{place.label}</span>
            <strong>{place.position}.</strong>
            <span>{formatPlaceValue(place.sort, place.value)}</span>
          </Button>
        ))}
      </div>
      {live && (
        <p>
          Na żywo: {live.position}. miejsce,{" "}
          {formatPlaceValue(sort, live[rankingModes[sort].metric])}
        </p>
      )}
    </section>
  );
}
