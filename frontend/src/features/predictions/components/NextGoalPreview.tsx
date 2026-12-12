import { ChevronDown, Goal } from "lucide-react";
import { formatScore } from "@/features/matches/model/match-presentation";
import type { NextGoalScenario } from "../api/prediction-contract";
import "./next-goal-preview.css";

const pointsFormat = new Intl.NumberFormat("pl-PL");
const changeFormat = new Intl.NumberFormat("pl-PL", { signDisplay: "exceptZero" });

export function NextGoalPreview({
  nextGoal,
  homeTeam,
  awayTeam,
  currentPoints,
}: {
  nextGoal: NextGoalScenario;
  homeTeam: string;
  awayTeam: string;
  currentPoints: number;
}) {
  const { homeGoals, awayGoals, homePoints, awayPoints } = nextGoal;
  const scenarios = [
    {
      side: "home",
      team: homeTeam,
      score: { home: homeGoals + 1, away: awayGoals },
      points: homePoints,
    },
    {
      side: "away",
      team: awayTeam,
      score: { home: homeGoals, away: awayGoals + 1 },
      points: awayPoints,
    },
  ];

  return (
    <details className="next-goal-preview">
      <summary>
        <Goal aria-hidden="true" size={18} />
        <span>Co da następny gol?</span>
        <ChevronDown aria-hidden="true" size={18} />
      </summary>
      <div className="next-goal-content">
        <p>Punkty za Twój typ, jeśli taki wynik utrzyma się do końca regulaminowego czasu gry.</p>
        <ul className="next-goal-scenarios">
          {scenarios.map(({ side, team, score, points }) => {
            const change = points - currentPoints;
            return (
              <li key={side} className="next-goal-scenario">
                <p className="next-goal-team">
                  Strzela <strong>{team}</strong>
                </p>
                <p className="next-goal-score">
                  <span className="sr-only">Wynik meczu </span>
                  {formatScore(score)}
                </p>
                <p className="next-goal-points">
                  <strong>{pointsFormat.format(points)} pkt</strong>
                  <span className="next-goal-change" data-change={Math.sign(change)}>
                    <span className="sr-only">Zmiana względem obecnego wyniku </span>
                    {change === 0 ? "bez zmiany" : `${changeFormat.format(change)} pkt`}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}
