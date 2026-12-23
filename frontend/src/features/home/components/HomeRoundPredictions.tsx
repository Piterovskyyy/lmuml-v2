import { AppPage, predictionSignInHref, roundHash } from "@/lib/player-routes";
import { commonCopy } from "@/lib/common-copy";
import {
  lazy,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowRight, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { PORTFOLIO_SEASON_CODE, PRACTICE_HREF } from "@/features/matches/model/season-selection";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import { IncompleteRoundsNotice } from "@/features/predictions/components/IncompleteRoundsNotice";
import type { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { usePublishedRounds } from "@/features/predictions/api/use-published-rounds";
import { PredictionInterruption } from "@/features/predictions/components/PredictionInterruption";
import { predictionCopy } from "@/features/predictions/model/prediction-copy";
import { DeferredContent } from "@/components/DeferredContent";
import {
  EMPTY_PREDICTION_ROUNDS,
  useOpenPredictionRound,
} from "@/features/predictions/model/use-open-prediction-round";
import { HomeIntro } from "./HomeIntro";
import "@/features/predictions/published-rounds.css";

const PlayerRoundPredictions = lazy(() =>
  import("@/features/predictions/components/PlayerRoundPredictions").then(
    ({ PlayerRoundPredictions }) => ({ default: PlayerRoundPredictions }),
  ),
);

const quickPickCopy = {
  open: "Typuj rundę",
  collapse: "Zwiń typowanie",
  signIn: "Zaloguj się, by typować",
  practice: "Wypróbuj typowanie",
  practiceHint: "Ćwicz bez konta. Typy znikną po odświeżeniu strony.",
} as const;

type Round = PublishedRounds["rounds"][number];

const kickoffFormat = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function HomeRoundPredictions({
  seasonCode,
  session,
  resultsRevision = 0,
}: {
  resultsRevision?: number;
  seasonCode: string;
  session: ReturnType<typeof usePredictionSession>;
}) {
  const { data, loading, failed, reload } = usePublishedRounds(seasonCode, resultsRevision);
  const { next } = useOpenPredictionRound(data?.rounds ?? EMPTY_PREDICTION_ROUNDS);
  const round = next?.round;
  const { state, player, refresh } = session;
  const id = useId();
  const editorId = `${id}-editor`;
  const heading = useRef<HTMLHeadingElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const predictionsLink = useRef<HTMLAnchorElement>(null);
  // The summary advances at kickoff while the open editor stays on the chosen round.
  const [openedRound, setOpenedRound] = useState<Round>();
  const [progress, setProgress] = useState<{
    playerId: string;
    roundId: string;
    missing: number | null;
    unsaved: number;
  }>();
  const refreshedRound = data?.rounds.find(({ id }) => id === openedRound?.id);
  const editorRound = useMemo(() => {
    if (!openedRound) return round;
    if (openedRound === round || !refreshedRound) return openedRound;
    const openedMatches = new Set(openedRound.matches.map(({ id }) => id));
    return {
      ...refreshedRound,
      matches: refreshedRound.matches.filter(({ id }) => openedMatches.has(id)),
    };
  }, [openedRound, refreshedRound, round]);
  // HomeCompetitionPreview already drives matchday polling and the shared results revision.
  const refreshOnReturn = useEffectEvent(reload);
  useEffect(() => {
    function resume() {
      if (!document.hidden) refreshOnReturn();
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, []);
  const playerId = player?.player.id;
  const expanded = Boolean(openedRound && playerId);
  const editorActive = Boolean(editorRound && playerId && state.status === "ready");
  const roundProgress =
    progress && progress.playerId === playerId && progress.roundId === round?.id
      ? progress
      : undefined;
  const missingCount = roundProgress?.missing ?? null;
  const unsavedCount = roundProgress?.unsaved ?? 0;
  const changeProgress = useCallback(
    (roundId: string, missing: number | null, unsaved: number) => {
      if (playerId) setProgress({ playerId, roundId, missing, unsaved });
    },
    [playerId],
  );

  function collapseEditor() {
    setOpenedRound(undefined);
    (round ? toggle.current : predictionsLink.current)?.focus();
  }

  useEffect(() => {
    if (expanded) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: "start", behavior: "instant" });
    }
  }, [expanded]);

  const canOpenEditor = (round || expanded) && player && (state.status === "ready" || expanded);
  const offerPractice = seasonCode === PORTFOLIO_SEASON_CODE && !player;
  const primaryAction = offerPractice ? (
    <Button asChild>
      <a href={PRACTICE_HREF}>
        {quickPickCopy.practice} <ArrowRight aria-hidden="true" />
      </a>
    </Button>
  ) : canOpenEditor ? (
    <Button
      ref={toggle}
      type="button"
      aria-expanded={expanded}
      aria-controls={editorRound ? editorId : undefined}
      onClick={() => (expanded ? collapseEditor() : setOpenedRound(round))}
    >
      {expanded
        ? quickPickCopy.collapse
        : missingCount === null
          ? quickPickCopy.open
          : missingCount > 0
            ? `Uzupełnij typy · zostało ${missingCount}`
            : unsavedCount > 0
              ? `Dokończ zapis · zostało ${unsavedCount}`
              : "Zobacz swoje typy"}
      <ChevronDown aria-hidden="true" />
    </Button>
  ) : undefined;

  return (
    <>
      <HomeIntro primaryAction={primaryAction} />
      <section className="home-round-summary" aria-labelledby={`${id}-title`}>
        <header className="home-round-heading">
          <h2 id={`${id}-title`}>Najbliższa runda</h2>
          {round && <span>{round.name}</span>}
        </header>
        {next && (
          <div className="home-round-details">
            <p>
              Otwarte mecze: <strong>{next.round.matches.length}</strong>
            </p>
            <p>
              Najbliższy termin{" "}
              <time dateTime={new Date(next.kickoff).toISOString()}>
                {kickoffFormat.format(next.kickoff)}
              </time>
            </p>
            {!expanded && unsavedCount > 0 && (
              <p>
                Niezapisane zmiany: <strong>{unsavedCount}</strong>
              </p>
            )}
          </div>
        )}
        {!round && loading && <p role="status">Sprawdzam najbliższe mecze do typowania…</p>}
        {failed && (
          <div className="home-round-actions">
            <p role="alert">
              {data
                ? "Nie udało się odświeżyć meczów do typowania."
                : "Nie udało się pobrać rund typowania."}
            </p>
            <Button type="button" variant="outline" onClick={reload}>
              {commonCopy.retry}
            </Button>
          </div>
        )}
        {data && <IncompleteRoundsNotice rounds={data.rounds} />}
        {!round &&
          !loading &&
          !failed &&
          !data?.rounds.some((item) => item.unavailableMatchCount) && (
            <p>Nie ma teraz otwartych meczów do typowania.</p>
          )}
        {round && state.status === "error" && !expanded && (
          <div className="home-round-actions">
            <p role="alert">Nie udało się sprawdzić sesji gracza.</p>
            <Button type="button" variant="outline" onClick={refresh}>
              {commonCopy.retry}
            </Button>
          </div>
        )}
        <div className="home-round-actions">
          {offerPractice && <p>{quickPickCopy.practiceHint}</p>}
          {!offerPractice && round && state.status === "ready" && !player && (
            <Button asChild variant="outline">
              <a href={predictionSignInHref(round?.id)}>{quickPickCopy.signIn}</a>
            </Button>
          )}
          <Button asChild variant="ghost">
            <a
              ref={predictionsLink}
              href={roundHash(AppPage.Predictions, openedRound?.id ?? round?.id)}
            >
              Moje typy <ArrowRight aria-hidden="true" />
            </a>
          </Button>
          {data && !failed && !expanded && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Odśwież mecze do typowania"
              title="Odśwież mecze do typowania"
              disabled={loading}
              onClick={reload}
            >
              <RefreshCw aria-hidden="true" />
            </Button>
          )}
        </div>
      </section>
      {editorRound && player && (
        <section
          className="home-round-editor"
          id={editorId}
          aria-labelledby={`${id}-editor-title`}
          hidden={!expanded}
        >
          <h2
            className="home-round-editor-title"
            id={`${id}-editor-title`}
            ref={heading}
            tabIndex={-1}
          >
            Typy w rundzie {editorRound.number}
          </h2>
          {state.status === "checking" && <p role="status">Sprawdzam sesję gracza…</p>}
          {expanded && state.status === "error" && (
            <PredictionInterruption
              playerId={player.player.id}
              roundId={editorRound.id}
              message={predictionCopy.serverUnavailable}
              onRetry={refresh}
            />
          )}
          <DeferredContent fallback={<p role="status">Wczytuję typy…</p>}>
            <PlayerRoundPredictions
              key={player.player.id}
              playerId={player.player.id}
              round={editorRound}
              seasonCode={seasonCode}
              active={editorActive}
              visible={expanded}
              checkingSession={state.status === "checking"}
              csrfToken={player.csrfToken}
              refreshSession={refresh}
              refreshFixtures={reload}
              onProgress={changeProgress}
            />
          </DeferredContent>
          <div className="home-round-editor-actions">
            <Button type="button" variant="outline" onClick={collapseEditor}>
              <ChevronUp aria-hidden="true" /> Zwiń panel typowania
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
