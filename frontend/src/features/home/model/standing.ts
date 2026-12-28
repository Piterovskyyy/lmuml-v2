import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import type { RoundRecap } from "../api/round-recap";

export type StandingRow = Pick<
  PlayerRanking["entries"][number],
  "position" | "playerId" | "displayName" | "points" | "exactScores" | "isCurrentPlayer"
> & {
  key: string;
  /** Points from matches still being played, already included in `points`. */
  livePoints: number;
};

/** The official ranking, or the one the server projects from live scores. */
export function standingRows(ranking: PlayerRanking, live: boolean): StandingRow[] {
  const rows =
    live && ranking.projectedEntries?.length ? ranking.projectedEntries : ranking.entries;
  return rows.map((row, index) => ({
    key: row.playerId ?? `${index}-${row.displayName}`,
    position: row.position,
    playerId: row.playerId,
    displayName: row.displayName,
    points: row.points,
    exactScores: row.exactScores,
    isCurrentPlayer: row.isCurrentPlayer,
    livePoints: "livePoints" in row ? row.livePoints : 0,
  }));
}

/** The player with the closest different places. Rows arrive ordered by place. */
export function playerStanding(rows: readonly StandingRow[]) {
  const player = rows.find((row) => row.isCurrentPlayer);
  if (!player) return undefined;
  const above = rows.filter(({ position }) => position < player.position).at(-1);
  const below = rows.find(({ position }) => position > player.position);
  const behind = above ? above.points - player.points : 0;
  const ahead = below ? player.points - below.points : 0;
  return { player, above, below, behind, ahead };
}

export type Standing = NonNullable<ReturnType<typeof playerStanding>>;

export function closestRival({ above, below, behind, ahead }: Standing) {
  return above && (!below || behind <= ahead) ? above : below;
}

export function rowsAroundPlayer(rows: readonly StandingRow[], count: number) {
  const player = rows.findIndex((row) => row.isCurrentPlayer);
  const first = Math.min(Math.max(0, player - (count - 1) / 2), Math.max(0, rows.length - count));
  return rows.slice(first, first + count);
}

const numberFormat = new Intl.NumberFormat("pl-PL");

// A no-break space keeps the number from ending a line on its own.
export function points(count: number) {
  return `${numberFormat.format(count)}\u00a0pkt`;
}

export function distanceSentence({ above, below, behind, ahead }: Standing) {
  if (above) {
    return behind > 0
      ? `Do ${above.position}. miejsca brakuje Ci ${points(behind)}.`
      : `${above.position}. miejsce ma tyle samo punktów, ale więcej dokładnych wyników.`;
  }
  return below ? `Masz ${points(ahead)} przewagi nad ${below.position}. miejscem.` : "";
}

export function roundResultSentence(
  recap: Pick<NonNullable<RoundRecap["personal"]>, "points" | "position" | "previousPosition">,
  currentPosition: number,
) {
  const result = recap.position ? `, to ${recap.position}. wynik` : "";
  const previous = recap.previousPosition
    ? recap.previousPosition === currentPosition
      ? " Miejsce jest takie samo jak przed nią."
      : ` Przed nią było ${recap.previousPosition}. miejsce.`
    : "";
  return `Runda dała Ci ${points(recap.points)}${result}.${previous}`;
}
