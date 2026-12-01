import { AppPage, PLAYER_PAGES, predictionSignInHref } from "@/lib/player-routes";
import { commonCopy } from "@/lib/common-copy";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { MatchState } from "@/features/matches/model/match-status";
import type { PublishedRounds } from "@/features/predictions/api/published-rounds";
import type { usePredictionSession } from "@/features/predictions/api/use-prediction-session";
import { usePublishedRounds } from "@/features/predictions/api/use-published-rounds";
import { PlayerRoundPredictions } from "@/features/predictions/components/PlayerRoundPredictions";
import "@/features/predictions/published-rounds.css";

const quickPickCopy = {
  open: "Typuj rundę",
  collapse: "Zwiń typowanie",
  signIn: "Zaloguj się, by typować",
} as const;

type Round = PublishedRounds["rounds"][number];
const EMPTY_ROUNDS: readonly Round[] = [];
const MAX_TIMEOUT_MS = 2_147_483_647;

const kickoffFormat = new Intl.DateTimeFormat("pl-PL", {
  timeZone: DISPLAY_TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function nextOpenRound(rounds: readonly Round[], now: number) {
  let next: { round: Round; kickoff: number } | undefined;
  for (const round of rounds) {
    const open = round.matches.flatMap((match) => {
      if (match.status.state !== MatchState.Scheduled || !match.kickoffAt) return [];
      const kickoff = Date.parse(match.kickoffAt);
      return kickoff > now ? [{ match, kickoff }] : [];
    });
    open.sort((a, b) => a.kickoff - b.kickoff);
    const earliest = open[0];
    if (earliest && (!next || earliest.kickoff < next.kickoff)) {
      next = {
        round: { ...round, matches: open.map(({ match }) => match) },
        kickoff: earliest.kickoff,
      };
    }
  }
  return next;
}

function useNextOpenRound(rounds: readonly Round[]) {
  const initial = useMemo(() => nextOpenRound(rounds, Date.now()), [rounds]);
  const [snapshot, setSnapshot] = useState<{
    rounds: readonly Round[];
    next: ReturnType<typeof nextOpenRound>;
  }>();

  useEffect(() => {
    let timer: number | undefined;

    function update() {
      window.clearTimeout(timer);
      const now = Date.now();
      const next = nextOpenRound(rounds, now);
      setSnapshot({ rounds, next });
      if (next) {
        timer = window.setTimeout(update, Math.min(MAX_TIMEOUT_MS, next.kickoff - now));
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") update();
    }

    update();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [rounds]);

  return snapshot?.rounds === rounds ? snapshot.next : initial;
}

export function HomeRoundPredictions({
  seasonCode,
  session,
}: {
  seasonCode: string;
  session: ReturnType<typeof usePredictionSession>;
}) {
  const { data, loading, failed, reload } = usePublishedRounds(seasonCode);
  const next = useNextOpenRound(data?.rounds ?? EMPTY_ROUNDS);
  const round = next?.round;
  const { state, player, refresh } = session;
  const id = useId();
  const editorId = `${id}-editor`;
  const heading = useRef<HTMLHeadingElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const predictionsLink = useRef<HTMLAnchorElement>(null);
  // The summary advances at kickoff while the open editor stays on the chosen round.
  const [editor, setEditor] = useState<{ round: Round; expanded: boolean }>();
  const openedRound = editor?.round;
  const refreshedRound = data?.rounds.find(({ id }) => id === openedRound?.id);
  const editorRound = useMemo(() => {
    if (!openedRound || !refreshedRound) return openedRound;
    const openedMatches = new Set(openedRound.matches.map(({ id }) => id));
    return {
      ...refreshedRound,
      matches: refreshedRound.matches.filter(({ id }) => openedMatches.has(id)),
    };
  }, [openedRound, refreshedRound]);
  const expanded = Boolean(editor?.expanded && player);
  const editorActive = expanded && state.status === "ready";

  function collapseEditor() {
    setEditor((previous) => previous && { ...previous, expanded: false });
    (round ? toggle.current : predictionsLink.current)?.focus();
  }

  useEffect(() => {
    if (expanded) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: "start", behavior: "instant" });
    }
  }, [expanded]);

  return (
    <>
      <section className="home-round-summary" aria-labelledby={`${id}-title`}>
        <header className="home-round-heading">
          <h2 id={`${id}-title`}>Najbliższa runda</h2>
          {round && <span>{round.name}</span>}
        </header>
        {next && (
          <div className="home-round-details">
            <p>
              Mecze do typowania: <strong>{next.round.matches.length}</strong>
            </p>
            <p>
              Najbliższy termin{" "}
              <time dateTime={new Date(next.kickoff).toISOString()}>
                {kickoffFormat.format(next.kickoff)}
              </time>
            </p>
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
        {!round && !loading && !failed && <p>Nie ma teraz otwartych meczów do typowania.</p>}
        {round && state.status === "error" && !expanded && (
          <div className="home-round-actions">
            <p role="alert">Nie udało się sprawdzić sesji gracza.</p>
            <Button type="button" variant="outline" onClick={refresh}>
              {commonCopy.retry}
            </Button>
          </div>
        )}
        <div className="home-round-actions">
          {(round || expanded) &&
            (state.status === "ready" || expanded) &&
            (player ? (
              <Button
                ref={toggle}
                type="button"
                aria-expanded={expanded}
                aria-controls={editor ? editorId : undefined}
                onClick={() => {
                  if (expanded) collapseEditor();
                  else if (round) setEditor({ round, expanded: true });
                }}
              >
                {expanded ? quickPickCopy.collapse : quickPickCopy.open}
                <ChevronDown aria-hidden="true" />
              </Button>
            ) : (
              <Button asChild variant="outline">
                <a href={predictionSignInHref(round?.id)}>{quickPickCopy.signIn}</a>
              </Button>
            ))}
          <Button asChild variant="ghost">
            <a ref={predictionsLink} href={PLAYER_PAGES[AppPage.Predictions].href}>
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
          {state.status === "error" && (
            <div className="home-round-actions">
              <p role="alert">Nie udało się sprawdzić sesji gracza.</p>
              <Button type="button" variant="outline" onClick={refresh}>
                {commonCopy.retry}
              </Button>
            </div>
          )}
          <PlayerRoundPredictions
            key={player.player.id}
            round={editorRound}
            seasonCode={seasonCode}
            active={editorActive}
            csrfToken={player.csrfToken}
            refreshSession={refresh}
            refreshFixtures={reload}
          />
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
