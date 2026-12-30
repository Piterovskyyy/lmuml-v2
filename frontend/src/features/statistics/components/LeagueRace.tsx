import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, X, ArrowRight } from "lucide-react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { SearchSelect } from "@/components/ui/search-select";
import { COMPETITION_HREFS, CompetitionView } from "@/lib/player-routes";
import { ChartLine, ChartBar } from "lucide-react";
import { FieldSelect } from "@/components/ui/field-select";
import { RaceBars, RaceCutoffs } from "./RaceBars";
import {
  raceLabels,
  RaceMetric,
  raceSeries,
  metricHint,
  raceValue,
  type RaceStep,
} from "../model/league-race";
import { teamSearchLabel } from "../model/team-statistics-copy";
import { LeagueRaceChart, raceColor } from "./LeagueRaceChart";
import { SegmentedControl } from "./SegmentedControl";
import "./league-race.css";

const metrics = Object.values(RaceMetric).map((value) => ({ value, label: raceLabels[value] }));
enum ChartKind {
  Lines = "lines",
  Bars = "bars",
}
const chartKinds = [
  {
    value: ChartKind.Lines,
    label: (
      <>
        <ChartLine aria-hidden="true" />
        Linie
      </>
    ),
  },
  {
    value: ChartKind.Bars,
    label: (
      <>
        <ChartBar aria-hidden="true" />
        Słupki
      </>
    ),
  },
];
type Props = { active: boolean; steps: RaceStep[]; partial: boolean; reduceMotion: boolean };
function Movement({ change }: { change: number | null }) {
  if (change === null) return <span>—</span>;
  if (!change) return <span aria-label="Bez zmiany">=</span>;
  return (
    <span className={change > 0 ? "race-up" : "race-down"}>
      <span aria-hidden="true">{change > 0 ? "↑" : "↓"} </span>
      <span className="sr-only">{change > 0 ? "Awans o " : "Spadek o "}</span>
      {Math.abs(change)}
    </span>
  );
}

function RaceTable({
  day,
  metric,
  pins,
  toggle,
  onlyPins,
}: {
  day: RaceStep;
  metric: RaceMetric;
  pins: string[];
  toggle: (id: string) => void;
  onlyPins: boolean;
}) {
  const extra = metric !== RaceMetric.Position && metric !== RaceMetric.Points;
  return (
    <div className="race-standings">
      <h3>Tabela po kolejce {day.matchday}</h3>
      <p className="team-progress-note">
        Wybierz drużynę, żeby ją wyróżnić na wykresie. Wynik podajemy z jej perspektywy.
      </p>
      <div className="race-scroll" tabIndex={0} role="region" aria-label="Pozycje i wyniki drużyn">
        <table>
          <thead>
            <tr>
              <th scope="col">Poz.</th>
              <th scope="col">Drużyna</th>
              <th scope="col" aria-label="Zmiana miejsca">
                <span className="race-full-label">Zmiana</span>
                <span className="race-short-label" aria-hidden="true">
                  ↕
                </span>
              </th>
              <th scope="col" className="race-opponent">
                Rywal
              </th>
              <th scope="col">Wynik</th>
              <th scope="col" className="race-totals">
                Bramki łącznie
              </th>
              <th scope="col">Pkt</th>
              {extra && <th scope="col">{raceLabels[metric]}</th>}
            </tr>
          </thead>
          <tbody>
            {day.rows.map((row) => {
              const { team, points, position, change, result, goalsFor, goalsAgainst } = row;
              const index = pins.indexOf(team.id);
              if (onlyPins && index < 0) return null;
              return (
                <tr key={team.id} data-tracked={index >= 0}>
                  <td>
                    {position}
                    {row.disputedRange && <span className="sr-only"> · {row.disputedRange}</span>}
                  </td>
                  <th scope="row">
                    <button type="button" aria-pressed={index >= 0} onClick={() => toggle(team.id)}>
                      <span
                        className="race-dot"
                        style={{ background: index >= 0 ? raceColor(index) : undefined }}
                      />
                      <TeamCrest {...team} />
                      <span>
                        {team.name}
                        {result && (
                          <small className="race-mobile-opponent">z {result.opponent.name}</small>
                        )}
                      </span>
                    </button>
                  </th>
                  <td>
                    <Movement change={change} />
                  </td>
                  <td className="race-opponent">{result?.opponent.name}</td>
                  <td>{result ? result.scored + " : " + result.conceded : "—"}</td>
                  <td className="race-totals">
                    {goalsFor} : {goalsAgainst}
                  </td>
                  <td>
                    <strong>{points}</strong>
                  </td>
                  {extra && <td>{raceValue(metric, row[metric])}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TurnHighlight({ label, rows }: { label: string; rows: RaceStep["rows"] }) {
  const top = rows[0];
  return (
    <div>
      <span>{label}</span>
      {top ? (
        <strong>
          <TeamCrest {...top.team} />
          {top.team.name}
          {rows.length > 1 && " i " + (rows.length - 1) + " in."} <Movement change={top.change} />
        </strong>
      ) : (
        <strong>—</strong>
      )}
    </div>
  );
}

export function LeagueRace({ active, steps, partial, reduceMotion }: Props) {
  const [bars, setBars] = useState(false);
  const latest = steps.length - 1;
  const [current, setCurrent] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [metric, setMetric] = useState(RaceMetric.Position);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [isolate, setIsolate] = useState(false);
  const step = Math.min(current ?? latest, latest);
  const day = steps[step];
  const leaders = day.rows.filter((row) => row.position === 1);
  const pins = useMemo(
    () =>
      selected?.filter((id) => steps[latest].byId.has(id)) ??
      steps[latest].rows.slice(0, 3).map((row) => row.team.id),
    [selected, steps, latest],
  );
  const onlyPins = isolate && pins.length > 0;
  const options = useMemo(
    () =>
      steps[latest].rows
        .filter((row) => !pins.includes(row.team.id))
        .map(({ team }) => ({ value: team.id, label: team.name }))
        .sort((a, b) => a.label.localeCompare(b.label, "pl")),
    [steps, latest, pins],
  );
  const series = useMemo(
    () => raceSeries(steps, metric, pins, onlyPins),
    [steps, metric, pins, onlyPins],
  );
  const pinList = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const added = useRef(false);
  useEffect(() => {
    const list = pinList.current;
    if (list && added.current) list.scrollTop = list.scrollHeight;
    added.current = false;
  }, [pins]);
  const toggle = useCallback(
    (id: string) => {
      const next = pins.includes(id) ? pins.filter((key) => key !== id) : [...pins, id];
      added.current = next.length > pins.length;
      if (!next.length) setIsolate(false);
      setSelected(next);
    },
    [pins],
  );
  const id = useId();
  useEffect(() => {
    if (!active) {
      setPlaying(false);
      return;
    }
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (step + 1 >= latest) {
        setPlaying(false);
        setCurrent(null);
      } else setCurrent(step + 1);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [active, playing, step, latest]);
  if (!active) return null;

  return (
    <div className="league-race">
      <div className="race-tools">
        <SegmentedControl
          label="Rodzaj wykresu"
          options={chartKinds}
          value={bars ? ChartKind.Bars : ChartKind.Lines}
          onChange={(kind) => setBars(kind === ChartKind.Bars)}
        />
        <div className="race-metric">
          <FieldSelect
            label="Miara na wykresie"
            options={metrics}
            value={metric}
            onChange={setMetric}
          />
        </div>
        <div className="race-picker">
          <label className="sr-only" htmlFor={id}>
            Dodaj drużynę
          </label>
          <SearchSelect
            ref={picker}
            id={id}
            value=""
            options={options}
            disabled={!options.length}
            onChange={toggle}
            searchLabel={teamSearchLabel}
            placeholder={options.length ? "+ Dodaj drużynę" : "Wybrano wszystkie"}
          />
        </div>
      </div>
      <div className="race-controls">
        <div className="race-pins" ref={pinList}>
          {pins.map((key, i) => {
            const row = day.byId.get(key)!;
            return (
              <button
                key={key}
                type="button"
                aria-label={"Usuń wyróżnienie: " + row.team.name}
                aria-description={
                  metric === RaceMetric.Position && row.disputedRange
                    ? row.disputedRange
                    : raceValue(metric, row[metric])
                }
                onClick={({ currentTarget }) => {
                  // The removed button would drop the focus, so its neighbour takes it.
                  const next =
                    currentTarget.nextElementSibling ?? currentTarget.previousElementSibling;
                  (next instanceof HTMLElement ? next : picker.current)?.focus();
                  toggle(key);
                }}
              >
                <span className="race-dot" style={{ background: raceColor(i) }} />
                <TeamCrest {...row.team} />
                <span>{row.team.name}</span>
                <strong>
                  {metric === RaceMetric.Position && row.disputedRange
                    ? row.disputedRange
                    : raceValue(metric, row[metric])}
                </strong>
                <X aria-hidden="true" size={15} />
              </button>
            );
          })}
          {!pins.length && <p>Dodaj drużyny, aby śledzić ich wyniki.</p>}
        </div>
        <button
          type="button"
          className="race-isolate"
          disabled={!pins.length}
          aria-pressed={onlyPins}
          onClick={() => setIsolate(!onlyPins)}
        >
          {onlyPins ? "Pokaż całą ligę" : "Tylko wybrane"}
        </button>
      </div>
      <div className="race-description">
        <h3>
          {raceLabels[metric]} · kolejka {day.matchday}
        </h3>
        <p className="team-progress-note">{metricHint(metric, day)}</p>
      </div>
      {bars ? (
        <RaceBars
          day={day}
          metric={metric}
          pins={pins}
          onlyPins={onlyPins}
          toggle={toggle}
          reduceMotion={reduceMotion}
        />
      ) : (
        <LeagueRaceChart
          series={series}
          metric={metric}
          step={step}
          onChoose={toggle}
          reduceMotion={reduceMotion}
        />
      )}
      <div className="race-timeline">
        {latest > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (!playing && step === latest) setCurrent(0);
              setPlaying(!playing);
            }}
          >
            {playing ? (
              <Pause aria-hidden="true" />
            ) : step === latest ? (
              <RotateCcw aria-hidden="true" />
            ) : (
              <Play aria-hidden="true" />
            )}
            {playing ? "Pauza" : step === latest ? "Odtwórz" : "Wznów"}
          </Button>
        )}
        <div className="race-days" role="group" aria-label="Pokaż wyniki po kolejce">
          {steps.map(({ matchday }, i) => (
            <button
              key={matchday}
              type="button"
              aria-label={"Kolejka " + matchday}
              aria-pressed={i === step}
              onClick={() => {
                setPlaying(false);
                setCurrent(i === latest ? null : i);
              }}
            >
              {matchday}
            </button>
          ))}
        </div>
      </div>
      <p className="team-progress-note">
        Miejsca wyliczamy z wyników po pełnych kolejkach. Przy nierozstrzygniętym remisie drużyny
        dzielą miejsce.{partial && " Trwająca kolejka pojawi się po skompletowaniu wyników."}
      </p>
      <div className="race-highlights" aria-live="polite">
        <div>
          <span>Kolejka {day.matchday}</span>
          <strong>Gole: {day.goals}</strong>
        </div>
        <div>
          <span>{leaders.length > 1 ? "Współliderzy" : "Lider"}</span>
          <strong>
            <TeamCrest {...day.rows[0].team} />
            {day.rows[0].team.name}
            {leaders.length > 1 && " i " + (leaders.length - 1) + " in."} · {day.rows[0].points} pkt
          </strong>
        </div>
        <TurnHighlight label="Największy awans" rows={day.risers} />
        <TurnHighlight label="Największy spadek" rows={day.fallers} />
      </div>
      <RaceTable metric={metric} day={day} pins={pins} toggle={toggle} onlyPins={onlyPins} />
      <RaceCutoffs steps={steps} />
      <a className="team-progress-link" href={COMPETITION_HREFS[CompetitionView.Standings]}>
        Tabela fazy ligowej <ArrowRight aria-hidden="true" size={16} />
      </a>
    </div>
  );
}
