import type { ReactNode } from "react";
import { SeasonHome } from "./components/SeasonHome";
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
  return (
    <main
      className="page-container home-page"
      data-animate={!reduceMotion}
      tabIndex={-1}
      aria-labelledby="home-title"
    >
      {seasonCode ? (
        <SeasonHome key={seasonCode} seasonCode={seasonCode} />
      ) : (
        <div className="home-start">
          <div className="home-top">
            {/* Nothing says yet whether this is a player or a guest. */}
            <h1 id="home-title" className="page-title">
              Start
            </h1>
            {seasonFallback}
          </div>
        </div>
      )}
    </main>
  );
}
