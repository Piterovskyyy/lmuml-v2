import { ArrowRight, ChevronDown } from "lucide-react";
import { useEffect, useId, useState, type RefObject } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import { Button } from "@/components/ui/button";
import { fetchPlayerCareer, type PlayerCareer } from "../api/player-career";
import { formatCareerDate } from "../model/career-date";
import { CareerTrophies } from "./CareerTrophies";
import { MatchDetailError } from "./MatchDetailFeedback";
import { PlayerCareerAbsences } from "./PlayerCareerAbsences";
import { PlayerCareerSeasonPerformance } from "./PlayerCareerSeasonPerformance";
import "./player-career-disclosure.css";

type CareerTeam = NonNullable<PlayerCareer["teams"]>["items"][number];
type CareerTransfer = NonNullable<PlayerCareer["transfers"]>["items"][number];
type PlayerProfile = NonNullable<PlayerCareer["profile"]>;
type CareerRequest = {
  seasonCode: string;
  teamId: string;
  playerId: number;
  careers: RefObject<Map<number, PlayerCareer>>;
};

enum CareerDisclosureState {
  Unopened = "unopened",
  Open = "open",
  Closed = "closed",
}

const transferLabels = new Map([
  ["free", "Wolny transfer"],
  ["loan", "Wypożyczenie"],
  ["end of loan", "Powrót z wypożyczenia"],
  ["return from loan", "Powrót z wypożyczenia"],
]);
const transferPreviewCount = 5;

function seasonRanges(seasons: readonly number[]) {
  const ranges: { first: number; last: number }[] = [];
  for (const year of [...new Set(seasons)].sort((left, right) => left - right)) {
    const previous = ranges.at(-1);
    if (previous && year === previous.last + 1) previous.last = year;
    else ranges.push({ first: year, last: year });
  }
  return ranges.map(({ first, last }) => (first === last ? first : `${first}–${last}`)).join(", ");
}

function CareerTeamName({ team }: { team: CareerTransfer["from"] }) {
  return team ? (
    <span className="player-career-team-name">
      <TeamCrest name={team.name} logoUrl={team.logoUrl} />
      <span>{team.name}</span>
    </span>
  ) : (
    <span className="player-career-unknown-team">Brak danych</span>
  );
}

function transferType(type: string | null) {
  const label = type?.trim();
  if (!label || ["n/a", "-"].includes(label.toLowerCase())) return null;
  return transferLabels.get(label.toLowerCase()) ?? label;
}

function CareerTeamList({ teams }: { teams: readonly CareerTeam[] }) {
  return (
    <ul className="player-career-list" role="list">
      {teams.map((team) => (
        <li key={team.id} className="player-career-team-row">
          <CareerTeamName team={team} />
          <span className="player-career-seasons">
            {team.seasons.length > 0 ? seasonRanges(team.seasons) : "Brak danych o sezonach"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function CareerTransferList({ transfers }: { transfers: readonly CareerTransfer[] }) {
  return (
    <ul className="player-career-list" role="list">
      {transfers.map(({ date, from, to, type }) => {
        const label = transferType(type);
        return (
          <li key={JSON.stringify([date, from?.id, to?.id, type])}>
            <div className="player-career-transfer-meta">
              <time dateTime={date}>{formatCareerDate(date)}</time>
              {label && <span>{label}</span>}
            </div>
            <div className="player-career-transfer-clubs">
              <span className="sr-only">Z drużyny: </span>
              <CareerTeamName team={from} />
              <ArrowRight aria-hidden="true" size={14} />
              <span className="sr-only">Do drużyny: </span>
              <CareerTeamName team={to} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PlayerProfileFacts({ profile }: { profile: PlayerProfile }) {
  const heading = useId();
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
  const birthplace = [profile.birthPlace, profile.birthCountry].filter(Boolean).join(", ");
  const facts = [
    { label: "Imię i nazwisko", value: name },
    {
      label: "Data urodzenia",
      value: profile.birthDate && (
        <time dateTime={profile.birthDate}>{formatCareerDate(profile.birthDate)}</time>
      ),
    },
    { label: "Miejsce urodzenia", value: birthplace },
    { label: "Wzrost", value: profile.heightCm === null ? null : `${profile.heightCm} cm` },
    { label: "Waga", value: profile.weightKg === null ? null : `${profile.weightKg} kg` },
  ].filter(({ value }) => Boolean(value));

  if (facts.length === 0) return null;

  return (
    <section aria-labelledby={heading}>
      <h4 id={heading}>O zawodniku</h4>
      <dl className="player-profile-facts">
        {facts.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PlayerCareerHistory({ data }: { data: PlayerCareer }) {
  const transfers = data.transfers?.items ?? [];
  const remaining = transfers.slice(transferPreviewCount);
  return (
    <>
      {data.profile && <PlayerProfileFacts profile={data.profile} />}
      <h4>Cała kariera</h4>
      {data.seasonPerformance && <PlayerCareerSeasonPerformance data={data.seasonPerformance} />}
      <CareerTrophies items={data.trophies?.items ?? []} heading="h5" />
      <section>
        <h5>Drużyny i reprezentacje</h5>
        {data.teams?.items.length ? (
          <CareerTeamList teams={data.teams.items} />
        ) : (
          <p>
            {data.teams
              ? "Nie mamy danych o drużynach tego piłkarza."
              : "Brak zapisanej historii drużyn."}
          </p>
        )}
      </section>
      <section>
        <h5>Transfery</h5>
        {transfers.length > 0 ? (
          <>
            <CareerTransferList transfers={transfers.slice(0, transferPreviewCount)} />
            {remaining.length > 0 && (
              <details className="player-career-more">
                <summary>
                  Pozostałe transfery ({remaining.length}){" "}
                  <ChevronDown aria-hidden="true" size={14} />
                </summary>
                <CareerTransferList transfers={remaining} />
              </details>
            )}
          </>
        ) : (
          <p>
            {data.transfers
              ? "Dostawca nie odnotował transferów."
              : "Brak zapisanej historii transferów."}
          </p>
        )}
      </section>
      <PlayerCareerAbsences items={data.absences?.items ?? []} />
    </>
  );
}

function PlayerCareerContent({ seasonCode, teamId, playerId, careers }: CareerRequest) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; data: PlayerCareer | null }>();

  useEffect(() => {
    const cached = careers.current.get(playerId);
    if (cached) {
      setResult({ attempt, data: cached });
      return;
    }

    const controller = new AbortController();
    void fetchPlayerCareer(seasonCode, teamId, playerId, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        careers.current.set(playerId, data);
        setResult({ attempt, data });
      },
      () => {
        if (!controller.signal.aborted) setResult({ attempt, data: null });
      },
    );
    return () => controller.abort();
  }, [attempt, careers, playerId, seasonCode, teamId]);

  if (result?.attempt !== attempt) return <p role="status">Pobieram historię kariery…</p>;
  if (!result.data) {
    return (
      <MatchDetailError
        message="Nie udało się pobrać historii kariery."
        retry={() => setAttempt((previous) => previous + 1)}
      />
    );
  }
  return <PlayerCareerHistory data={result.data} />;
}

export function PlayerCareerDisclosure({
  playerName,
  ...request
}: CareerRequest & { playerName: string }) {
  const panelId = useId();
  const [state, setState] = useState(CareerDisclosureState.Unopened);
  const open = state === CareerDisclosureState.Open;
  return (
    <div className="player-career">
      <Button
        type="button"
        variant="ghost"
        className="player-career-trigger"
        aria-label={`Kariera: ${playerName}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setState(open ? CareerDisclosureState.Closed : CareerDisclosureState.Open)}
      >
        Kariera <ChevronDown aria-hidden="true" />
      </Button>
      <div id={panelId} className="player-career-panel" hidden={!open}>
        {state !== CareerDisclosureState.Unopened && <PlayerCareerContent {...request} />}
      </div>
    </div>
  );
}
