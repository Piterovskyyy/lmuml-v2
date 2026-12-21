import { useState } from "react";
import {
  fixtureDistribution,
  halfTimeMatrix,
  Outcome,
  Period,
} from "../model/fixture-distribution";
import {
  ChevronDown,
  Goal,
  Timer,
  House,
  ShieldCheck,
  ChartColumn,
  Users,
  Target,
  ArrowUpRight,
} from "lucide-react";
import { type TeamGame } from "../model/team-statistics";
import { decimal, percent } from "../model/team-statistics-copy";

function Frequency({ label, count, total }: { label: string; count: number; total: number }) {
  return (
    <li className="frequency">
      <span>{label}</span>
      <span className="frequency-track">
        <span style={{ width: (100 * count) / total + "%" }} />
      </span>
      <span>{count}</span>
      <strong>{percent.format(count / total)}</strong>
    </li>
  );
}

const outcomes = Object.values(Outcome);
function OutcomeName({ label }: { label: Outcome }) {
  return label === Outcome.Home ? (
    <>
      <span className="long-team-label">{label}</span>
      <span className="short-team-label">Dom</span>
    </>
  ) : (
    label
  );
}

function HalfTimeResults({ fixtures }: { fixtures: TeamGame[] }) {
  const { counts, sample } = halfTimeMatrix(fixtures);
  if (!sample) return null;
  return (
    <div className="outcomes-panel">
      <h3>Od przerwy do końcowego gwizdka</h3>
      <p>
        Wiersze pokazują sytuację do przerwy, kolumny wynik po 90 minutach. Procenty dotyczą
        wszystkich meczów z kompletem danych ({sample}).
      </p>
      <table>
        <caption className="sr-only">Wynik do przerwy a wynik po 90 minutach</caption>
        <thead>
          <tr>
            <th scope="col">Do przerwy</th>
            {outcomes.map((label) => (
              <th key={label} scope="col">
                <OutcomeName label={label} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {outcomes.map((row) => (
            <tr key={row}>
              <th scope="row">
                <OutcomeName label={row} />
              </th>
              {outcomes.map((col) => {
                const count = counts[row][col];
                const fraction = count / sample;
                return (
                  <td
                    key={col}
                    style={{
                      backgroundColor:
                        "color-mix(in srgb,var(--primary) " +
                        Math.min(32, fraction * 110) +
                        "%,var(--surface-locked))",
                    }}
                  >
                    <strong>{percent.format(fraction)}</strong>
                    <span>
                      {count} z {sample}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GoalBreakdown({ fixtures }: { fixtures: TeamGame[] }) {
  const [period, setPeriod] = useState(Period.Full);
  const stats = fixtureDistribution(fixtures, period);
  const { played, homeGoals, awayGoals, common, over, margins } = stats;
  return (
    <>
      <div className="venue-picker" role="group" aria-label="Część meczu">
        {Object.values(Period).map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={period === value}
            onClick={() => setPeriod(value)}
          >
            {value}
          </button>
        ))}
      </div>
      {played === 0 ? (
        <p>Brak wyników do przerwy.</p>
      ) : (
        <>
          <p>
            Mecze: {played} · Średnia goli gospodarzy: {decimal.format(homeGoals / played)} · Gości:{" "}
            {decimal.format(awayGoals / played)}
          </p>
          <div className="frequency-grid">
            <div>
              <h3>Wynik · {period.toLowerCase()}</h3>
              <ul>
                {outcomes.map((label) => (
                  <Frequency
                    label={label}
                    key={label}
                    count={stats.outcomes[label]}
                    total={played}
                  />
                ))}
              </ul>
            </div>
            <div>
              <h3>Łączna liczba goli</h3>
              <ul>
                {over.map((count, i) => (
                  <Frequency label={"Min. " + (i + 1)} key={i} count={count} total={played} />
                ))}
              </ul>
            </div>
            <div>
              <h3>Najczęstsze wyniki</h3>
              <ul>
                {common.map(([score, count]) => (
                  <Frequency label={score} key={score} count={count} total={played} />
                ))}
              </ul>
            </div>
            <div>
              <h3>Różnica goli</h3>
              <ol className="margin-chart">
                {margins.map((count, i) => {
                  const label = ["3+", "2", "1", "R", "1", "2", "3+"][i];
                  const side = i < 3 ? "Gospodarze" : i === 3 ? "Remis" : "Goście";
                  const share = Math.round((count * 100) / played) + "%";
                  return (
                    <li key={i} title={side + " · " + count + " z " + played}>
                      <span className="sr-only">{side} </span>
                      <strong>{share}</strong>
                      <span
                        className="margin-bar"
                        style={{ height: (6 * count) / Math.max(...margins) + "rem" }}
                      />
                      <span>{label}</span>
                    </li>
                  );
                })}
              </ol>
              <div className="margin-key">
                <span>Gospodarze</span>
                <span>Remis</span>
                <span>Goście</span>
              </div>
            </div>
          </div>
          <p>
            Liczba i odsetek meczów. W wynikach gospodarze są po lewej. Obie połowy liczymy osobno.
          </p>
        </>
      )}
      {period === Period.Full && <HalfTimeResults fixtures={fixtures} />}
    </>
  );
}

export function FixtureSummary({ fixtures }: { fixtures: TeamGame[] }) {
  const { played, homeGoals, awayGoals, both, over } = fixtureDistribution(fixtures, Period.Full);
  if (!played) return null;
  const goals = homeGoals + awayGoals;
  const overview = [
    { name: "Zdobyte gole", value: goals, detail: "Mecze: " + played, icon: Goal },
    {
      name: "Gole na mecz",
      value: decimal.format(goals / played),
      detail: "Po 90 minutach",
      icon: ChartColumn,
    },
    {
      name: "Minuty na gola",
      value: goals ? decimal.format((90 * played) / goals) : "—",
      detail: "W przeliczeniu na 90 min",
      icon: Timer,
    },
    {
      name: "Czyste konto",
      value: percent.format((played - both) / played),
      detail: "Co najmniej jedna drużyna",
      icon: ShieldCheck,
    },
    {
      name: "Gole gospodarzy",
      value: decimal.format(homeGoals / played),
      detail: "Średnio na mecz",
      icon: House,
    },
    {
      name: "Gole gości",
      value: decimal.format(awayGoals / played),
      detail: "Średnio na mecz",
      icon: ArrowUpRight,
    },
    {
      name: "Obie strzeliły",
      value: percent.format(both / played),
      detail: both + " z " + played + " spotkań",
      icon: Users,
    },
    {
      name: "Min. 3 gole",
      value: percent.format(over[2] / played),
      detail: over[2] + " z " + played + " spotkań",
      icon: Target,
    },
  ];
  return (
    <>
      <dl className="statistics-grid fixture-totals">
        {overview.map(({ name, value, detail, icon: Icon }) => (
          <div className="statistics-metric" key={name}>
            <dt>
              {name}
              <Icon aria-hidden="true" size={18} />
            </dt>
            <dd>
              <strong>{value}</strong>
              <span>{detail}</span>
            </dd>
          </div>
        ))}
      </dl>
      <details className="fixture-details">
        <summary>
          Gole, wyniki i statystyki połów <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <GoalBreakdown fixtures={fixtures} />
      </details>
    </>
  );
}
