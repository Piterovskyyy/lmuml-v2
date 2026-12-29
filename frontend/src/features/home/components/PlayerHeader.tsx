import { Button } from "@/components/ui/button";
import { MatchState } from "@/features/matches/model/match-status";
import type { PlayerRanking } from "@/features/ranking/api/player-ranking";
import { duelHash } from "@/lib/player-routes";
import type { RoundRecap } from "../api/round-recap";
import { HomeStage, type HomeRound } from "../model/home-stage";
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
  const summary = recap?.round.id === round.id ? recap.personal : null;
  const latest = ranking?.latestScoredRound?.id === round.id ? official?.latestRoundPoints : null;
  return [
    summary
      ? roundResultSentence(summary, standing.player.position)
      : typeof latest === "number" && `Runda ${round.number} dała Ci ${points(latest)}.`,
    ...round.matches
      .filter(({ status }) => status.state === MatchState.Postponed)
      .map(
        ({ homeTeam, awayTeam }) =>
          `Mecz ${homeTeam.name} – ${awayTeam.name} przełożono, nie jest jeszcze policzony.`,
      ),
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
