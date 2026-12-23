import { formatMatchCount } from "@/features/matches/model/match-presentation";
import { useState } from "react";
import { m } from "motion/react";
import { CalendarDays, Check, FlaskConical, LockKeyhole, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MatchState } from "@/features/matches/model/match-status";
import { DemoScenario, demoRounds, type DemoMatch, type DemoRound } from "../model/demo-round";
import { predictionCopy } from "../model/prediction-copy";
import {
  draftChanged,
  draftFromScore,
  scoreFromDraft,
  type PredictionDraft,
  type PredictionEntry,
} from "../model/prediction-score";
import { PredictionCard } from "./PredictionCard";
import { RoundSummary } from "./RoundSummary";
import "../predictions.css";

function initialEntries(): Record<DemoScenario, Record<string, PredictionEntry>> {
  const entriesFor = (round: DemoRound) =>
    Object.fromEntries(
      round.matches.map((match) => [
        match.id,
        { draft: draftFromScore(match.prediction), saved: match.prediction },
      ]),
    );
  return {
    [DemoScenario.Before]: entriesFor(demoRounds[DemoScenario.Before]),
    [DemoScenario.Live]: entriesFor(demoRounds[DemoScenario.Live]),
    [DemoScenario.Finished]: entriesFor(demoRounds[DemoScenario.Finished]),
  };
}

const scenarios = Object.values(DemoScenario).map((scenario) => demoRounds[scenario]);

const scenarioDescriptions = {
  [DemoScenario.Before]: "Wpisz wyniki wybranych meczów i zapisz gotowe typy razem.",
  [DemoScenario.Live]: "Rozpoczęte mecze są zamknięte. Późniejsze nadal możesz typować.",
  [DemoScenario.Finished]: "Twoje typy i przykładowe wyniki po 90 minutach.",
} satisfies Record<DemoScenario, string>;

const matchStatus = {
  [MatchState.Scheduled]: "Zaplanowany",
  [MatchState.Live]: "W trakcie",
  [MatchState.Finished]: "Zakończony",
} satisfies Record<DemoMatch["state"], string>;

export function PredictionsPage({ reduceMotion }: { reduceMotion: boolean }) {
  const [scenario, setScenario] = useState(DemoScenario.Before);
  const [entries, setEntries] = useState(initialEntries);
  const [announcement, setAnnouncement] = useState("");
  const round = demoRounds[scenario];
  const roundEntries = entries[scenario];
  const openCount = round.matches.filter((match) => match.state === MatchState.Scheduled).length;
  const changedMatches = round.matches.filter((match) => {
    const entry = roundEntries[match.id];
    return match.state === MatchState.Scheduled && draftChanged(entry.draft, entry.saved);
  });
  const readyEntries = changedMatches.flatMap(({ id }) => {
    const score = scoreFromDraft(roundEntries[id].draft);
    return score ? [[id, { draft: draftFromScore(score), saved: score }] as const] : [];
  });
  const incompleteCount = changedMatches.length - readyEntries.length;
  const date = new Intl.DateTimeFormat("pl-PL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Warsaw",
  }).format(new Date(round.snapshotAt));

  function updateDraft(id: string, draft: PredictionDraft) {
    setAnnouncement("");
    setEntries((previous) => ({
      ...previous,
      [scenario]: { ...previous[scenario], [id]: { ...previous[scenario][id], draft } },
    }));
  }

  function saveRound() {
    if (!readyEntries.length) return;
    setEntries((previous) => ({
      ...previous,
      [scenario]: { ...previous[scenario], ...Object.fromEntries(readyEntries) },
    }));
    setAnnouncement(`Zapisane typy w podglądzie: ${readyEntries.length}.`);
  }

  return (
    <main
      tabIndex={-1}
      aria-labelledby="predictions-heading"
      className="predictions-page page-container"
    >
      <section className="preview-banner" aria-label="Informacja o wersji demonstracyjnej">
        <div className="preview-banner-copy">
          <FlaskConical aria-hidden="true" size={20} />
          <div>
            <strong>Podgląd ekranu typowania</strong>
            <p>
              Przykładowe mecze i wyniki. Zapis działa tylko w podglądzie i znika po odświeżeniu.
            </p>
          </div>
        </div>
        <div className="preview-scenarios" aria-label="Scenariusz podglądu">
          {scenarios.map((item) => (
            <Button
              key={item.id}
              variant="ghost"
              aria-pressed={scenario === item.id}
              onClick={() => {
                setScenario(item.id);
                setAnnouncement("");
              }}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </section>
      <m.div
        className="predictions-heading"
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
      >
        <div>
          <div className="section-kicker">
            <span className="line-accent" /> Nasza gra · Przykładowa runda
          </div>
          <h1 id="predictions-heading">
            Moje <span>typy.</span>
          </h1>
          <p>Twój piłkarski wieczór zaczyna się tutaj.</p>
        </div>
        <div className="round-heading-label">
          <span>Runda</span>
          <strong>{round.number}</strong>
          <span>{formatMatchCount(round.matches.length)} · Wynik po 90 min</span>
        </div>
      </m.div>
      <div className="predictions-layout">
        <section className="prediction-list" aria-labelledby="round-matches-heading">
          <div className="prediction-list-heading">
            <div>
              <h2 id="round-matches-heading">{round.label}</h2>
              <p>{scenarioDescriptions[scenario]}</p>
            </div>
            <span className="prediction-round-state">
              {openCount ? (
                <PencilLine aria-hidden="true" size={15} />
              ) : (
                <LockKeyhole aria-hidden="true" size={15} />
              )}
              {openCount ? `${openCount} do typowania` : predictionCopy.closed}
            </span>
          </div>
          <div className="prediction-date">
            <CalendarDays aria-hidden="true" size={17} />
            <h3>{date}</h3>
            <span>Czas polski</span>
          </div>
          <form
            aria-label="Typy w rundzie"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              saveRound();
            }}
          >
            {openCount > 0 && (
              <div className="prediction-save-bar">
                <div className="prediction-save-copy">
                  <strong>Zapis rundy</strong>
                  <p role="status">
                    {announcement ||
                      (readyEntries.length
                        ? predictionCopy.readyToSave(readyEntries.length)
                        : "Brak typów do zapisania.")}
                    {incompleteCount > 0 && " Niepełne typy zostają w szkicu."}
                  </p>
                </div>
                <Button type="submit" disabled={!readyEntries.length}>
                  <Check aria-hidden="true" /> {predictionCopy.save}
                  {readyEntries.length > 0 && ` (${readyEntries.length})`}
                </Button>
              </div>
            )}
            <div className="prediction-cards">
              {round.matches.map((match) => (
                <PredictionCard
                  key={match.id}
                  match={{
                    ...match,
                    context: [match.tournamentRound, match.venueCity],
                    statusLabel:
                      matchStatus[match.state] +
                      (match.state === MatchState.Live && match.elapsedMinutes !== null
                        ? ` · ${match.elapsedMinutes}′`
                        : ""),
                    scoreLabel: match.state === MatchState.Finished ? "Po 90 min" : "Wynik na żywo",
                  }}
                  editable={match.state === MatchState.Scheduled}
                  entry={roundEntries[match.id]}
                  onChange={(draft) => updateDraft(match.id, draft)}
                  savedLabel="Zapisany w podglądzie"
                />
              ))}
            </div>
          </form>
          <p className="prediction-list-note">
            <Check aria-hidden="true" size={16} /> Każdy mecz ma osobny termin zamknięcia typowania.
          </p>
        </section>
        <RoundSummary round={round} entries={roundEntries} dirtyCount={changedMatches.length} />
      </div>
    </main>
  );
}
