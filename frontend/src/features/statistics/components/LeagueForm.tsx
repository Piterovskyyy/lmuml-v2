import { memo, useMemo, useState } from "react";
import { Popover } from "radix-ui";
import { TeamCrest } from "@/components/football/TeamCrest";
import { normalizedSearch } from "@/lib/normalize-search";
import { Input } from "@/components/ui/input";
import { leagueForm } from "../model/league-insights";
import type { RaceStep } from "../model/league-race";
import { RecordList } from "./LeagueRecords";
import "./league-insights.css";

type Club = ReturnType<typeof leagueForm>["clubs"][number];

const ResultTile = memo(function ResultTile({
  team,
  result,
  day,
}: {
  team: Club["team"];
  result: Club["rounds"][number];
  day: number;
}) {
  const { scored, conceded, opponent } = result;
  const outcome = scored > conceded ? "Z" : scored === conceded ? "R" : "P";
  const score = scored + " : " + conceded;
  const label = "Kolejka " + day + " · " + team.name + " " + score + " " + opponent.name;
  return (
    <Popover.Root>
      <Popover.Trigger type="button" data-outcome={outcome} aria-label={label} title={label}>
        {scored}:{conceded}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          collisionPadding={10}
          className="form-popover"
          aria-label="Wynik meczu"
        >
          <small>Kolejka {day}</small>
          <strong>
            <TeamCrest {...team} />
            {team.name} <b>{scored}</b>
          </strong>
          <strong>
            <TeamCrest {...opponent} />
            {opponent.name} <b>{conceded}</b>
          </strong>
          <Popover.Arrow />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
});

const trends = (clubs: Club[]) =>
  clubs.map(({ team, delta, earlier, recent }) => ({
    team,
    value: delta,
    detail: earlier + " pkt → " + recent + " pkt",
  }));
function period(start: number, end: number) {
  return start === end ? "kolejka " + start : "kolejki " + start + "–" + end;
}

export function LeagueForm({ steps }: { steps: RaceStep[] }) {
  const { clubs, span, rising, falling } = useMemo(() => leagueForm(steps), [steps]);
  const [search, setSearch] = useState("");
  const term = normalizedSearch(search.trim());
  const filtered = clubs.filter(({ team }) => normalizedSearch(team.name).includes(term));
  const end = steps.length;
  const description = period(end - 2 * span + 1, end - span) + " → " + period(end - span + 1, end);
  return (
    <div className="league-insights">
      <div className="form-heading">
        <div>
          <h3>Mapa wyników</h3>
          <p className="team-progress-note">
            Kolumny to pełne kolejki. Wybierz wynik, żeby zobaczyć rywala. Gole drużyny z wiersza są
            zawsze pierwsze.
          </p>
        </div>
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Szukaj drużyny na mapie"
          placeholder="Szukaj drużyny"
        />
      </div>
      <div className="form-legend">
        <span data-outcome="Z">Zwycięstwo</span>
        <span data-outcome="R">Remis</span>
        <span data-outcome="P">Porażka</span>
      </div>
      {filtered.length > 0 ? (
        <div
          className="form-scroll"
          role="region"
          aria-label="Mapa wyników według kolejek"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">Drużyna</th>
                {steps.map((day) => (
                  <th key={day.matchday} scope="col">
                    <span className="sr-only">Kolejka </span>
                    {day.matchday}
                  </th>
                ))}
                <th scope="col">Pkt</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ team, rounds, points, position }) => (
                <tr key={team.id}>
                  <th scope="row">
                    <div>
                      <span>{position}</span>
                      <TeamCrest {...team} />
                      {team.name}
                    </div>
                  </th>
                  {rounds.map((result, index) => (
                    <td key={index}>
                      <ResultTile team={team} result={result} day={index + 1} />
                    </td>
                  ))}
                  <td>
                    <b>{points}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="status">Brak drużyny o tej nazwie.</p>
      )}
      {span > 0 && (
        <div className="insight-grid form-trends">
          <RecordList
            title="Zyskują formę"
            description={"Przyrost punktów · " + description}
            items={trends(rising)}
            unit=" pkt"
          />
          <RecordList
            title="Tracą formę"
            description={"Spadek liczby punktów · " + description}
            items={trends(falling)}
            unit=" pkt"
            negative
          />
        </div>
      )}
    </div>
  );
}
