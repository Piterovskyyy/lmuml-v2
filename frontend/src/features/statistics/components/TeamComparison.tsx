import { ArrowUpRight } from "lucide-react";
import { useId, useState, type ReactElement } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { SearchSelect } from "@/components/ui/search-select";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { matchHash } from "@/lib/player-routes";
import { useDialogHistory } from "@/lib/use-dialog-history";
import { leagueMatchday } from "../model/league-placement-history";
import { gameResult, measureTeam, TeamMetric, type TeamRecord } from "../model/team-statistics";
import { displayMeasure, metrics, teamSearchLabel } from "../model/team-statistics-copy";

type Props = {
  teams: TeamRecord[];
  initial: TeamRecord;
  preferredOpponent?: string;
  seasonCode: string;
  scope: string;
};
const date = new Intl.DateTimeFormat("pl-PL", {
  timeZone: "Europe/Warsaw",
  day: "numeric",
  month: "short",
});

function FormMap({ record }: { record: TeamRecord }) {
  const [selected, setSelected] = useState("");
  const game =
    record.games.find(({ match }) => match.id === selected) ??
    record.games[record.games.length - 1];
  const opponent = game.opponent.name;
  return (
    <section className="club-map">
      <h4>{record.team.name}</h4>
      <div className="club-tiles">
        {record.games.map((item) => {
          const round = leagueMatchday(item.match);
          const result = gameResult(item);
          const score = item.scored + " : " + item.conceded;
          const label = round
            ? "K" + round
            : item.match.kickoffAt
              ? date.format(new Date(item.match.kickoffAt))
              : result;
          return (
            <button
              type="button"
              key={item.match.id}
              data-result={result}
              aria-pressed={game === item}
              aria-label={[
                label,
                item.opponent.name,
                score,
                item.home ? "u siebie" : "na wyjeździe",
              ].join(", ")}
              onClick={() => setSelected(item.match.id)}
            >
              <span>{label}</span>
              <strong>{score}</strong>
            </button>
          );
        })}
      </div>
      <div className="club-match">
        <TeamCrest {...game.opponent} />
        <div>
          <strong>{opponent}</strong>
          <p>
            {game.match.kickoffAt && date.format(new Date(game.match.kickoffAt)) + " · "}
            {game.home ? "U siebie" : "Na wyjeździe"}
          </p>
        </div>
        <a href={matchHash(game.match.id)}>
          Mecz <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

function Comparison({ teams, initial, preferredOpponent }: Props) {
  const id = useId();
  const [first, setFirst] = useState(initial.team.id);
  const [second, setSecond] = useState(
    () =>
      teams.find(({ team }) => team.id === preferredOpponent && team.id !== initial.team.id)?.team
        .id ??
      teams.find(({ team }) => team.id !== initial.team.id)?.team.id ??
      "",
  );
  const left = teams.find(({ team }) => team.id === first) ?? initial;
  const others = teams.filter(({ team }) => team.id !== left.team.id);
  const right = others.find(({ team }) => team.id === second) ?? others[0];
  const pair = right ? [left, right] : [left];
  return (
    <>
      <div className="club-pair">
        {pair.map(({ team, games }, index) => (
          <div key={index}>
            <label htmlFor={id + index}>
              <TeamCrest {...team} />
              {index === 0 ? "Pierwsza drużyna" : "Druga drużyna"}
            </label>
            <SearchSelect
              id={id + index}
              value={team.id}
              onChange={index === 0 ? setFirst : setSecond}
              searchLabel={teamSearchLabel}
              options={teams
                .filter((entry) => entry.team.id !== pair[1 - index]?.team.id)
                .map((entry) => ({ value: entry.team.id, label: entry.team.name }))}
            />
            <span>Mecze: {games.length}</span>
          </div>
        ))}
      </div>
      <div className="club-comparisons">
        {Object.values(TeamMetric).map((metric) => {
          const measures = pair.map((record) => measureTeam(record, metric));
          if (measures.every((m) => !m.sample)) return null;
          const sum = measures.reduce((total, m) => total + (m.average ?? 0), 0);
          const showBar = measures.length === 2 && measures.every((m) => m.sample) && sum > 0;
          return (
            <div key={metric} className="club-comparison-row">
              <div>
                <strong>{displayMeasure(metric, measures[0])}</strong>
                <span>{metrics[metric]}</span>
                <strong>{measures[1] && displayMeasure(metric, measures[1])}</strong>
              </div>
              {showBar && (
                <div className="comparison-bar" aria-hidden="true">
                  <span style={{ width: (100 * (measures[0].average ?? 0)) / sum + "%" }} />
                </div>
              )}
              {measures.some((m, index) => m.sample !== pair[index].games.length) && (
                <small>Uwzględnione mecze: {measures.map((m) => m.sample).join(" / ")}</small>
              )}
            </div>
          );
        })}
      </div>
      <section className="club-maps">
        <h3>Mapa wyników</h3>
        <p>
          Od najstarszego meczu. Gole wybranej drużyny są po lewej. Wybierz wynik, żeby sprawdzić
          rywala.
        </p>
        <div className="form-key">
          <span data-result="Z">Zwycięstwo</span>
          <span data-result="R">Remis</span>
          <span data-result="P">Porażka</span>
        </div>
        {pair.map((record) => (
          <FormMap key={record.team.id} record={record} />
        ))}
      </section>
    </>
  );
}

export function TeamComparison({ children, ...props }: Props & { children: ReactElement }) {
  const { open, changeOpen, onCloseAutoFocus } = useDialogHistory();
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="club-dialog" onCloseAutoFocus={onCloseAutoFocus}>
        <div>
          <DialogTitle>
            {props.teams.length > 1 ? "Porównanie drużyn" : "Statystyki drużyny"}
          </DialogTitle>
          <DialogDescription>{props.scope}. Wyniki po 90 minutach.</DialogDescription>
        </div>
        <Comparison {...props} />
      </DialogContent>
    </Dialog>
  );
}
