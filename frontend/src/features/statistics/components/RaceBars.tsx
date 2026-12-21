import { TeamCrest } from "@/components/football/TeamCrest";
import { barRanking, RaceMetric, raceLabels, raceValue, type RaceStep } from "../model/league-race";
import { raceColor } from "./LeagueRaceChart";

type Props = {
  day: RaceStep;
  metric: RaceMetric;
  pins: string[];
  onlyPins: boolean;
  reduceMotion: boolean;
  toggle: (id: string) => void;
};
export function RaceBars({ day, metric, pins, onlyPins, reduceMotion, toggle }: Props) {
  const entries = barRanking(day, metric, pins, onlyPins);
  return (
    <>
      {entries.length > 8 && (
        <span className="race-bars-help">
          Drużyny · {entries.length} · Przewiń ranking, żeby zobaczyć pozostałe.
        </span>
      )}
      <div className="race-bars" data-still={reduceMotion}>
        <ol
          aria-label={raceLabels[metric] + " po kolejce " + day.matchday}
          style={{ height: "calc(var(--lane) * " + entries.length + ")" }}
        >
          {entries.map(({ team, pin, rank, value, width, offset, zero }, i) => (
            <li
              key={team.id}
              style={{ transform: "translateY(" + i * 100 + "%)" }}
              data-pinned={pin >= 0}
            >
              <button
                type="button"
                aria-pressed={pin >= 0}
                onClick={() => toggle(team.id)}
                title={team.name}
              >
                <span>{rank}.</span>
                <TeamCrest {...team} />
                <strong>{team.name}</strong>
                <span className="race-track" aria-hidden="true">
                  <i
                    style={{
                      left: offset + "%",
                      width: width + "%",
                      backgroundColor:
                        pin >= 0
                          ? raceColor(pin)
                          : value < 0
                            ? "var(--sheen-end)"
                            : "var(--sheen-middle)",
                    }}
                  />
                  {zero > 0 && <span style={{ left: zero + "%" }} />}
                </span>
                <b>
                  {metric === RaceMetric.Position
                    ? day.byId.get(team.id)?.points + " pkt"
                    : raceValue(metric, value)}
                </b>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

export function RaceCutoffs({ steps }: { steps: RaceStep[] }) {
  const max = Math.max(1, ...steps.map((day) => day.direct));
  return (
    <section className="race-cutoffs">
      <h3>Granice awansu</h3>
      <p className="team-progress-note">
        Dorobek ósmej i dwudziestej czwartej drużyny po każdej pełnej kolejce. Tyle samo punktów
        może mieć też zespół poza strefą awansu.
      </p>
      <div className="cutoff-legend">
        <span>TOP 8 · 1/8 finału</span>
        <span>TOP 24 · baraże</span>
      </div>
      <ol>
        {steps.map(({ matchday, direct, playoff }) => (
          <li key={matchday}>
            <span>Kolejka {matchday}</span>
            <div>
              {[direct, playoff].map((pts, i) => (
                <div key={i}>
                  <i aria-hidden="true" style={{ width: (pts / max) * 100 + "%" }} />
                  <b>
                    <span className="sr-only">{i === 0 ? "TOP 8" : "TOP 24"} · </span>
                    {pts} pkt
                  </b>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
