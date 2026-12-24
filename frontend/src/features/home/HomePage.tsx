import { useCallback, useState, type ReactNode } from "react";
import { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { HomeCompetitionPreview } from "./components/HomeCompetitionPreview";
import { HomeGameOverview } from "./components/HomeGameOverview";
import { HomeIntro } from "./components/HomeIntro";
import { HomeRoundPredictions } from "./components/HomeRoundPredictions";
import { HomeRoundRecap } from "./components/HomeRoundRecap";
import "./home.css";

export function HomePage({
  seasonCode,
  seasonFallback,
  reduceMotion,
}: {
  seasonCode: string | null;
  seasonFallback?: ReactNode;
  reduceMotion: boolean;
}) {
  const session = usePredictionSession(seasonCode !== null);
  const playerId = session.state.status === "error" ? undefined : session.player?.player.id;
  const [resultsRevision, setResultsRevision] = useState(0);
  const refreshGameOverview = useCallback(() => setResultsRevision((previous) => previous + 1), []);

  return (
    <main
      className="page-container home-page"
      data-animate={!reduceMotion}
      tabIndex={-1}
      aria-labelledby="home-title"
    >
      <div className="home-hero">
        {seasonCode ? (
          <HomeRoundPredictions
            key={seasonCode}
            seasonCode={seasonCode}
            session={session}
            resultsRevision={resultsRevision}
          />
        ) : (
          <>
            <HomeIntro />
            {seasonFallback}
          </>
        )}
      </div>
      {seasonCode && (
        <div className="home-content">
          <HomeRoundRecap
            checking={session.state.status === "checking"}
            key={`recap-${seasonCode}`}
            seasonCode={seasonCode}
            playerId={playerId}
            resultsRevision={resultsRevision}
          />
          <HomeGameOverview
            checking={session.state.status === "checking"}
            key={seasonCode}
            seasonCode={seasonCode}
            playerId={playerId}
            resultsRevision={resultsRevision}
          />
          <HomeCompetitionPreview seasonCode={seasonCode} onResultsRefresh={refreshGameOverview} />
        </div>
      )}
    </main>
  );
}
