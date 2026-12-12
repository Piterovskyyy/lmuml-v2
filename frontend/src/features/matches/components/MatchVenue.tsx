import { ChevronDown, MapPin } from "lucide-react";
import { useState } from "react";
import { fetchMatchVenue } from "../api/stadium";
import { MatchDetailStatus, useMatchDetail } from "../api/use-match-detail";
import { MatchDetailError } from "./MatchDetailFeedback";
import { StadiumCard } from "./StadiumCard";

function MatchVenueDetails({ matchId }: { matchId: string }) {
  const { state, reload } = useMatchDetail(matchId, fetchMatchVenue);

  switch (state.status) {
    case MatchDetailStatus.Loading:
      return (
        <p className="match-panel-message" role="status">
          Pobieram dane stadionu…
        </p>
      );
    case MatchDetailStatus.Ready:
      return <StadiumCard stadium={state.data} />;
    case MatchDetailStatus.Unavailable:
      return <p className="match-panel-message">Brak danych o stadionie tego meczu.</p>;
    case MatchDetailStatus.Error:
      return <MatchDetailError message="Nie udało się pobrać danych stadionu." retry={reload} />;
  }
}

export function MatchVenue({ matchId }: { matchId: string }) {
  const [requested, setRequested] = useState(false);

  return (
    <details
      className="match-venue"
      onToggle={(event) => {
        if (event.currentTarget.open) setRequested(true);
      }}
    >
      <summary>
        <MapPin aria-hidden="true" size={16} />
        Stadion
        <ChevronDown aria-hidden="true" size={15} />
      </summary>
      {requested && <MatchVenueDetails matchId={matchId} />}
    </details>
  );
}
