import { useState } from "react";
import { ArrowRight, Trophy } from "lucide-react";
import { AppPage, PLAYER_PAGES } from "@/lib/player-routes";
import type { GameStatistics, PlayerStatistics } from "../api/prediction-statistics";
import { ChoiceGrid, HitRing, ScoreDistance } from "./PredictionBreakdown";
import { PredictionTrend } from "./PredictionTrend";
import "./game-statistics-detail.css";

type Props = { data: GameStatistics; personal?: PlayerStatistics; reduceMotion: boolean };

function LeadingPlayers({
  leaders,
  sharedCutoff,
}: {
  sharedCutoff?: boolean;
  leaders: NonNullable<GameStatistics["leaders"]>;
}) {
  return (
    <section className="prediction-tile">
      <h4>
        <Trophy aria-hidden="true" />
        Czołówka sezonu
      </h4>
      <ol className="prediction-leaders">
        {leaders.map(({ position, displayName, points }) => (
          <li key={displayName} data-first={position === 1}>
            <span>{position}</span>
            <strong>{displayName}</strong>
            <b>{points} pkt</b>
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted-foreground">
        Przy równych punktach decyduje liczba dokładnych wyników. Potem gracze dzielą miejsce.
        {sharedCutoff && " Ostatnie widoczne miejsce zajmują też inni gracze."}
      </p>
      <a href={PLAYER_PAGES[AppPage.Ranking].href}>
        Pełny ranking <ArrowRight size={16} aria-hidden="true" />
      </a>
    </section>
  );
}

export function GameStatisticsDetail({ data, personal, reduceMotion }: Props) {
  const [mine, setMine] = useState(false);
  if (!data.settledPredictions)
    return <p className="game-detail-empty">Wykres pojawi się po rozliczeniu pierwszych typów.</p>;
  const player = personal?.totals.settledPredictions ? personal : undefined;
  const selected = mine ? player : undefined;
  const counts = selected?.totals ?? data;
  const analysis = selected ? selected.analysis : data.analysis;
  return (
    <div className="game-statistics-detail">
      <div className="prediction-heading">
        <h3>Analiza typów</h3>
        {player && (
          <div className="prediction-mode" role="group" aria-label="Zakres analizy">
            <button type="button" aria-pressed={!selected} onClick={() => setMine(false)}>
              Wszyscy
            </button>
            <button type="button" aria-pressed={!!selected} onClick={() => setMine(true)}>
              Moje typy
            </button>
          </div>
        )}
      </div>
      <div className="prediction-insight-grid">
        <HitRing counts={counts} />
        {analysis && (
          <>
            <ChoiceGrid analysis={analysis} />
            <ScoreDistance counts={counts} analysis={analysis} />
          </>
        )}
      </div>
      <div className="prediction-season-grid">
        <PredictionTrend data={data} personal={player} reduceMotion={reduceMotion} />
        {!!data.leaders?.length && (
          <LeadingPlayers leaders={data.leaders} sharedCutoff={data.sharedCutoff} />
        )}
      </div>
    </div>
  );
}
