import { useMemo, useState } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { leagueRecords, type LeagueRecord } from "../model/league-insights";
import type { RaceStep } from "../model/league-race";
import "./league-insights.css";

type ListProps = {
  title: string;
  description: string;
  items: LeagueRecord[];
  unit?: string;
  negative?: boolean;
};

export function RecordList({ title, description, items, unit = "", negative = false }: ListProps) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, 5);
  const max = Math.abs(items[0]?.value ?? 0);
  return (
    <section className="insight-card">
      <h3>{title}</h3>
      <p>{description}</p>
      {!shown.length ? (
        <p>Brak takich wyników.</p>
      ) : (
        <ol className="insight-list" data-negative={negative}>
          {shown.map(({ team, value, detail }, index) => (
            <li key={team.id + "-" + index}>
              <TeamCrest {...team} />
              <div>
                <strong>{team.name}</strong>
                <small>{detail}</small>
              </div>
              <b>
                {value}
                {unit}
              </b>
              <span aria-hidden="true">
                <i style={{ width: (Math.abs(value) / max) * 100 + "%" }} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {items.length > 5 && (
        <Button
          type="button"
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Zwiń" : "Pokaż więcej (" + items.length + ")"}
        </Button>
      )}
    </section>
  );
}

export function LeagueRecords({ steps }: { steps: RaceStep[] }) {
  const data = useMemo(() => leagueRecords(steps), [steps]);
  const count = steps.reduce((n, day) => n + day.rows.length / 2, 0);
  return (
    <div className="league-insights">
      <p className="team-progress-note">
        Pełne kolejki · {steps.length} &nbsp; / &nbsp; Mecze · {count} &nbsp; / &nbsp; Z wynikiem do
        przerwy · {data.halfGames}
      </p>
      <div className="insight-grid">
        <RecordList
          title="Seria zwycięstw"
          description="Najwięcej wygranych z rzędu."
          items={data.wins}
        />
        <RecordList
          title="Bez porażki"
          description="Najdłuższa seria zwycięstw i remisów."
          items={data.unbeaten}
        />
        <section className="insight-card">
          <h3>Wyrównane kolejki</h3>
          <p>Remisy i wygrane jedną bramką.</p>
          <ol className="insight-rounds">
            {data.closeRounds.map(({ matchday, close, games }) => (
              <li key={matchday}>
                <span>Kolejka {matchday}</span>
                <span aria-hidden="true">
                  <i style={{ width: (close / games) * 100 + "%" }} />
                </span>
                <strong>
                  {close} z {games}
                </strong>
              </li>
            ))}
          </ol>
        </section>
        {data.halfGames > 0 && (
          <>
            <RecordList
              title="Odrobione straty"
              description="Punkty zdobyte po przegranej pierwszej połowie."
              items={data.rescued}
              unit=" pkt"
            />
            <RecordList
              title="Utracone prowadzenie"
              description="Punkty stracone mimo prowadzenia do przerwy. Remis kosztuje 2 pkt, porażka 3."
              items={data.dropped}
              unit=" pkt"
              negative
            />
          </>
        )}
        {steps.length > 1 && (
          <>
            <RecordList
              title="Niespodzianki"
              description="O ile miejsc zwycięzca był niżej od rywala w tabeli po poprzedniej kolejce."
              items={data.surprises}
            />
            <RecordList
              title="Największe awanse"
              description="Liczba miejsc zyskanych w jednej kolejce."
              items={data.climbs}
            />
            <RecordList
              title="Największe spadki"
              description="Liczba miejsc straconych w jednej kolejce."
              items={data.falls}
              negative
            />
          </>
        )}
      </div>
      <p className="team-progress-note">
        Miejsca liczymy z wyników. Drużyny z identycznym dorobkiem mogą dzielić pozycję. Przy kilku
        równie długich seriach klubu podajemy pierwszą.
      </p>
    </div>
  );
}
