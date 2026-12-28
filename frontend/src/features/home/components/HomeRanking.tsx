import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { metricLabels, rankingModes } from "@/features/ranking/model/ranking-columns";
import type { playerPlaces } from "@/features/ranking/model/player-places";
import { AppPage, duelHash, PLAYER_PAGES, rankingSortHash } from "@/lib/player-routes";
import { cn } from "@/lib/utils";
import { rowsAroundPlayer, type StandingRow } from "../model/standing";
import "./home-ranking.css";

const DESKTOP_ROWS = 9;
const PHONE_ROWS = 5;
const PHONE_ROWS_DURING_MATCHES = 3;

const numberFormat = new Intl.NumberFormat("pl-PL");
const differenceFormat = new Intl.NumberFormat("pl-PL", { signDisplay: "exceptZero" });

export type LiveRankingState = { shownAt?: string };

export function HomeRanking({
  rows,
  live,
  duelRoundId,
  places,
}: {
  rows: readonly StandingRow[] | undefined;
  /** Set during matches. `shownAt` is the time of the last results when they are delayed. */
  live?: LiveRankingState;
  duelRoundId?: string;
  places: ReturnType<typeof playerPlaces>;
}) {
  const player = rows?.find((row) => row.isCurrentPlayer);
  const desktop = rowsAroundPlayer(rows ?? [], DESKTOP_ROWS);
  const phone = rowsAroundPlayer(
    rows ?? [],
    live && player ? PHONE_ROWS_DURING_MATCHES : PHONE_ROWS,
  );
  const [title, pointsLabel] = !live
    ? ["Ranking", "Punkty"]
    : live.shownAt
      ? [`Ranking o ${live.shownAt}`, `O ${live.shownAt}`]
      : ["Ranking na żywo", "Na żywo"];
  const detail = live
    ? { label: "Rozliczone", value: (row: StandingRow) => row.points - row.livePoints }
    : player
      ? {
          label: "Różnica",
          value: (row: StandingRow) =>
            row.isCurrentPlayer ? "Ty" : differenceFormat.format(row.points - player.points),
        }
      : { label: "Dokładne", value: (row: StandingRow) => row.exactScores };

  function name({ displayName, playerId, isCurrentPlayer }: StandingRow) {
    if (live || isCurrentPlayer || !playerId || !duelRoundId) return displayName;
    return (
      <a href={duelHash(duelRoundId, playerId)} aria-label={`Pojedynek: ${displayName}`}>
        <span>{displayName}</span>
      </a>
    );
  }

  return (
    <section className="home-card home-ranking" aria-labelledby="home-ranking-title">
      <header className="home-card-title">
        <h2 className="home-card-heading" id="home-ranking-title">
          {title}
        </h2>
        <Button asChild variant="link">
          <a href={PLAYER_PAGES[AppPage.Ranking].href}>Cały ranking</a>
        </Button>
      </header>
      {!rows ? (
        <p role="status">Wczytuję ranking…</p>
      ) : rows.length === 0 ? (
        <p>Ranking pojawi się po rozliczeniu pierwszych typów.</p>
      ) : (
        <table
          className="home-ranking-table"
          data-live={Boolean(live)}
          aria-labelledby="home-ranking-title"
        >
          <thead>
            <tr>
              {["Miejsce", "Gracz", pointsLabel, detail.label].map((label) => (
                <th key={label} scope="col">
                  <span>{label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {desktop.map((row) => (
              <tr
                key={row.key}
                data-current={row.isCurrentPlayer}
                className={cn(!phone.includes(row) && "home-ranking-desktop-row")}
              >
                <td>{row.position}.</td>
                <th scope="row">{name(row)}</th>
                <td>{numberFormat.format(row.points)}</td>
                <td>{detail.value(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {places.length > 0 && (
        <ul className="home-ranking-places" aria-label="Twoje miejsca w innych klasyfikacjach">
          {places.map(({ sort, position }) => (
            <li key={sort}>
              <a href={rankingSortHash(sort)}>
                <span>{metricLabels[rankingModes[sort].metric]}</span>
                <strong>{position}. miejsce</strong>
                <ChevronRight size={16} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
