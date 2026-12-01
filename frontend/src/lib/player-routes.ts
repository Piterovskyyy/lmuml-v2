export enum AppPage {
  Home = "start",
  Predictions = "typy",
  PlayerPredictions = "typy-graczy",
  Competitions = "mecze",
  Ranking = "ranking",
  Statistics = "statystyki",
  Account = "konto",
}

export enum CompetitionView {
  Overview = "overview",
  Fixtures = "fixtures",
  Standings = "standings",
  Bracket = "bracket",
}

export const COMPETITION_HREFS = {
  [CompetitionView.Overview]: "#rozgrywki",
  [CompetitionView.Fixtures]: "#mecze",
  [CompetitionView.Standings]: "#tabela",
  [CompetitionView.Bracket]: "#drabinka",
} as const satisfies Record<CompetitionView, `#${string}`>;

export const PLAYER_PAGES = {
  [AppPage.Home]: { href: "#start", label: "Start" },
  [AppPage.Predictions]: { href: "#typy", label: "Moje typy" },
  [AppPage.PlayerPredictions]: { href: "#typy-graczy", label: "Typy graczy" },
  [AppPage.Competitions]: { href: COMPETITION_HREFS[CompetitionView.Overview], label: "Rozgrywki" },
  [AppPage.Ranking]: { href: "#ranking", label: "Ranking" },
  [AppPage.Statistics]: { href: "#statystyki", label: "Statystyki" },
  [AppPage.Account]: { href: "#konto", label: "Konto" },
} as const satisfies Record<AppPage, { href: `#${string}`; label: string }>;

function hashRoute(hash: string): string {
  return hash.split("?", 1)[0];
}

export function readCompetitionView(hash: string): CompetitionView | undefined {
  const route = hashRoute(hash);
  if (route === "#o-wynikach") return CompetitionView.Fixtures;
  return Object.values(CompetitionView).find((view) => COMPETITION_HREFS[view] === route);
}

export function hasDemoMode(search: string): boolean {
  return new URLSearchParams(search).get("demo") === "1";
}

export function readPlayerPage(hash: string, search: string): AppPage {
  if (readCompetitionView(hash)) return AppPage.Competitions;

  return (
    Object.values(AppPage).find((page) => PLAYER_PAGES[page].href === hashRoute(hash)) ??
    (hash === "" && hasDemoMode(search) ? AppPage.Predictions : AppPage.Home)
  );
}

type RoundPage = AppPage.Predictions | AppPage.Ranking;
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function readPlayerRouteId(
  hash: string,
  route: `#${string}`,
  name: "round" | "through" | "match",
): string | null | undefined {
  if (hashRoute(hash) !== route) return undefined;
  const query = hash.indexOf("?");
  if (query === -1) return undefined;
  const ids = new URLSearchParams(hash.slice(query + 1)).getAll(name);
  if (!ids.length) return undefined;
  return ids.length === 1 && guid.test(ids[0]) ? ids[0].toLowerCase() : null;
}

export function roundHash(page: RoundPage, roundId?: string, cumulative = false): `#${string}` {
  const route = PLAYER_PAGES[page].href;
  return roundId
    ? `${route}?${cumulative ? "through" : "round"}=${encodeURIComponent(roundId)}`
    : route;
}

function seasonHref(seasonCode: string, hash: `#${string}`): string {
  return `/?${new URLSearchParams({ season: seasonCode })}${hash}`;
}

export function roundHref(
  page: RoundPage,
  seasonCode: string,
  roundId: string,
  cumulative = false,
): string {
  return seasonHref(seasonCode, roundHash(page, roundId, cumulative));
}

export function matchHash(matchId: string): `#${string}` {
  return `${COMPETITION_HREFS[CompetitionView.Fixtures]}?match=${encodeURIComponent(matchId)}`;
}

export function matchHref(seasonCode: string, matchId: string): string {
  return seasonHref(seasonCode, matchHash(matchId));
}

export function predictionSignInHref(roundId?: string): `#${string}` {
  const route = PLAYER_PAGES[AppPage.Account].href;
  return roundId ? `${route}?round=${encodeURIComponent(roundId)}` : route;
}

export function readPredictionReturnHash(hash: string): `#${string}` | undefined {
  if (new URLSearchParams(hash.split("?")[1]).has("reset")) return undefined;
  const roundId = readPlayerRouteId(hash, PLAYER_PAGES[AppPage.Account].href, "round");
  return roundId ? roundHash(AppPage.Predictions, roundId) : undefined;
}

export type RankingPageRoute = AppPage.Ranking | AppPage.PlayerPredictions | AppPage.Statistics;

export function isRankingPage(page: AppPage): page is RankingPageRoute {
  return (
    page === AppPage.Ranking || page === AppPage.PlayerPredictions || page === AppPage.Statistics
  );
}
