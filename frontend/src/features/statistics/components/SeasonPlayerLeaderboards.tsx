import { useState } from "react";
import { Tabs } from "radix-ui";
import { PlayerPhoto } from "@/components/football/PlayerPhoto";
import { TeamCrest } from "@/components/football/TeamCrest";
import { DISPLAY_TIME_ZONE } from "@/features/matches/model/match-presentation";
import { PlayerLeaderboardCategory, type PlayerLeaderboards } from "../api/player-leaderboards";
import "./segmented-control.css";
import "./season-player-leaderboards.css";

type Leaderboard = PlayerLeaderboards["categories"][number];
type LeaderboardPlayer = Leaderboard["rows"][number];

const categories = Object.values(PlayerLeaderboardCategory);
const categoryLabels: Record<PlayerLeaderboardCategory, { tab: string; value: string }> = {
  [PlayerLeaderboardCategory.Goals]: { tab: "Strzelcy", value: "Bramki" },
  [PlayerLeaderboardCategory.Assists]: { tab: "Asysty", value: "Asysty" },
  [PlayerLeaderboardCategory.YellowCards]: { tab: "Żółte kartki", value: "Kartki" },
  [PlayerLeaderboardCategory.RedCards]: { tab: "Czerwone kartki", value: "Kartki" },
};
export const seasonLeaderboardsCopy = {
  title: "Klasyfikacje piłkarzy",
  league: "Faza ligowa",
  rounds: "Pełne kolejki",
  sample:
    "Miejsca 1–20 według raportów meczowych. Liczymy występy z podanym czasem gry. Przy remisie piłkarze dzielą miejsce.",
  loading: "Wczytuję klasyfikacje piłkarzy…",
  loadError: "Nie udało się wczytać klasyfikacji piłkarzy.",
  refreshError: "Nie udało się odświeżyć klasyfikacji piłkarzy. Pokazujemy poprzednie dane.",
  emptySeason: "Brak zapisanych klasyfikacji piłkarzy w tym sezonie.",
  partial: "Nie udało się wyświetlić części klasyfikacji piłkarzy.",
  tabs: "Kategorie klasyfikacji piłkarzy",
  rank: "Miejsce",
  player: "Piłkarz",
  appearances: "Mecze",
  minutes: "Minuty",
  unavailable: "Klasyfikacja w tej kategorii jest niedostępna.",
  noResults: "Brak wyników w tej kategorii.",
  capturedAt: "Pobrano",
  missingValue: "Brak danych",
};
const copy = seasonLeaderboardsCopy;
const numberFormat = new Intl.NumberFormat("pl-PL");
const capturedAtFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: DISPLAY_TIME_ZONE,
});

function PlayerCell({ player }: { player: LeaderboardPlayer }) {
  return (
    <div className="season-leaderboard-player">
      <PlayerPhoto url={player.playerPhotoUrl} className="season-leaderboard-photo" />
      <div>
        <span className="season-leaderboard-name">{player.playerName}</span>
        <span className="season-leaderboard-club">
          <TeamCrest
            name={player.teamName}
            logoUrl={player.teamLogoUrl}
            className="season-leaderboard-crest"
          />
          {player.teamName}
        </span>
      </div>
    </div>
  );
}

function OptionalValue({ value }: { value: number | null }) {
  return value === null ? (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{copy.missingValue}</span>
    </>
  ) : (
    numberFormat.format(value)
  );
}

function LeaderboardTable({ leaderboard }: { leaderboard: Leaderboard }) {
  const labels = categoryLabels[leaderboard.category];
  return (
    <table className="ranking-table season-leaderboard-table" aria-label={labels.tab}>
      <thead>
        <tr>
          <th scope="col">
            <span aria-hidden="true">#</span>
            <span className="sr-only">{copy.rank}</span>
          </th>
          <th scope="col">{copy.player}</th>
          <th scope="col" className="ranking-table-detail">
            {copy.appearances}
          </th>
          <th scope="col" className="ranking-table-detail">
            {copy.minutes}
          </th>
          <th scope="col">{labels.value}</th>
        </tr>
      </thead>
      <tbody>
        {leaderboard.rows.map((player) => (
          <tr key={player.playerId} data-leader={player.rank === 1}>
            <td>
              <span className="ranking-position" data-leader={player.rank === 1}>
                {numberFormat.format(player.rank)}
              </span>
            </td>
            <th scope="row" aria-label={`${player.playerName}, ${player.teamName}`}>
              <PlayerCell player={player} />
            </th>
            <td className="ranking-table-detail">
              <OptionalValue value={player.appearances} />
            </td>
            <td className="ranking-table-detail">
              <OptionalValue value={player.minutes} />
            </td>
            <td className="ranking-table-primary">{numberFormat.format(player.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SeasonPlayerLeaderboards({ data }: { data: PlayerLeaderboards }) {
  const [selectedCategory, setSelectedCategory] = useState<string>();
  if (data.categories.length === 0) {
    return (
      <p className="statistics-message">
        {data.unavailableCategories ? copy.loadError : copy.emptySeason}
      </p>
    );
  }

  const leaderboardsByCategory = new Map(data.categories.map((table) => [table.category, table]));
  const category =
    selectedCategory ??
    categories.find((candidate) => leaderboardsByCategory.has(candidate)) ??
    PlayerLeaderboardCategory.Goals;

  return (
    <Tabs.Root value={category} onValueChange={setSelectedCategory} activationMode="manual">
      {data.unavailableCategories && <p role="status">{copy.partial}</p>}
      {data.leagueRounds && data.leagueRounds.length > 0 && (
        <div className="season-leaderboard-scope">
          <strong>
            {copy.league} · {copy.rounds} {data.leagueRounds.join(", ")}
          </strong>
          <span>{copy.sample}</span>
        </div>
      )}
      <Tabs.List className="segmented-control" aria-label={copy.tabs}>
        {categories.map((option) => (
          <Tabs.Trigger key={option} value={option}>
            {categoryLabels[option].tab}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {categories.map((option) => {
        const leaderboard = leaderboardsByCategory.get(option);
        return (
          <Tabs.Content key={option} value={option} className="season-leaderboard-content">
            {leaderboard ? (
              <>
                {leaderboard.rows.length === 0 ? (
                  <p className="statistics-message">{copy.noResults}</p>
                ) : (
                  <LeaderboardTable leaderboard={leaderboard} />
                )}
                <p className="season-leaderboard-date">
                  {copy.capturedAt}{" "}
                  <time dateTime={leaderboard.capturedAt}>
                    {capturedAtFormat.format(new Date(leaderboard.capturedAt))}
                  </time>
                </p>
              </>
            ) : (
              <p className="statistics-message">{copy.unavailable}</p>
            )}
          </Tabs.Content>
        );
      })}
    </Tabs.Root>
  );
}
