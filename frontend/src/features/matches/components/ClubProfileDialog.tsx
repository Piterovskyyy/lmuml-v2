import { ChevronRight, ClipboardList, Shield, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { TeamCrest } from "@/components/football/TeamCrest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { focusPageOnClose, useDialogHistory } from "@/lib/use-dialog-history";
import { fetchClubProfile, type ClubProfileResponse } from "../api/club-profile";
import type { PlayerCareer } from "../api/player-career";
import type { LeagueTableModel } from "../model/league-table";
import { ClubPlayersPanel } from "./ClubPlayersPanel";
import { ClubSeasonCoaches } from "./ClubSeasonCoaches";
import { MatchDetailCaptureTime, MatchDetailError } from "./MatchDetailFeedback";
import { RecentTeamMatchList } from "./RecentTeamMatchList";
import { StadiumCard } from "./StadiumCard";
import "./club-profile-dialog.css";

type LeagueRow = LeagueTableModel["rows"][number];
type ClubProfile = NonNullable<ClubProfileResponse["profile"]>;

enum ClubProfileTab {
  Summary = "summary",
  Players = "players",
  Coaches = "coaches",
}

function ClubProfileFacts({ profile }: { profile: ClubProfile }) {
  const facts = [
    { label: "Kraj", value: profile.country },
    { label: "Rok założenia", value: profile.founded },
    { label: "Skrót nazwy", value: profile.code },
  ].filter(({ value }) => value !== null);

  return (
    <section className="club-profile-block">
      <h3>O drużynie</h3>
      {facts.length > 0 && (
        <dl className="club-profile-facts">
          {facts.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {profile.stadium && <StadiumCard stadium={profile.stadium} showLabel />}
      <MatchDetailCaptureTime capturedAt={profile.capturedAt} />
    </section>
  );
}

function ClubProfileOverview({ data }: { data: ClubProfileResponse }) {
  return (
    <>
      {data.profile ? (
        <ClubProfileFacts profile={data.profile} />
      ) : (
        <p className="club-profile-message">Brak danych o klubie i stadionie dla tego sezonu.</p>
      )}
      {data.recentMatches.length > 0 && (
        <section className="club-profile-block">
          <h3>Ostatnie mecze</h3>
          <p className="club-profile-message">Wyniki z perspektywy drużyny.</p>
          <RecentTeamMatchList matches={data.recentMatches} />
          {data.recentMatchesCapturedAt && (
            <MatchDetailCaptureTime capturedAt={data.recentMatchesCapturedAt} />
          )}
        </section>
      )}
    </>
  );
}

function ClubProfileTabs({
  row,
  seasonCode,
  competitionLabel,
  open,
}: {
  row: LeagueRow;
  seasonCode: string;
  competitionLabel: string;
  open: boolean;
}) {
  const { team, position, points, played, goalsFor, goalsAgainst } = row;
  const [attempt, setAttempt] = useState(0);
  const [snapshot, setSnapshot] = useState<{ attempt: number; data: ClubProfileResponse | null }>();
  const careers = useRef(new Map<number, PlayerCareer>());

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const finish = (data: ClubProfileResponse | null) => {
      if (!controller.signal.aborted) setSnapshot({ attempt, data });
    };

    fetchClubProfile(seasonCode, team.id, controller.signal).then(finish, () => finish(null));
    return () => controller.abort();
  }, [attempt, open, seasonCode, team.id]);

  const data = snapshot?.attempt === attempt ? snapshot.data : undefined;
  const feedback =
    data === undefined ? (
      <p className="club-profile-message" role="status">
        Pobieram dane drużyny…
      </p>
    ) : (
      <MatchDetailError
        message="Nie udało się pobrać danych drużyny."
        retry={() => setAttempt((previous) => previous + 1)}
      />
    );

  return (
    <Tabs.Root
      className="club-profile-sections"
      defaultValue={ClubProfileTab.Summary}
      activationMode="manual"
    >
      <div className="club-profile-navigation">
        <Tabs.List className="club-profile-tabs" aria-label="Sekcje profilu drużyny">
          <Tabs.Trigger value={ClubProfileTab.Summary}>
            <Shield size={16} aria-hidden="true" /> Przegląd
          </Tabs.Trigger>
          <Tabs.Trigger value={ClubProfileTab.Players}>
            <Users size={16} aria-hidden="true" /> Zawodnicy
          </Tabs.Trigger>
          <Tabs.Trigger value={ClubProfileTab.Coaches}>
            <ClipboardList size={16} aria-hidden="true" /> Trenerzy
          </Tabs.Trigger>
        </Tabs.List>
      </div>
      <Tabs.Content value={ClubProfileTab.Summary} className="club-profile-scroll">
        <section className="club-profile-block">
          <h3>Faza ligowa</h3>
          <dl className="club-profile-summary">
            <div>
              <dt>Miejsce</dt>
              <dd>{position}</dd>
            </div>
            <div>
              <dt>Punkty</dt>
              <dd>{points}</dd>
            </div>
            <div>
              <dt>Mecze</dt>
              <dd>{played}</dd>
            </div>
            <div>
              <dt>Bramki</dt>
              <dd>
                {goalsFor}:{goalsAgainst}
              </dd>
            </div>
          </dl>
        </section>
        {data ? <ClubProfileOverview data={data} /> : feedback}
      </Tabs.Content>
      <Tabs.Content value={ClubProfileTab.Players} className="club-profile-scroll">
        {data ? (
          <ClubPlayersPanel
            data={data}
            competitionLabel={competitionLabel}
            seasonCode={seasonCode}
            teamId={team.id}
            careers={careers}
          />
        ) : (
          feedback
        )}
      </Tabs.Content>
      <Tabs.Content value={ClubProfileTab.Coaches} className="club-profile-scroll">
        {data ? (
          <ClubSeasonCoaches coaches={data.coaches} competitionLabel={competitionLabel} />
        ) : (
          feedback
        )}
      </Tabs.Content>
    </Tabs.Root>
  );
}

export function ClubProfileDialog({
  row,
  seasonCode,
  competitionLabel,
}: {
  row: LeagueRow;
  seasonCode: string;
  competitionLabel: string;
}) {
  const { open, changeOpen, openedAt } = useDialogHistory();
  const { team } = row;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <button type="button" className="club-profile-trigger" aria-label={`Profil: ${team.name}`}>
          <span>{team.name}</span>
          <ChevronRight aria-hidden="true" size={14} />
        </button>
      </DialogTrigger>
      <DialogContent
        className="club-profile-dialog"
        onCloseAutoFocus={(event) => {
          if (openedAt.current !== window.location.hash) focusPageOnClose(event);
        }}
      >
        <DialogHeader className="club-profile-header">
          <TeamCrest name={team.name} logoUrl={team.logoUrl} />
          <div>
            <DialogTitle>{team.name}</DialogTitle>
            <DialogDescription className="sr-only">Profil drużyny</DialogDescription>
          </div>
        </DialogHeader>
        <ClubProfileTabs
          key={`${seasonCode}/${team.id}`}
          row={row}
          seasonCode={seasonCode}
          competitionLabel={competitionLabel}
          open={open}
        />
      </DialogContent>
    </Dialog>
  );
}
