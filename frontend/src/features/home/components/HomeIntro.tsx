import type { ReactNode } from "react";
import { ArrowRight, ChartNoAxesColumn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppPage, PLAYER_PAGES } from "@/lib/player-routes";

export function HomeIntro({ primaryAction }: { primaryAction?: ReactNode }) {
  return (
    <div className="home-intro">
      <h1 id="home-title" className="page-title">
        Typuj wyniki meczów
      </h1>
      <p>Punkty za trafione typy porównasz ze znajomymi w rankingu.</p>
      <div className="home-intro-actions">
        {primaryAction}
        <Button asChild variant={primaryAction ? "outline" : "default"}>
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
  );
}
