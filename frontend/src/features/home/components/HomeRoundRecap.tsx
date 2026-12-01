import { useEffect, useState } from "react";
import { ArrowRight, Flag, Target, TrendingUp, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlayerAccountError } from "@/features/account/api/player-account";
import { commonCopy } from "@/lib/common-copy";
import { isAccessDeniedStatus } from "@/lib/http-status";
import { AppPage, matchHref, roundHref } from "@/lib/player-routes";
import { fetchRoundRecap, type RoundRecap } from "../api/round-recap";
import "./home-round-recap.css";

const numberFormat = new Intl.NumberFormat("pl-PL");
const nameList = new Intl.ListFormat("pl-PL");
const placeLabel = { one: "miejsce", few: "miejsca", many: "miejsc" } as const;
const placePlural = new Intl.PluralRules("pl-PL");

function places(count: number) {
  const form = placePlural.select(count);
  return `${numberFormat.format(count)} ${form === "one" || form === "few" ? placeLabel[form] : placeLabel.many}`;
}

function displayPlayers(players: readonly { displayName: string }[]) {
  const visible = players.slice(0, 3).map(({ displayName }) => displayName);
  const remaining = players.length - visible.length;
  return remaining > 0 ? `${visible.join(", ")} i jeszcze ${remaining}` : nameList.format(visible);
}

type Snapshot = {
  recap: RoundRecap | null;
  playerId: string | undefined;
  failed: boolean;
};

export function HomeRoundRecap({
  seasonCode,
  playerId,
  resultsRevision,
}: {
  seasonCode: string;
  playerId: string | undefined;
  resultsRevision: number;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchRoundRecap(seasonCode, controller.signal).then(
      (recap) => {
        if (controller.signal.aborted) return;
        setSnapshot({
          recap: recap && !playerId ? { ...recap, personal: null } : recap,
          playerId,
          failed: false,
        });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const accessDenied =
          error instanceof PlayerAccountError && isAccessDeniedStatus(error.status);
        setSnapshot((previous) => {
          const recap = previous?.recap ?? null;
          return {
            recap: recap && accessDenied ? { ...recap, personal: null } : recap,
            playerId: previous?.playerId,
            failed: true,
          };
        });
      },
    );
    return () => controller.abort();
  }, [seasonCode, playerId, resultsRevision, attempt]);

  if (!snapshot?.recap && !snapshot?.failed) return null;

  const recap = snapshot.recap;
  const personal = playerId && snapshot.playerId === playerId ? recap?.personal : null;
  const winner = recap?.winners[0];
  const climber = recap?.biggestClimbers[0];

  return (
    <section className="home-preview-panel home-recap" aria-labelledby="home-recap-title">
      <header className="home-recap-header">
        <h2 className="home-preview-heading" id="home-recap-title">
          <Flag size={21} aria-hidden="true" /> Podsumowanie rundy
        </h2>
        {recap && <span className="home-recap-round">{recap.round.name}</span>}
      </header>
      {recap && (
        <>
          <dl className="home-recap-metrics">
            <div>
              <dt>
                <Trophy aria-hidden="true" size={17} />
                {recap.winners.length > 1 ? "Zwycięzcy rundy" : "Zwycięzca rundy"}
              </dt>
              {winner ? (
                <dd>
                  <strong>{displayPlayers(recap.winners)}</strong>
                  <span>{numberFormat.format(winner.points)} pkt</span>
                </dd>
              ) : (
                <dd>Brak rozliczonych typów</dd>
              )}
            </div>
            {climber && (
              <div>
                <dt>
                  <TrendingUp aria-hidden="true" size={17} /> Największy awans po tej rundzie
                </dt>
                <dd>
                  <strong>{displayPlayers(recap.biggestClimbers)}</strong>
                  <span>Awans o {places(climber.placesGained)}</span>
                </dd>
              </div>
            )}
            {personal && (
              <div>
                <dt>
                  <Target aria-hidden="true" size={17} /> Twoje punkty w rundzie
                </dt>
                <dd>
                  <strong>{numberFormat.format(personal.points)} pkt</strong>
                  <a
                    className="home-recap-pick"
                    href={matchHref(seasonCode, personal.bestMatch.matchId)}
                  >
                    <span>
                      Najlepszy typ · {personal.bestMatch.homeTeamName} –{" "}
                      {personal.bestMatch.awayTeamName} ·{" "}
                      {numberFormat.format(personal.bestMatch.points)} pkt
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </a>
                </dd>
              </div>
            )}
          </dl>
          <a
            className="home-preview-link home-recap-link"
            href={roundHref(AppPage.Ranking, seasonCode, recap.round.id)}
          >
            Zobacz ranking rundy <ArrowRight size={16} aria-hidden="true" />
          </a>
        </>
      )}
      {snapshot.failed && (
        <div className="home-recap-feedback">
          <p role="status">
            {recap
              ? "Nie udało się odświeżyć podsumowania. Pokazujemy poprzednie dane."
              : "Nie udało się pobrać podsumowania rundy."}
          </p>
          <Button type="button" variant="outline" onClick={() => setAttempt((value) => value + 1)}>
            {commonCopy.retry}
          </Button>
        </div>
      )}
    </section>
  );
}
