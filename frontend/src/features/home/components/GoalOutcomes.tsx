import { ArrowDown, ArrowUp } from "lucide-react";
import type { GoalOutcome } from "../model/next-goals";
import type { StandingRow } from "../model/standing";
import "./goal-outcomes.css";

const change = new Intl.NumberFormat("pl-PL", { signDisplay: "exceptZero" });

/** What one more goal for either team gives the player. */
export function GoalOutcomes({
  outcomes,
  player,
}: {
  outcomes: readonly GoalOutcome[];
  player: Pick<StandingRow, "position" | "points">;
}) {
  return (
    <ul className="goal-outcomes">
      {outcomes.map(({ team, position, points }) => {
        const climb = Math.sign(player.position - position);
        return (
          <li key={team.id}>
            <span>
              Gol: <b>{team.name}</b>
            </span>
            <span className="goal-outcome-place" data-climb={climb}>
              {climb > 0 && <ArrowUp size={14} aria-hidden="true" />}
              {climb < 0 && <ArrowDown size={14} aria-hidden="true" />}
              {position}. miejsce
            </span>
            <span className="goal-outcome-points">{change.format(points - player.points)} pkt</span>
          </li>
        );
      })}
    </ul>
  );
}
