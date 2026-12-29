import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { FootballMatch } from "@/features/matches/api/season-matches";
import { countedScore, scoreDetails } from "@/features/matches/model/match-presentation";
import { selectScoreOnEntry } from "@/features/predictions/components/PredictionScoreInputs";
import {
  isPredictionGoalDraft,
  PREDICTION_GOAL_DIGITS,
  scoreFromDraft,
  type PredictionDraft,
  type PredictionScore,
} from "@/features/predictions/model/prediction-score";
import {
  CORRECT_OUTCOME_POINTS,
  scorePrediction,
  WRONG_OUTCOME_POINTS,
} from "@/features/predictions/model/prediction-scoring";
import { RankingScoringGuide } from "@/features/ranking/components/RankingScoringGuide";
import { isLiveMatch, type HomeRound } from "../model/home-stage";
import { byKickoff } from "../model/kickoff-groups";
import { points } from "../model/standing";
import { HomeTeam, matchClock } from "./HomeFixtureRow";

type Example = {
  heading: string;
  live: boolean;
  homeTeam: FootballMatch["homeTeam"];
  awayTeam: FootballMatch["awayTeam"];
  result: PredictionScore;
};

const team = (name: string) => ({ id: name, name, logoUrl: null });
const sampleMatch: Example = {
  heading: "Przykładowy mecz",
  live: false,
  homeTeam: team("Gospodarze"),
  awayTeam: team("Goście"),
  result: { home: 2, away: 1 },
};

// Points count the score after 90 minutes. The total stands in for it until that is known.
function resultForScoring(match: FootballMatch): PredictionScore | null {
  const { regulationTime, total } = match.scores;
  const { home, away } =
    isLiveMatch(match) && regulationTime.home === null ? total : regulationTime;
  return home === null || away === null ? null : { home, away };
}

function chooseMatch(rounds: readonly HomeRound[], shownAt: string | undefined): Example {
  const played = rounds.flatMap(({ matches }) => matches).sort((a, b) => byKickoff(b, a));
  const match =
    played.find((item) => isLiveMatch(item) && resultForScoring(item)) ??
    played.find((item) => resultForScoring(item));
  const result = match && resultForScoring(match);
  if (!match || !result) return sampleMatch;
  const live = isLiveMatch(match);
  // After extra time this is not the score the player knows from the match.
  const beyond90 = countedScore(match) !== undefined || scoreDetails(match).length > 0;
  const detail = beyond90
    ? "wynik po 90 min"
    : live && (shownAt ? `wynik z ${shownAt}` : matchClock(match));
  return {
    heading: [live ? "Trwa" : "Ostatni mecz", detail].filter(Boolean).join(", "),
    live: live && !shownAt,
    homeTeam: match.homeTeam,
    awayTeam: match.awayTeam,
    result,
  };
}

function Explanation({ pick, example }: { pick: PredictionScore | null; example: Example }) {
  if (!pick) return "Wpisz oba wyniki.";
  const { points: earned, correctOutcome, goalDifference } = scorePrediction(pick, example.result);
  const draw = pick.home === pick.away;
  const base = correctOutcome
    ? `${CORRECT_OUTCOME_POINTS} za ${draw ? "trafiony remis" : "trafionego zwycięzcę"}`
    : `${WRONG_OUTCOME_POINTS}, bo ${draw ? "nie ma remisu" : "nie trafia zwycięzcy"}`;
  return (
    <>
      Taki typ {example.live ? "daje teraz" : "dałby"} <strong>{points(earned)}</strong>: {base}
      {goalDifference > 0 && `, minus ${goalDifference} za różnicę w golach`}.
    </>
  );
}

export function TryScoring({
  rounds,
  shownAt,
}: {
  rounds: readonly HomeRound[];
  /** The time of the last results when they are delayed. */
  shownAt?: string;
}) {
  const [draft, setDraft] = useState<PredictionDraft>({ home: "2", away: "1" });
  const example = chooseMatch(rounds, shownAt);
  const row = (side: keyof PredictionDraft, { name, ...details }: FootballMatch["homeTeam"]) => (
    <div className="home-try-row">
      <HomeTeam team={{ name, ...details }} />
      <strong>{example.result[side]}</strong>
      <Input
        inputMode="numeric"
        maxLength={PREDICTION_GOAL_DIGITS}
        autoComplete="off"
        aria-label={`Typ na próbę, gole: ${name}`}
        value={draft[side]}
        ref={selectScoreOnEntry}
        onChange={({ target }) => {
          if (isPredictionGoalDraft(target.value)) setDraft({ ...draft, [side]: target.value });
        }}
      />
    </div>
  );
  return (
    <section className="home-card" aria-labelledby="home-try-title">
      <h2 className="home-card-heading" id="home-try-title">
        Sprawdź, ile dałby Twój typ
      </h2>
      <div className="home-try">
        <p className="home-try-row">
          <span>{example.heading}</span>
          <span>Wynik</span>
          <span>Typ</span>
        </p>
        {row("home", example.homeTeam)}
        {row("away", example.awayTeam)}
      </div>
      <p role="status">
        <Explanation pick={scoreFromDraft(draft)} example={example} />
      </p>
      <RankingScoringGuide variant="link" />
    </section>
  );
}
