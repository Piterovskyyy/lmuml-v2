import { useMemo, useState } from "react";
import { ChartSpline, Flame, Radar, Users } from "lucide-react";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import {
  Consensus,
  type GameStatistics,
  type PlayerStatistics,
  type PredictionHistory,
} from "../api/prediction-statistics";
import { choiceBreakdown, percent } from "../model/prediction-insights";
import { crowdChoices, radarLabels, radarValues, streaks } from "../model/personal-dashboard";
import { PersonalChart } from "./PersonalCharts";
import { ClubPredictions, PickList, ScoreMap, type PickProps } from "./PersonalPicks";
import "./personal-dashboard.css";

enum View {
  Form = "form",
  Profile = "profile",
  Clubs = "clubs",
  Map = "map",
}
const labels: Record<View, string> = {
  [View.Form]: "Forma",
  [View.Profile]: "Styl gry",
  [View.Clubs]: "Drużyny",
  [View.Map]: "Mapa typów",
};
type Props = {
  personal: PlayerStatistics;
  history: PredictionHistory;
  game?: GameStatistics;
  matches?: FootballMatch[];
  reduceMotion: boolean;
};

function Form({ history, reduceMotion }: Pick<Props, "history" | "reduceMotion">) {
  const { standings, picks } = history;
  const last = standings.at(-1);
  const runs = streaks(picks);
  return (
    <div className="personal-columns">
      {last && (
        <section className="prediction-tile">
          <h4>
            <ChartSpline aria-hidden="true" />
            Miejsce w rankingu
          </h4>
          <p>
            <strong>{last.position}. miejsce</strong> wśród {last.players} graczy · {last.points}{" "}
            pkt
          </p>
          <PersonalChart standings={standings} reduceMotion={reduceMotion} />
          <details>
            <summary>Pozycje po rundach</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Runda</th>
                  <th scope="col">Miejsce</th>
                  <th scope="col">Punkty</th>
                </tr>
              </thead>
              <tbody>
                {standings.map((row) => (
                  <tr key={row.round}>
                    <th scope="row">{row.round}</th>
                    <td>
                      {row.position} z {row.players}
                    </td>
                    <td>{row.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <p>Punkty narastająco według rund. Trwająca runda obejmuje tylko rozliczone typy.</p>
        </section>
      )}
      <section className="prediction-tile">
        <h4>
          <Flame aria-hidden="true" />
          Twoje serie
        </h4>
        <p>Ostatnie typy od najstarszego do najnowszego.</p>
        <div className="personal-run">
          {picks.slice(-10).map((pick) => (
            <span
              key={pick.matchId}
              data-state={pick.exactScore ? "exact" : pick.correctOutcome ? "correct" : "miss"}
              title={"Runda " + pick.round + " · " + pick.points + " pkt"}
            >
              {pick.exactScore ? "★" : pick.correctOutcome ? "✓" : "×"}
            </span>
          ))}
        </div>
        <p>★ Dokładny wynik &nbsp; ✓ Trafione 1/X/2 &nbsp; × Pudło</p>
        <dl className="personal-run-summary">
          <div>
            <dt>Obecna seria</dt>
            <dd>
              {runs.hits ? "Trafienia" : "Pudła"} · {runs.hits || runs.misses}
            </dd>
          </div>
          <div>
            <dt>Najwięcej trafień z rzędu</dt>
            <dd>{runs.best}</dd>
          </div>
          <div>
            <dt>Najwięcej pudeł z rzędu</dt>
            <dd>{runs.worst}</dd>
          </div>
        </dl>
        <p>Dokładny wynik też liczymy jako trafienie. Pominięte mecze nie przerywają serii.</p>
      </section>
    </div>
  );
}

function PlayerRadar({
  personal,
  game,
  reduceMotion,
}: Pick<Props, "personal" | "game" | "reduceMotion">) {
  const player = useMemo(() => radarValues(personal.totals, personal.analysis), [personal]);
  const group = useMemo(() => game && radarValues(game, game.analysis), [game]);
  if (!player || !group) return null;
  return (
    <section className="prediction-tile">
      <h4>
        <Radar aria-hidden="true" />
        Ty na tle grupy
      </h4>
      <div className="prediction-legend">
        <span>Wszyscy</span>
        <span>Ty</span>
      </div>
      <PersonalChart player={player} group={group} reduceMotion={reduceMotion} />
      <table className="personal-radar-table">
        <thead>
          <tr>
            <th scope="col">Trafienia</th>
            <th scope="col">Ty</th>
            <th scope="col">Wszyscy</th>
          </tr>
        </thead>
        <tbody>
          {radarLabels.map((label, i) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{percent.format(player[i])}</td>
              <td>{percent.format(group[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Im dalej od środka, tym większy odsetek trafień. Porównujemy wszystkie rozliczone typy,
        także Twoje. Błąd do jednego gola obejmuje też dokładny wynik.
      </p>
    </section>
  );
}

function PlayStyle({ picks, matches, personal }: PickProps & { personal: PlayerStatistics }) {
  const { against, withGroup, hits, eligible } = crowdChoices(picks);
  const unknown = picks.filter((row) => row.consensus === Consensus.Unknown).length;
  const decisions = personal.analysis ? choiceBreakdown(personal.analysis) : [];
  return (
    <section className="prediction-tile">
      <h4>
        <Users aria-hidden="true" />
        Jak typujesz?
      </h4>
      <dl className="prediction-rates">
        {decisions.map((row) => (
          <div key={row.outcome}>
            <dt>{row.label}</dt>
            <dd>
              <span>
                {row.total} z {picks.length}
              </span>
              <b>{percent.format(row.total / picks.length)}</b>
              <span className="prediction-meter" aria-hidden="true">
                <i style={{ width: (row.total / picks.length) * 100 + "%" }} />
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <h4>Wbrew większości</h4>
      {eligible ? (
        <>
          <dl className="personal-run-summary">
            <div>
              <dt>Tak jak większość</dt>
              <dd>
                {withGroup.length} z {eligible}
              </dd>
            </div>
            <div>
              <dt>Inaczej niż większość</dt>
              <dd>
                {against.length} z {eligible}
              </dd>
            </div>
            {against.length > 0 && (
              <div>
                <dt>Trafienia wbrew większości</dt>
                <dd>
                  {hits.length} z {against.length}
                </dd>
              </div>
            )}
          </dl>
          {hits.length > 0 && <PickList picks={hits} matches={matches} />}
          {against.length === 0 && (
            <p>We wszystkich porównywalnych meczach Twój wybór był zgodny z większością.</p>
          )}
        </>
      ) : (
        <p>W tej próbie nie ma jeszcze meczów z wyraźną większością.</p>
      )}
      <p>
        Porównujemy 1/X/2 z typami co najmniej trzech innych graczy. Ponad połowa z nich musi wybrać
        to samo rozstrzygnięcie.
      </p>
      {eligible < picks.length && (
        <p>
          Pominięte mecze · brak większości{" "}
          {picks.filter((row) => row.consensus === Consensus.Split).length} · za mało typów{" "}
          {picks.filter((row) => row.consensus === Consensus.TooFew).length}
          {unknown > 0 && ` · brak danych o większości ${unknown}`}
        </p>
      )}
    </section>
  );
}
export function PersonalDashboard({ personal, game, history, matches, reduceMotion }: Props) {
  const [view, setView] = useState(View.Form);
  const byId = useMemo(() => new Map(matches?.map((match) => [match.id, match])), [matches]);
  return (
    <section className="personal-dashboard">
      <div className="prediction-mode" role="group" aria-label="Moje analizy">
        {Object.values(View).map((key) => (
          <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)}>
            {labels[key]}
          </button>
        ))}
      </div>
      {view === View.Form && <Form history={history} reduceMotion={reduceMotion} />}
      {view === View.Profile && (
        <div className="personal-columns">
          <PlayerRadar personal={personal} game={game} reduceMotion={reduceMotion} />
          <PlayStyle personal={personal} picks={history.picks} matches={byId} />
        </div>
      )}
      {view === View.Clubs && <ClubPredictions picks={history.picks} matches={byId} />}
      {view === View.Map && <ScoreMap picks={history.picks} matches={byId} />}
    </section>
  );
}
