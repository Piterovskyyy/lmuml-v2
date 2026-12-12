import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import type { ClubCoach } from "../api/club-profile";
import { CareerTrophies } from "./CareerTrophies";
import "./club-season-coaches.css";

const tenureMonth = new Intl.DateTimeFormat("pl-PL", {
  year: "numeric",
  month: "2-digit",
  timeZone: "UTC",
});

function CoachTenure({ startedOn, endedOn }: Pick<ClubCoach, "startedOn" | "endedOn">) {
  if (!startedOn && !endedOn) return null;

  return (
    <p>
      W klubie{" "}
      {startedOn && (
        <>
          od <time dateTime={startedOn}>{tenureMonth.format(new Date(startedOn))}</time>
        </>
      )}
      {endedOn && (
        <>
          {" "}
          do <time dateTime={endedOn}>{tenureMonth.format(new Date(endedOn))}</time>
        </>
      )}
    </p>
  );
}

function ClubSeasonCoach({ coach }: { coach: ClubCoach }) {
  return (
    <article className="club-season-coach">
      <header className="club-season-coach-header">
        <PlayerPhoto url={coach.photoUrl} className="club-profile-person-photo" />
        <div>
          <h3>{coach.name}</h3>
          {coach.nationality && <p>{coach.nationality}</p>}
          <CoachTenure startedOn={coach.startedOn} endedOn={coach.endedOn} />
        </div>
      </header>
      <CareerTrophies
        items={coach.trophies?.items ?? []}
        heading="h4"
        className="club-coach-career"
      />
    </article>
  );
}

export function ClubSeasonCoaches({
  coaches,
  competitionLabel,
}: {
  coaches: readonly ClubCoach[];
  competitionLabel: string;
}) {
  return (
    <div className="club-season-coaches">
      <p className="club-profile-message">{competitionLabel}</p>
      {coaches.length ? (
        <ul className="club-season-coach-list" role="list" aria-label="Trenerzy w sezonie">
          {coaches.map((coach) => (
            <li key={coach.id}>
              <ClubSeasonCoach coach={coach} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="club-profile-message">
          Brak zapisanych trenerów dla tej drużyny w wybranym sezonie.
        </p>
      )}
    </div>
  );
}
