import { formatMatchCount } from "@/features/matches/model/match-presentation";
import { Bot, UserRound, UsersRound } from "lucide-react";
import { useId, useState } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { SearchSelect } from "@/components/ui/search-select";
import { commonCopy } from "@/lib/common-copy";
import type { PredictionOutcomeCounts } from "@/components/football/PredictionOutcomeBar";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { MatchDaySelect } from "@/features/matches/components/MatchDaySelect";
import {
  DISPLAY_TIME_ZONE,
  formatScore,
  groupMatchesByDate,
  statusLabel,
} from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import { useMatchDayFilter } from "@/features/matches/model/use-match-day-filter";
import type { MatchModelForecast } from "@/features/predictions/api/published-rounds";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import type { PlayersPredictions, SharedPrediction } from "../api/players-predictions";
import { buildModelComparison, type ModelComparisonMatch } from "../model/model-comparison";
import { MatchOutcome } from "../model/outcome-counts";
import "./model-comparison.css";

const copy = {
  title: "Gracze kontra model",
  comparison: "Trafione rozstrzygnięcia",
  choosePlayer: "Czyje typy porównać?",
  allPlayers: "Wszyscy gracze",
  players: "Gracze",
  you: "Ty",
  yourPick: "Twój typ",
  model: "Model",
  demo: "Dane demonstracyjne. Wskazania modelu są przykładowe.",
  methodology:
    "Najczęstszy typ graczy porównujemy z najwyższym wskazaniem API-Football. Liczą się zakończone mecze z jednym wskazaniem 1/X/2 po obu stronach.",
  personalMethodology:
    "Liczymy trafienia 1/X/2 po 90 minutach na tych samych meczach z typem gracza i jednoznaczną prognozą.",
  noForecasts: "Nie ma jeszcze prognoz do porównania w tej rundzie.",
  noSettled: "Brak rozliczonych porównań",
  noPicks: "Brak typów",
  ownPicksUnavailable: "W tej rundzie Twoje typy są jeszcze niedostępne.",
  tied: "Remis wskazań",
  draw: "Remis",
  hit: "Trafione",
  miss: "Nietrafione",
  unavailable: "Brak wyniku po 90 min",
  timeLabel: "Prognoza zapisana",
} as const;

type Player = PlayersPredictions["players"][number];
type Indication =
  { values: PredictionOutcomeCounts; total: number } | { prediction: SharedPrediction | undefined };

const outcomes = [
  { outcome: MatchOutcome.Home, code: "1", label: "Wygrana gospodarzy" },
  { outcome: MatchOutcome.Draw, code: "X", label: "Remis" },
  { outcome: MatchOutcome.Away, code: "2", label: "Wygrana gości" },
] as const;

const percentFormat = new Intl.NumberFormat("pl-PL", {
  style: "percent",
  maximumFractionDigits: 0,
});
const capturedAtFormat = new Intl.DateTimeFormat("pl-PL", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: DISPLAY_TIME_ZONE,
});

function MatchIndication({
  label,
  indication,
  picked,
  result,
  match,
}: {
  label: string;
  indication: Indication;
  picked: MatchOutcome | undefined;
  result: MatchOutcome | undefined;
  match: FootballMatch;
}) {
  const selected =
    picked &&
    {
      [MatchOutcome.Home]: match.homeTeam.name,
      [MatchOutcome.Draw]: copy.draw,
      [MatchOutcome.Away]: match.awayTeam.name,
    }[picked];
  const hit = picked !== undefined && result !== undefined ? picked === result : undefined;
  const distribution = "values" in indication ? indication : undefined;
  const prediction = "prediction" in indication ? indication.prediction : undefined;
  const missingPick = distribution ? copy.noPicks : predictionCopy.noPick;
  const pickText = prediction
    ? formatScore({ home: prediction.homeGoals, away: prediction.awayGoals })
    : (selected ?? (distribution?.total ? copy.tied : missingPick));

  return (
    <div className="model-comparison-indication">
      <p className="model-comparison-side-label">{label}</p>
      <strong className="model-comparison-pick">{pickText}</strong>
      {prediction && <p className="model-comparison-side-label">{selected}</p>}
      {distribution && distribution.total > 0 && (
        <dl className="model-comparison-percentages">
          {outcomes.map(({ outcome, code, label: outcomeLabel }) => (
            <div key={outcome} data-picked={outcome === picked}>
              <dt>
                <span aria-hidden="true">{code}</span>
                <span className="sr-only">{outcomeLabel}</span>
              </dt>
              <dd>{percentFormat.format(distribution.values[outcome] / distribution.total)}</dd>
            </div>
          ))}
        </dl>
      )}
      {hit !== undefined && (
        <p className="model-comparison-hit" data-hit={hit}>
          {hit ? copy.hit : copy.miss}
        </p>
      )}
    </div>
  );
}

function ModelComparisonCard({ row, player }: { row: ModelComparisonMatch; player?: Player }) {
  const titleId = useId();
  const { match, counts, forecast, playersPick, playerPrediction, modelPick, result } = row;
  const { homeTeam, awayTeam } = match;
  const matchTitle = `${homeTeam.name} — ${awayTeam.name}`;
  return (
    <article className="model-comparison-card" aria-labelledby={titleId}>
      <div className="model-comparison-match-heading">
        <h4 id={titleId} className="model-comparison-teams" aria-label={matchTitle}>
          <span>
            <TeamCrest name={homeTeam.name} logoUrl={homeTeam.logoUrl} />
            {homeTeam.name}
          </span>
          <span>
            <TeamCrest name={awayTeam.name} logoUrl={awayTeam.logoUrl} />
            {awayTeam.name}
          </span>
        </h4>
        {result !== undefined ? (
          <dl className="model-comparison-result">
            <dt>Po 90 min</dt>
            <dd>{formatScore(match.scores.regulationTime)}</dd>
          </dl>
        ) : (
          <p className="model-comparison-side-label">
            {match.status.state === MatchState.Finished ? copy.unavailable : statusLabel(match)}
          </p>
        )}
      </div>
      <div className="model-comparison-sides">
        <MatchIndication
          label={player?.isCurrentPlayer ? copy.yourPick : (player?.displayName ?? copy.players)}
          indication={
            player
              ? { prediction: playerPrediction }
              : { values: counts, total: counts.home + counts.draw + counts.away }
          }
          picked={playersPick}
          result={result}
          match={match}
        />
        <MatchIndication
          label={copy.model}
          indication={{ values: forecast, total: 100 }}
          picked={modelPick}
          result={result}
          match={match}
        />
      </div>
      <p className="model-comparison-captured">
        {copy.timeLabel}{" "}
        <time dateTime={forecast.capturedAt}>
          {capturedAtFormat.format(new Date(forecast.capturedAt))}
        </time>
      </p>
    </article>
  );
}

export function ModelComparison({
  matches,
  data,
  forecasts,
  demo,
  ownComparison,
}: {
  matches: readonly FootballMatch[];
  data: PlayersPredictions;
  forecasts: readonly MatchModelForecast[];
  demo: boolean;
  ownComparison: boolean;
}) {
  const headingId = useId();
  const playerSelectId = useId();
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>();
  const player = data.players.find(({ id, isCurrentPlayer }) =>
    selectedPlayerId === undefined ? ownComparison && isCurrentPlayer : selectedPlayerId === id,
  );
  const ownPicksUnavailable = ownComparison && selectedPlayerId === undefined && !player;
  const playerLabel = player?.isCurrentPlayer ? copy.you : (player?.displayName ?? copy.players);
  const PlayerIcon = player ? UserRound : UsersRound;
  const { rows, compared, playersCorrect, modelCorrect } = buildModelComparison(
    matches,
    data,
    forecasts,
    player,
  );
  const groups = groupMatchesByDate(rows.map(({ match }) => match));
  const { day, selectDay, visibleDays } = useMatchDayFilter(groups);
  const byMatch = new Map(rows.map((row) => [row.match.id, row]));

  return (
    <section className="model-comparison" aria-label={copy.title}>
      {demo && <p className="model-comparison-demo">{copy.demo}</p>}
      {ownPicksUnavailable && (
        <p className="shared-predictions-message">{copy.ownPicksUnavailable}</p>
      )}
      {rows.length === 0 ? (
        <p className="shared-predictions-message">{copy.noForecasts}</p>
      ) : (
        <>
          {data.players.length > 0 && (
            <div className="model-comparison-selector">
              <label htmlFor={playerSelectId}>{copy.choosePlayer}</label>
              <SearchSelect
                id={playerSelectId}
                value={player?.id ?? ""}
                onChange={setSelectedPlayerId}
                searchLabel={commonCopy.playerSearchLabel}
                options={[
                  { value: "", label: copy.allPlayers },
                  ...data.players.map(({ id, displayName, isCurrentPlayer }) => ({
                    value: id,
                    label: isCurrentPlayer ? `${displayName} (${copy.you})` : displayName,
                  })),
                ]}
              />
            </div>
          )}
          <section className="model-comparison-summary" aria-labelledby={headingId}>
            <h2 id={headingId}>{copy.comparison}</h2>
            <p className="model-comparison-side-label">
              {compared > 0 ? formatMatchCount(compared) : copy.noSettled}
            </p>
            <dl className="model-comparison-totals" aria-live="polite">
              <div>
                <dt>
                  <PlayerIcon size={17} aria-hidden="true" /> {playerLabel}
                </dt>
                <dd>{compared > 0 ? `${playersCorrect} / ${compared}` : "—"}</dd>
              </div>
              <div>
                <dt>
                  <Bot size={17} aria-hidden="true" /> {copy.model}
                </dt>
                <dd>{compared > 0 ? `${modelCorrect} / ${compared}` : "—"}</dd>
              </div>
            </dl>
            <p className="model-comparison-method">
              {player ? copy.personalMethodology : copy.methodology}
            </p>
          </section>
          <MatchDaySelect groups={groups} value={day} onChange={selectDay} />
          {visibleDays.map(({ key, label, matches: dayMatches }) => (
            <section className="model-comparison-day" key={key}>
              <h3>{label}</h3>
              <div className="model-comparison-grid">
                {dayMatches.map((match) => {
                  const row = byMatch.get(match.id);
                  return row && <ModelComparisonCard key={match.id} row={row} player={player} />;
                })}
              </div>
            </section>
          ))}
        </>
      )}
    </section>
  );
}
