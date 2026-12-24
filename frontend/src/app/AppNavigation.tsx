import { CalendarDays, ClipboardPenLine, House, Trophy } from "lucide-react";
import { usePlayerHash } from "@/lib/player-location";
import {
  AppPage,
  isRankingPage,
  PLAYER_PAGES,
  readPlayerRouteId,
  roundHash,
  type RankingPageRoute,
} from "@/lib/player-routes";
import "./app-navigation.css";

const mainLinks = [
  { page: AppPage.Home, icon: House },
  { page: AppPage.Predictions, icon: ClipboardPenLine },
  { page: AppPage.Competitions, icon: CalendarDays },
  { page: AppPage.Ranking, icon: Trophy },
];

const rankingLinks = [
  { page: AppPage.Ranking, label: "Klasyfikacja" },
  { page: AppPage.PlayerPredictions, label: PLAYER_PAGES[AppPage.PlayerPredictions].label },
  { page: AppPage.PlayerDuel, label: PLAYER_PAGES[AppPage.PlayerDuel].label },
  { page: AppPage.Statistics, label: PLAYER_PAGES[AppPage.Statistics].label },
];

export function AppNavigation({ page }: { page: AppPage }) {
  const section = isRankingPage(page) ? AppPage.Ranking : page;
  return (
    <nav className="app-navigation" aria-label="Nawigacja główna">
      {mainLinks.map(({ page: target, icon: Icon }) => {
        const { href, label } = PLAYER_PAGES[target];
        return (
          <a
            key={target}
            className="nav-link"
            onClick={(event) => {
              if (
                target === page &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                window.scrollTo({ top: 0, behavior: "instant" });
              }
            }}
            href={href}
            aria-current={target === section ? (page === target ? "page" : "location") : undefined}
          >
            <Icon aria-hidden="true" size={19} />
            <span>{label}</span>
          </a>
        );
      })}
    </nav>
  );
}

export function RankingNavigation({ page }: { page: RankingPageRoute }) {
  const hash = usePlayerHash();
  const roundId = readPlayerRouteId(hash, PLAYER_PAGES[page].href, "round") ?? undefined;

  return (
    <nav className="ranking-navigation" aria-label="Widoki rankingu">
      {rankingLinks.map(({ page: target, label }) => (
        <a
          key={target}
          href={
            target === AppPage.PlayerPredictions || target === AppPage.PlayerDuel
              ? roundHash(target, roundId)
              : PLAYER_PAGES[target].href
          }
          aria-current={page === target ? "page" : undefined}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
