import { useMemo, useState } from "react";
import { Shield, Grid2X2 } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Input } from "@/components/ui/input";
import { normalizedSearch } from "@/lib/normalize-search";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import type { SettledPick } from "../api/prediction-statistics";
import { clubRecords, rankClubs, scoreMap, goalBuckets } from "../model/personal-dashboard";
import { percent } from "../model/prediction-insights";

export type PickProps = {
  picks: readonly SettledPick[];
  matches: ReadonlyMap<string, FootballMatch>;
};

export function PickList({ picks, matches }: PickProps) {
  return (
    <ul className="personal-match-list">
      {picks.map((pick) => {
        const game = matches.get(pick.matchId);
        const score = game?.scores.regulationTime;
        return (
          <li key={pick.matchId}>
            <div>
              <small>Runda {pick.round}</small>
              {game && (
                <strong>
                  {game.homeTeam.name} – {game.awayTeam.name}
                </strong>
              )}
            </div>
            <span>
              Twój typ{" "}
              <b>
                {pick.home}:{pick.away}
              </b>
            </span>
            {score && score.home !== null && score.away !== null && (
              <span>
                Wynik{" "}
                <b>
                  {score.home}:{score.away}
                </b>
              </span>
            )}
            <strong>{pick.points} pkt</strong>
          </li>
        );
      })}
    </ul>
  );
}

export function ClubPredictions({ picks, matches }: PickProps) {
  const [hardest, setHardest] = useState(false);
  const [search, setSearch] = useState("");
  const clubs = useMemo(() => clubRecords(picks, matches), [picks, matches]);
  const term = normalizedSearch(search.trim());
  const ranking = rankClubs(clubs, hardest).filter((row) =>
    normalizedSearch(row.team.name).includes(term),
  );
  return (
    <section className="prediction-tile personal-clubs">
      <h4>
        <Shield aria-hidden="true" />
        Jak typujesz mecze drużyn?
      </h4>
      <p>
        Skuteczność 1/X/2 w meczach każdego klubu. Ten sam mecz liczy się dla obu drużyn. Wybierz
        klub, aby zobaczyć swoje typy.
      </p>
      <div className="personal-filters">
        <div className="prediction-mode" role="group" aria-label="Kolejność drużyn">
          <button type="button" aria-pressed={!hardest} onClick={() => setHardest(false)}>
            Najłatwiejsze
          </button>
          <button type="button" aria-pressed={hardest} onClick={() => setHardest(true)}>
            Najtrudniejsze
          </button>
        </div>
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Szukaj w typowanych drużynach"
          placeholder="Szukaj drużyny"
        />
      </div>
      <div className="personal-club-list">
        {ranking.map(({ team, picks: games, hits, points, exact }) => (
          <details key={team.id}>
            <summary>
              <TeamCrest {...team} />
              <strong>{team.name}</strong>
              <span>
                {hits} z {games.length}
              </span>
              <b>{percent.format(hits / games.length)}</b>
            </summary>
            <p>
              Dokładne wyniki · {exact} &nbsp; / &nbsp; Punkty · {points}
            </p>
            <PickList picks={games} matches={matches} />
          </details>
        ))}
        {!ranking.length && (
          <p role="status">
            {clubs.length ? "Brak pasujących drużyn." : "Dane drużyn są chwilowo niedostępne."}
          </p>
        )}
      </div>
    </section>
  );
}

export function ScoreMap({ picks, matches }: PickProps) {
  const { grid, top, favorite, max } = useMemo(() => scoreMap(picks), [picks]);
  const [selection, setSelection] = useState<[number, number]>();
  const current = selection && grid[selection[0]][selection[1]].length ? selection : undefined;
  const selected = current ? grid[current[0]][current[1]] : picks;
  return (
    <div className="personal-columns">
      <section className="prediction-tile">
        <h4>
          <Grid2X2 aria-hidden="true" />
          Mapa Twoich typów
        </h4>
        <p>
          Wiersze to gole gospodarzy, kolumny to gole gości. Liczba w polu mówi, ile razy padł taki
          typ.
        </p>
        <table className="personal-scores" aria-label="Liczba typów według wyniku">
          <thead>
            <tr>
              <th scope="col">
                Dom ↓<br />
                Goście →
              </th>
              {goalBuckets.map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.map((row, i) => (
              <tr key={i}>
                <th scope="row">{goalBuckets[i]}</th>
                {row.map((cell, j) => {
                  const active = current?.[0] === i && current[1] === j;
                  return (
                    <td key={j}>
                      <button
                        type="button"
                        disabled={!cell.length}
                        aria-pressed={active}
                        aria-label={
                          "Typ " +
                          goalBuckets[i] +
                          " do " +
                          goalBuckets[j] +
                          ", liczba typów " +
                          cell.length
                        }
                        style={{
                          backgroundColor:
                            "color-mix(in srgb,var(--primary) " +
                            (cell.length ? 15 + (cell.length / max) * 68 : 4) +
                            "%,var(--surface-locked))",
                          color: cell.length / max > 0.55 ? "var(--primary-foreground)" : undefined,
                        }}
                        onClick={() => setSelection(active ? undefined : [i, j])}
                      >
                        {cell.length || "–"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          {top === 1 ? (
            "Każdy wynik obstawiono tylko raz."
          ) : (
            <>
              Najczęstsze typy ·{" "}
              <strong>
                {favorite.slice(0, 3).join(", ")}
                {favorite.length > 3 ? " i inne" : ""}
              </strong>{" "}
              · {top} z {picks.length}
            </>
          )}
        </p>
      </section>
      <section className="prediction-tile">
        <h4>
          {current
            ? "Typ " + goalBuckets[current[0]] + " : " + goalBuckets[current[1]]
            : "Wszystkie rozliczone typy"}{" "}
          ({selected.length})
        </h4>
        <p>
          {current
            ? "Wybierz to samo pole ponownie, żeby usunąć filtr."
            : "Wybierz wynik na mapie, aby zawęzić listę."}
        </p>
        <PickList picks={[...selected].reverse()} matches={matches} />
      </section>
    </div>
  );
}
