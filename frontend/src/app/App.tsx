import { useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";
import { domAnimation, LazyMotion, MotionConfig, useReducedMotion } from "motion/react";
import { HomePage } from "@/features/home/HomePage";
import { subscribeToSessionChanges } from "@/features/account/api/session-changes";
import { PrivacyPolicy } from "@/features/account/components/PrivacyPolicy";
import {
  SeasonCatalogCache,
  SeasonCatalogContext,
} from "@/features/matches/api/season-catalog-cache";
import { StarBackdrop } from "@/components/visual/StarBackdrop";
import { BrandMark } from "@/components/BrandMark";
import { DeferredContent } from "@/components/DeferredContent";
import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { AppPage, PLAYER_PAGES, hasDemoMode, isRankingPage } from "@/lib/player-routes";
import {
  MatchesPage,
  PlayerAccountPage,
  PlayersPredictionsPage,
  PredictionsPage,
  PublishedPredictionsPage,
  RankingPage,
  StatisticsPage,
} from "./deferred-pages";
import { AppNavigation, RankingNavigation } from "./AppNavigation";
import { AppPreferences } from "./AppPreferences";
import { readRequestedSeasonCode } from "@/features/matches/model/season-selection";
import { ActiveSeasonStatus, useActiveSeason } from "./use-active-season";
import { useAppearancePreferences } from "./use-appearance-preferences";
import { useAppPage } from "./use-app-page";

const MAIN_CONTENT_ID = "main-content";

function focusMainContent(preventScroll = false) {
  document.getElementById(MAIN_CONTENT_ID)?.querySelector("main")?.focus({ preventScroll });
}

function retainFocusWhileLoading(main: HTMLElement | null) {
  if (!main) return;
  return () => {
    if (document.activeElement !== main) return;
    queueMicrotask(() => {
      if (document.activeElement === document.body) focusMainContent(true);
    });
  };
}

const loadingPage = (
  <main className="page-container loading-state" tabIndex={-1} ref={retainFocusWhileLoading}>
    <p role="status">Wczytuję widok…</p>
  </main>
);

export function App() {
  const [catalogCache] = useState(() => new SeasonCatalogCache());
  const [sessionVersion, setSessionVersion] = useState(0);
  useEffect(() => subscribeToSessionChanges(() => setSessionVersion((value) => value + 1)), []);
  const page = useAppPage();
  const previousPage = useRef(page);
  const [hasVisitedPredictions, setHasVisitedPredictions] = useState(page === AppPage.Predictions);
  const [hasVisitedMatches, setHasVisitedMatches] = useState(page === AppPage.Competitions);
  const [showDemo] = useState(() => hasDemoMode(window.location.search));
  const needsSeason = page !== AppPage.Account && !(showDemo && page === AppPage.Predictions);
  const { selection, retry } = useActiveSeason(needsSeason);
  const seasonCode = selection.status === ActiveSeasonStatus.Ready ? selection.seasonCode : null;
  const rankingNavigation = isRankingPage(page) ? <RankingNavigation page={page} /> : null;
  const seasonFallback =
    selection.status === ActiveSeasonStatus.Error ? (
      <div className="error-state">
        <p role="alert">Nie udało się wczytać aktywnego sezonu.</p>
        <Button type="button" onClick={retry}>
          {commonCopy.retry}
        </Button>
      </div>
    ) : (
      <div className="loading-state" role="status">
        Wczytuję sezon…
      </div>
    );
  const { comfort, setComfort, backgroundMotion, setBackgroundMotion } = useAppearancePreferences();
  const prefersReducedMotion = useReducedMotion();
  const reduceMotion = comfort || Boolean(prefersReducedMotion);
  const pauseBackdrop = reduceMotion || !backgroundMotion;

  const awaitingSeasonContent = !seasonCode && needsSeason && page !== AppPage.Home;
  const fallbackHadFocus = useRef(false);

  useEffect(() => {
    document.title = PLAYER_PAGES[page].label + " · LMuML";
    if (page === AppPage.Predictions) setHasVisitedPredictions(true);
    if (page === AppPage.Competitions) setHasVisitedMatches(true);
    if (previousPage.current !== page) {
      previousPage.current = page;
      fallbackHadFocus.current = false;
      focusMainContent(true);
      window.scrollTo({ top: 0, behavior: "instant" });
    } else if (!awaitingSeasonContent && fallbackHadFocus.current) {
      fallbackHadFocus.current = false;
      if (document.activeElement === document.body) focusMainContent(true);
    }
  }, [page, awaitingSeasonContent]);

  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion={reduceMotion ? "always" : "user"}>
        <a
          className="skip-link"
          href={"#" + MAIN_CONTENT_ID}
          onClick={(event) => {
            event.preventDefault();
            focusMainContent();
          }}
        >
          Przejdź do treści
        </a>
        <header className="site-header">
          <div className="page-container header-content">
            <a
              href={PLAYER_PAGES[AppPage.Home].href}
              className="brand"
              aria-label="LMuML — strona główna"
            >
              <BrandMark />
              <span>LMuML</span>
            </a>
            <AppNavigation page={page} />
            <div className="header-actions">
              <Button asChild variant="outline" className="account-link">
                <a
                  href={PLAYER_PAGES[AppPage.Account].href}
                  aria-current={page === AppPage.Account ? "page" : undefined}
                >
                  <UserRound aria-hidden="true" />
                  {PLAYER_PAGES[AppPage.Account].label}
                </a>
              </Button>
            </div>
          </div>
        </header>
        <SeasonCatalogContext.Provider value={catalogCache}>
          <div className="app-stage">
            <StarBackdrop reduceMotion={pauseBackdrop} />
            {needsSeason && !showDemo && readRequestedSeasonCode() && (
              <aside className="page-container flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>Sezon z linku: {seasonCode}</span>
                <a className="text-primary underline py-3" href={window.location.pathname}>
                  Przejdź do bieżącego sezonu
                </a>
              </aside>
            )}
            {page === AppPage.Home && (
              <div data-page={page} id={MAIN_CONTENT_ID}>
                <DeferredContent key={sessionVersion} fallback={loadingPage}>
                  <HomePage seasonCode={seasonCode} seasonFallback={seasonFallback} />
                </DeferredContent>
              </div>
            )}
            {(showDemo || seasonCode) &&
              (hasVisitedPredictions || page === AppPage.Predictions) && (
                <div
                  data-page={AppPage.Predictions}
                  id={page === AppPage.Predictions ? MAIN_CONTENT_ID : undefined}
                  hidden={page !== AppPage.Predictions}
                >
                  <DeferredContent fallback={loadingPage}>
                    {showDemo ? (
                      <PredictionsPage />
                    ) : (
                      seasonCode && (
                        <PublishedPredictionsPage
                          key={sessionVersion}
                          seasonCode={seasonCode}
                          active={page === AppPage.Predictions}
                        />
                      )
                    )}
                  </DeferredContent>
                </div>
              )}
            {seasonCode && (hasVisitedMatches || page === AppPage.Competitions) && (
              <div
                data-page={AppPage.Competitions}
                id={page === AppPage.Competitions ? MAIN_CONTENT_ID : undefined}
                hidden={page !== AppPage.Competitions}
              >
                <DeferredContent fallback={loadingPage}>
                  <MatchesPage seasonCode={seasonCode} active={page === AppPage.Competitions} />
                </DeferredContent>
              </div>
            )}
            {rankingNavigation && seasonCode && (
              <div data-page={page} id={MAIN_CONTENT_ID}>
                <DeferredContent key={`${page}-${sessionVersion}`} fallback={loadingPage}>
                  {page === AppPage.Ranking ? (
                    <RankingPage seasonCode={seasonCode} navigation={rankingNavigation} />
                  ) : page === AppPage.PlayerPredictions || page === AppPage.PlayerDuel ? (
                    <PlayersPredictionsPage
                      key={`${page}-${seasonCode}`}
                      page={page}
                      seasonCode={seasonCode}
                      navigation={rankingNavigation}
                    />
                  ) : (
                    <StatisticsPage
                      seasonCode={seasonCode}
                      navigation={rankingNavigation}
                      reduceMotion={reduceMotion}
                    />
                  )}
                </DeferredContent>
              </div>
            )}
            {page === AppPage.Account && (
              <div data-page={page} id={MAIN_CONTENT_ID}>
                <DeferredContent fallback={loadingPage}>
                  <PlayerAccountPage
                    key={sessionVersion}
                    preferences={
                      <AppPreferences
                        comfort={comfort}
                        onComfortChange={setComfort}
                        backgroundMotion={backgroundMotion}
                        onBackgroundMotionChange={setBackgroundMotion}
                        reduceMotion={reduceMotion}
                      />
                    }
                  />
                </DeferredContent>
              </div>
            )}
            {awaitingSeasonContent && (
              <div data-page={page} id={MAIN_CONTENT_ID}>
                <main
                  className="page-container py-8"
                  tabIndex={-1}
                  onFocus={() => {
                    fallbackHadFocus.current = true;
                  }}
                  onBlur={(event) => {
                    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                      fallbackHadFocus.current = false;
                    }
                  }}
                >
                  {rankingNavigation}
                  {seasonFallback}
                </main>
              </div>
            )}
            <footer className="site-footer page-container">
              <span className="footer-brand">LMuML</span>
              <div className="footer-notes">
                <span>Niezależna aplikacja kibiców</span>
                <PrivacyPolicy />
              </div>
            </footer>
          </div>
        </SeasonCatalogContext.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}
