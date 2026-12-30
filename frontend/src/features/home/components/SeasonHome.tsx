import { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import {
  PredictionInterruption,
  SessionEnded,
} from "@/features/predictions/components/PredictionInterruption";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import { useHomeData } from "../model/use-home-data";
import { useTopAfterInterruption } from "../model/use-top-after-interruption";
import { GuestHome } from "./GuestHome";
import { HomeNotice } from "./HomeNotice";
import { PlayerHome } from "./PlayerHome";
import "@/features/predictions/published-rounds.css";

export function SeasonHome({ seasonCode }: { seasonCode: string }) {
  const { state, player, refresh: refreshSession } = usePredictionSession(true);
  const sessionFailed = state.status === "error";
  const checking = state.status === "checking";
  const data = useHomeData(seasonCode, {
    checking,
    playerId: sessionFailed ? undefined : player?.player.id,
  });
  useTopAfterInterruption(player?.player.id, state.status, data);

  // Do not greet a player as a guest, and do not guess the stage of the day before the matches come.
  const waitingForSession = checking && !player;
  const waitingForRounds = Boolean(player) && data.loadingRounds && !data.published;
  if (waitingForSession || waitingForRounds) {
    return (
      <div className="home-start">
        <header className="home-top">
          <h1 id="home-title" className="page-title">
            Start
          </h1>
          <p className="home-lead" role="status">
            Wczytuję mecze i ranking…
          </p>
        </header>
      </div>
    );
  }

  const dataNotice = data.problem && <HomeNotice problem={data.problem} onRetry={data.refresh} />;
  if (sessionFailed) {
    return (
      <GuestHome
        data={data}
        offerAccount={false}
        notice={
          player && data.openRoundId ? (
            <PredictionInterruption
              playerId={player.player.id}
              roundId={data.openRoundId}
              message={predictionCopy.serverUnavailable}
              onRetry={refreshSession}
            />
          ) : (
            <HomeNotice
              problem={{ text: "Nie udało się sprawdzić sesji gracza.", hasData: false }}
              onRetry={refreshSession}
            />
          )
        }
      />
    );
  }
  return player ? (
    <PlayerHome
      key={player.player.id}
      data={data}
      notice={dataNotice}
      player={player}
      confirmed={!checking}
      refreshSession={refreshSession}
    />
  ) : (
    <GuestHome
      data={data}
      offerAccount={!state.endedPlayerId}
      notice={
        <>
          {state.endedPlayerId && (
            <SessionEnded playerId={state.endedPlayerId} roundId={data.openRoundId} />
          )}
          {dataNotice}
        </>
      }
    />
  );
}
