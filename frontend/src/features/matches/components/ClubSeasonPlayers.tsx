import { ChevronDown } from "lucide-react";
import type { RefObject } from "react";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import type { ClubSeasonPlayers as SeasonPlayers } from "../api/club-profile";
import type { PlayerCareer } from "../api/player-career";
import { matchPlayerPositionLabels } from "../model/match-player-position";
import { MatchDetailCaptureTime, MatchStatValue } from "./MatchDetailFeedback";
import { PlayerCareerDisclosure } from "./PlayerCareerDisclosure";

type SeasonPlayer = SeasonPlayers["items"][number];
type CareerContext = {
  seasonCode: string;
  teamId: string;
  careers: RefObject<Map<number, PlayerCareer>>;
};

function ClubSeasonPlayer({
  player,
  seasonCode,
  teamId,
  careers,
}: { player: SeasonPlayer } & CareerContext) {
  const position = player.position && matchPlayerPositionLabels[player.position];
  const details = [
    { title: "Wyjściowy skład", value: player.starts },
    { title: "Minuty", value: player.minutes },
    { title: "Asysty", value: player.assists },
    { title: "Żółte kartki", value: player.yellowCards },
    { title: "Czerwone kartki", value: player.redCards },
    { title: "Średnia ocena", value: player.averageRating },
  ];

  return (
    <details className="club-season-player">
      <summary>
        <PlayerPhoto url={player.photoUrl} className="club-profile-person-photo" />
        <span className="club-season-player-main">
          <strong>{player.name}</strong>
          <span className="club-season-player-meta">
            {position && <span>{position}</span>}
            <span>
              Mecze{" "}
              <b>
                <MatchStatValue value={player.appearances} />
              </b>
            </span>
            <span>
              Gole{" "}
              <b>
                <MatchStatValue value={player.goals} />
              </b>
            </span>
          </span>
        </span>
        <ChevronDown aria-hidden="true" size={16} />
      </summary>
      <dl className="club-season-player-stats">
        {player.nationality && (
          <div>
            <dt>Narodowość</dt>
            <dd>{player.nationality}</dd>
          </div>
        )}
        {details.map(({ title, value }) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>
              <MatchStatValue value={value} />
            </dd>
          </div>
        ))}
      </dl>
      <PlayerCareerDisclosure
        playerId={player.id}
        playerName={player.name}
        seasonCode={seasonCode}
        teamId={teamId}
        careers={careers}
      />
    </details>
  );
}

export function ClubSeasonPlayers({
  players,
  competitionLabel,
  seasonCode,
  teamId,
  careers,
  titleHidden,
}: {
  players: SeasonPlayers | null;
  competitionLabel: string;
  titleHidden: boolean;
} & CareerContext) {
  return (
    <section className="club-profile-block">
      <h3 className={titleHidden ? "sr-only" : undefined}>Występy w sezonie</h3>
      <p className="club-profile-message">{competitionLabel}</p>
      {players?.items.length ? (
        <>
          <ul
            className="club-season-player-list"
            aria-label="Zawodnicy i statystyki sezonowe"
            role="list"
          >
            {players.items.map((player) => (
              <li key={player.id}>
                <ClubSeasonPlayer
                  player={player}
                  seasonCode={seasonCode}
                  teamId={teamId}
                  careers={careers}
                />
              </li>
            ))}
          </ul>
          <MatchDetailCaptureTime capturedAt={players.capturedAt} />
        </>
      ) : (
        <p className="club-season-players-empty">
          Brak zapisanych występów dla tej drużyny w wybranym sezonie.
        </p>
      )}
    </section>
  );
}
