import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import type { LineupPlayer } from "../api/match-lineups";

export function LineupPlayerPortrait({
  photoUrl,
  number,
}: Pick<LineupPlayer, "photoUrl" | "number">) {
  return (
    <span className="lineup-player-portrait">
      <PlayerPhoto url={photoUrl} className="lineup-player-photo" />
      {number !== null && (
        <>
          <span className="lineup-player-number" aria-hidden="true">
            {number}
          </span>
          <span className="sr-only">Numer {number}, </span>
        </>
      )}
    </span>
  );
}
