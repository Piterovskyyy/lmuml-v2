import { useCallback, useState, type ReactNode } from "react";
import { ArrowRight, ChartNoAxesColumn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppPage, PLAYER_PAGES } from "@/lib/player-routes";
import { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { HomeCompetitionPreview } from "./components/HomeCompetitionPreview";
import { HomeGameOverview } from "./components/HomeGameOverview";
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
  const playerId = session.state.status === "ready" ? session.player?.player.id : undefined;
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
        <div className="home-intro">
          <h1 id="home-title">
            Wieczór <span>meczowy.</span>
          </h1>
          <p>Typuj wyniki ze znajomymi i sprawdź, kto najlepiej przewiduje mecze.</p>
          <div className="home-intro-actions">
            <Button asChild>
              <a href={PLAYER_PAGES[AppPage.Competitions].href}>
                {PLAYER_PAGES[AppPage.Competitions].label} <ArrowRight aria-hidden="true" />
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={PLAYER_PAGES[AppPage.Statistics].href}>
                <ChartNoAxesColumn aria-hidden="true" /> {PLAYER_PAGES[AppPage.Statistics].label}
              </a>
            </Button>
          </div>
        </div>
        {seasonCode ? (
          <HomeRoundPredictions key={seasonCode} seasonCode={seasonCode} session={session} />
        ) : (
          seasonFallback
        )}
      </div>
      {seasonCode && (
        <div className="home-content">
          {session.state.status !== "checking" && (
            <HomeRoundRecap
              key={`recap-${seasonCode}`}
              seasonCode={seasonCode}
              playerId={playerId}
              resultsRevision={resultsRevision}
            />
          )}
          <HomeGameOverview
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
