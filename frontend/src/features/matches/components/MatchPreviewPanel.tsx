import { useId, useRef } from "react";
import { ChartNoAxesColumn, History, UserRoundX } from "lucide-react";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import { TeamCrest } from "@/components/football/TeamCrest";
import {
  AbsenceStatus,
  fetchMatchPreview,
  PreviewSide,
  type MatchPreview,
  type PreviewTeamForm,
} from "../api/match-preview";
import type { FootballMatch } from "../api/season-matches";
import { MatchDetailStatus, useMatchDetail } from "../api/use-match-detail";
import { DISPLAY_TIME_ZONE, formatScore } from "../model/match-presentation";
import { MatchDetailCaptureTime, MatchDetailError } from "./MatchDetailFeedback";
import { TeamFormResults } from "./TeamFormResults";
import "./match-preview.css";

const historicalDate = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeZone: DISPLAY_TIME_ZONE,
});
const missingTopics = new Intl.ListFormat("pl-PL");

const absenceLabels = {
  [AbsenceStatus.Missing]: "Nie zagra",
  [AbsenceStatus.Questionable]: "Występ niepewny",
  [AbsenceStatus.Unknown]: "Status nieznany",
} satisfies Record<AbsenceStatus, string>;

const formMetrics = [
  { key: "played", label: "Mecze" },
  { key: "won", label: "Zwycięstwa" },
  { key: "drawn", label: "Remisy" },
  { key: "lost", label: "Porażki" },
  { key: "goalsFor", label: "Bramki strzelone" },
  { key: "goalsAgainst", label: "Bramki stracone" },
  { key: "cleanSheets", label: "Czyste konta" },
] as const satisfies readonly { key: keyof PreviewTeamForm; label: string }[];

function TeamFormCard({
  team,
  form,
  side,
}: {
  team: FootballMatch["homeTeam"];
  form: PreviewTeamForm | null;
  side: PreviewSide;
}) {
  const recent = form?.recentForm ?? [];
  const availableMetrics = form ? formMetrics.filter(({ key }) => form[key] !== null) : [];

  return (
    <article className="preview-form-card" data-side={side}>
      <h5>
        <TeamCrest name={team.name} logoUrl={team.logoUrl} />
        {team.name}
      </h5>
      {recent.length > 0 && <TeamFormResults results={recent} />}
      {!recent.length && !availableMetrics.length && (
        <p className="match-panel-message">Brak danych o formie drużyny.</p>
      )}
      {form && availableMetrics.length > 0 && (
        <dl className="preview-form-metrics">
          {availableMetrics.map(({ key, label }) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{form[key]}</dd>
            </div>
          ))}
        </dl>
      )}
      {form && <MatchDetailCaptureTime capturedAt={form.capturedAt} />}
    </article>
  );
}

function HeadToHead({ data }: { data: NonNullable<MatchPreview["headToHead"]> }) {
  const heading = useId();
  return (
    <section className="preview-block" aria-labelledby={heading}>
      <h4 id={heading} className="match-panel-title">
        <History aria-hidden="true" size={18} />
        Bezpośrednie spotkania
      </h4>
      {data.items.length ? (
        <>
          <p className="match-panel-message">Wyniki po 90 minutach z doliczonym czasem.</p>
          <ol className="preview-h2h-list">
            {data.items.map((item) => (
              <li key={item.kickoffAt}>
                <div className="preview-h2h-score">
                  <span>{item.homeTeam}</span>
                  <strong>{formatScore({ home: item.homeGoals, away: item.awayGoals })}</strong>
                  <span>{item.awayTeam}</span>
                </div>
                <p className="preview-h2h-meta">
                  <time dateTime={item.kickoffAt}>
                    {historicalDate.format(new Date(item.kickoffAt))}
                  </time>
                  <span>{item.competition}</span>
                </p>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="match-panel-message">Brak wcześniejszych spotkań w danych dostawcy.</p>
      )}
      <MatchDetailCaptureTime capturedAt={data.capturedAt} />
    </section>
  );
}

function Absences({
  data,
  match,
}: {
  data: NonNullable<MatchPreview["absences"]>;
  match: FootballMatch;
}) {
  const heading = useId();
  const clubs = [
    { name: match.homeTeam.name, side: PreviewSide.Home },
    { name: match.awayTeam.name, side: PreviewSide.Away },
  ];

  return (
    <section className="preview-block" aria-labelledby={heading}>
      <h4 id={heading} className="match-panel-title">
        <UserRoundX aria-hidden="true" size={18} />
        Nieobecności i wątpliwe występy
      </h4>
      {data.items.length ? (
        <div className="preview-team-grid">
          {clubs.map(({ name, side }) => {
            const players = data.items.filter((item) => item.side === side);
            if (!players.length) return null;
            return (
              <article key={side} className="preview-absence-card" data-side={side}>
                <h5>{name}</h5>
                <ul>
                  {players.map((player, index) => (
                    <li key={`${player.playerName}-${index}`}>
                      <div className="preview-absence-player">
                        <PlayerPhoto url={player.photoUrl} className="preview-absence-photo" />
                        <strong>{player.playerName}</strong>
                      </div>
                      <span className="preview-absence-status" data-status={player.status}>
                        {absenceLabels[player.status]}
                      </span>
                      {player.reason && <small>{player.reason}</small>}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="match-panel-message">Dostawca nie zgłosił nieobecności w tym meczu.</p>
      )}
      <MatchDetailCaptureTime capturedAt={data.capturedAt} />
    </section>
  );
}

function PreviewContent({ data, match }: { data: MatchPreview; match: FootballMatch }) {
  const hasForm = data.homeForm !== null || data.awayForm !== null;
  const missing = [
    hasForm ? null : "formie drużyn",
    data.headToHead ? null : "bezpośrednich spotkaniach",
    data.absences ? null : "nieobecnościach",
  ].filter((topic) => topic !== null);

  return (
    <>
      {hasForm && (
        <section className="preview-block">
          <h4 className="match-panel-title">
            <ChartNoAxesColumn aria-hidden="true" size={18} />
            Forma w rozgrywkach
          </h4>
          <div className="preview-team-grid">
            <TeamFormCard team={match.homeTeam} form={data.homeForm} side={PreviewSide.Home} />
            <TeamFormCard team={match.awayTeam} form={data.awayForm} side={PreviewSide.Away} />
          </div>
        </section>
      )}
      {data.headToHead && <HeadToHead data={data.headToHead} />}
      {data.absences && <Absences data={data.absences} match={match} />}
      {missing.length > 0 && (
        <p className="match-panel-message">Brak danych o {missingTopics.format(missing)}.</p>
      )}
    </>
  );
}

export function MatchPreviewPanel({ match }: { match: FootballMatch }) {
  const heading = useId();
  const panel = useRef<HTMLElement>(null);
  const { state, reload } = useMatchDetail(match.id, fetchMatchPreview, match.kickoffAt);
  const data = state.status === MatchDetailStatus.Ready ? state.data : null;
  const hasContent = Boolean(
    data && (data.homeForm || data.awayForm || data.headToHead || data.absences),
  );

  function retry() {
    panel.current?.focus({ preventScroll: true });
    reload();
  }

  return (
    <section
      className="match-preview"
      aria-labelledby={heading}
      data-preview-empty={(state.status !== MatchDetailStatus.Loading && !hasContent) || undefined}
      tabIndex={-1}
      ref={panel}
    >
      <h3 id={heading}>Przed meczem</h3>
      {state.status === MatchDetailStatus.Loading && (
        <p className="match-panel-message" role="status">
          Wczytuję zapowiedź…
        </p>
      )}
      {(state.status === MatchDetailStatus.Unavailable || (data && !hasContent)) && (
        <p className="match-panel-message">Dane zapowiedzi są jeszcze niedostępne.</p>
      )}
      {state.status === MatchDetailStatus.Error && (
        <MatchDetailError message="Nie udało się wczytać zapowiedzi." retry={retry} />
      )}
      {data && hasContent && <PreviewContent data={data} match={match} />}
    </section>
  );
}
