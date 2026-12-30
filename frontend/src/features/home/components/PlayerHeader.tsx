import { Button } from "@/components/ui/button";
import { MatchState } from "@/features/matches/model/match-status";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import { duelHash } from "@/lib/player-routes";
import { polishCount } from "@/lib/polish-count";
import type { RoundRecap } from "../api/round-recap";
import { awaitsPoints, HomeStage, type HomeRound } from "../model/home-stage";
import {
  closestRival,
  distanceSentence,
  points,
  roundResultSentence,
  type Standing,
} from "../model/standing";

export type PlayerHeaderProps = {
  stage: HomeStage;
  round: HomeRound | undefined;
  /** Undefined until the ranking has been read. */
  ranking: PlayerRanking | undefined;
  rankingFailed: boolean;
  standing: Standing | undefined;
  recap: RoundRecap | null | undefined;
  shownAt: string | undefined;
  sinceLastVisit: string;
  /** Set after the final of the season. */
  seasonResult: string | undefined;
};

function describeRound({ round, ranking, standing, recap }: PlayerHeaderProps) {
  if (!round || !standing) return [];
  const official = ranking?.entries.find((entry) => entry.isCurrentPlayer);
  const latest = ranking?.latestScoredRound?.id === round.id ? official?.latestRoundPoints : null;
  // The server prepares a recap only once the whole round is counted.
  const counted = recap?.round.id === round.id;
  const summary = counted ? recap.personal : null;
  const uncounted = counted ? [] : round.matches.filter(awaitsPoints);
  const postponed = uncounted.filter(({ status }) => status.state === MatchState.Postponed);
  const awaiting = uncounted.length - postponed.length;
  const awaitingFinal = !counted && round.awaitingFinal;
  const partial = uncounted.length > 0 || awaitingFinal;
  return [
    summary
      ? roundResultSentence(summary, standing.player.position)
      : typeof latest === "number" &&
        `Runda ${round.number} dała Ci ${partial ? "na razie " : ""}${points(latest)}.`,
    ...postponed.map(
      ({ homeTeam, awayTeam }) =>
        `Mecz ${homeTeam.name} – ${awayTeam.name} przełożono, nie jest jeszcze policzony.`,
    ),
    awaiting > 0 &&
      `${polishCount(awaiting, "mecz czeka", "mecze czekają", "meczów czeka")} jeszcze na wynik.`,
    awaitingFinal && "Do tej rundy dojdzie jeszcze finał.",
  ];
}

function headerCopy(props: PlayerHeaderProps): { title: string; sentences: unknown[] } {
  const { stage, round, ranking, rankingFailed, standing, recap, shownAt, seasonResult } = props;
  if (!ranking) {
    return { title: "Start", sentences: [!rankingFailed && "Wczytuję Twoje miejsce…"] };
  }
  const nothingToPick =
    stage === HomeStage.After && (seasonResult ?? "Teraz nie ma meczów do typowania.");
  if (!standing) {
    return seasonResult
      ? { title: "Nie masz miejsca w rankingu", sentences: [seasonResult] }
      : {
          title: "Nie masz jeszcze miejsca w rankingu",
          sentences: ["Pojawi się po rozliczeniu pierwszego typu.", nothingToPick],
        };
  }
  const { position } = standing.player;
  if (stage === HomeStage.Live) {
    const official = ranking.entries.find((entry) => entry.isCurrentPlayer)?.position;
    return {
      title: `${shownAt ? `O ${shownAt}` : "Na żywo"}: ${position}.\u00a0miejsce`,
      sentences: [
        official
          ? `Oficjalnie ${official === position ? "też " : ""}${official}. miejsce.`
          : "Oficjalnie jeszcze bez miejsca.",
        shownAt ? "Czekamy na nowsze wyniki." : props.sinceLastVisit,
      ],
    };
  }
  if (stage === HomeStage.After && round) {
    const complete = recap?.round.id === round.id;
    return {
      title: complete
        ? `${position}. miejsce po rundzie\u00a0${round.number}`
        : `Jesteś na ${position}. miejscu`,
      sentences: [...describeRound(props), nothingToPick],
    };
  }
  return {
    title: `Jesteś na ${position}. miejscu`,
    sentences: [distanceSentence(standing), nothingToPick],
  };
}

export function PlayerHeader(props: PlayerHeaderProps) {
  const { title, sentences } = headerCopy(props);
  const rival = props.stage === HomeStage.After && props.standing && closestRival(props.standing);
  const duelRoundId = props.ranking?.latestScoredRound?.id;
  return (
    <header>
      <h1 id="home-title" className="page-title">
        {title}
      </h1>
      <p className="home-lead" role={props.ranking ? undefined : "status"}>
        {sentences.filter(Boolean).join(" ")}
      </p>
      {rival && rival.playerId && duelRoundId && (
        <p className="home-actions">
          <Button asChild>
            <a href={duelHash(duelRoundId, rival.playerId)}>Porównaj ze znajomym</a>
          </Button>
        </p>
      )}
    </header>
  );
}
