import { ChevronDown } from "lucide-react";
import { Tabs } from "radix-ui";
import type { RefObject } from "react";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import type { ClubProfileResponse, ClubSquad } from "../api/club-profile";
import type { PlayerCareer } from "../api/player-career";
import { matchPlayerPositionLabels } from "../model/match-player-position";
import { ClubSeasonPlayers } from "./ClubSeasonPlayers";
import { MatchDetailCaptureTime } from "./MatchDetailFeedback";
import { PlayerCareerDisclosure } from "./PlayerCareerDisclosure";

enum ClubPlayerView {
  Season = "season",
  Squad = "squad",
}

type Props = {
  data: ClubProfileResponse;
  competitionLabel: string;
  seasonCode: string;
  teamId: string;
  careers: RefObject<Map<number, PlayerCareer>>;
};

function SquadPlayerIdentity({ player }: { player: ClubSquad["items"][number] }) {
  const position = player.position && matchPlayerPositionLabels[player.position];

  return (
    <>
      <PlayerPhoto url={player.photoUrl} className="club-profile-person-photo" />
      <span className="club-season-player-main">
        <strong>{player.name}</strong>
        <span className="club-season-player-meta">
          {position && <span>{position}</span>}
          {player.number !== null && <span>Nr {player.number}</span>}
          {player.age !== null && <span>Wiek {player.age}</span>}
        </span>
      </span>
    </>
  );
}

export function ClubPlayersPanel({ data, competitionLabel, ...careerContext }: Props) {
  const squad = data.squad;
  const season = (
    <ClubSeasonPlayers
      players={data.players}
      competitionLabel={competitionLabel}
      titleHidden={!!squad?.items.length}
      {...careerContext}
    />
  );
  if (!squad?.items.length) return season;

  const seasonPlayerIds = new Set(data.players?.items.map((player) => player.id));

  return (
    <Tabs.Root defaultValue={ClubPlayerView.Season} activationMode="manual">
      <Tabs.List className="club-profile-tabs club-player-views" aria-label="Widok zawodników">
        <Tabs.Trigger value={ClubPlayerView.Season}>Występy w sezonie</Tabs.Trigger>
        <Tabs.Trigger value={ClubPlayerView.Squad}>Aktualna kadra</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value={ClubPlayerView.Season}>{season}</Tabs.Content>
      <Tabs.Content value={ClubPlayerView.Squad}>
        <section className="club-profile-block">
          <h3 className="sr-only">Aktualna kadra klubu</h3>
          <p className="club-profile-message">Stan kadry klubu w dniu pobrania danych.</p>
          <MatchDetailCaptureTime capturedAt={squad.capturedAt} />
          <ul
            className="club-season-player-list"
            aria-label="Piłkarze w aktualnej kadrze"
            role="list"
          >
            {squad.items.map((player) => (
              <li key={player.id}>
                {seasonPlayerIds.has(player.id) ? (
                  <details className="club-season-player">
                    <summary>
                      <SquadPlayerIdentity player={player} />
                      <ChevronDown aria-hidden="true" size={16} />
                    </summary>
                    <PlayerCareerDisclosure
                      playerId={player.id}
                      playerName={player.name}
                      {...careerContext}
                    />
                  </details>
                ) : (
                  <div className="club-season-player">
                    <div className="club-squad-player-row">
                      <SquadPlayerIdentity player={player} />
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      </Tabs.Content>
    </Tabs.Root>
  );
}
