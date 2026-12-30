import { FinishType, MatchState } from "../model/match-status";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { domAnimation, LazyMotion } from "motion/react";
import { seasonSchedule } from "@/test/season-schedule";
import { MatchPlayerPosition } from "../model/match-player-position";
import { FormResult, type FootballMatch, type SeasonMatchesResponse } from "../api/season-matches";
import { TournamentStage } from "../model/competition-stage";
import { buildKnockoutBracket } from "../model/knockout-bracket";
import { KnockoutBracket } from "./KnockoutBracket";
import { MatchRow } from "./MatchRow";
import { MatchBrowser, MatchesPage } from "./MatchesPage";

function fixture(index: number, overrides: Partial<FootballMatch> = {}): FootballMatch {
  const suffix = String(index).padStart(12, "0");
  return {
    id: `30000000-0000-4000-8000-${suffix}`,
    tournamentRound: "League Stage - 1",
    kickoffAt: "2026-10-25T00:30:00Z",
    status: {
      state: MatchState.Finished,
      finishType: FinishType.RegulationTime,
      elapsedMinutes: 90,
      extraMinutes: null,
    },
    homeTeam: {
      id: `10000000-0000-4000-8000-${suffix}`,
      name: `FC Północ ${index}`,
      logoUrl: null,
    },
    awayTeam: { id: `20000000-0000-4000-8000-${suffix}`, name: `Goście ${index}`, logoUrl: null },
    scores: {
      total: { home: 0, away: 0 },
      halfTime: { home: 0, away: 0 },
      regulationTime: { home: 0, away: 0 },
      extraTime: { home: null, away: null },
      penalties: { home: null, away: null },
    },
    homeWinner: null,
    awayWinner: null,
    ...overrides,
  };
}

function season(matches: FootballMatch[]): SeasonMatchesResponse {
  return {
    season: {
      id: "40000000-0000-4000-8000-000000000001",
      code: "demo-2026",
      name: "Sezon demonstracyjny",
      startYear: 2026,
    },
    competition: {
      id: "50000000-0000-4000-8000-000000000001",
      code: "demo-cup",
      name: "Puchar demonstracyjny",
      logoUrl: null,
    },
    matches,
  };
}

function matchWithState(index: number, state: MatchState): FootballMatch {
  return fixture(index, {
    status: { state, finishType: null, elapsedMinutes: null, extraMinutes: null },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("opens a shared match outside the visible page and closes onto the match list", async () => {
  const data = season(Array.from({ length: 28 }, (_, index) => fixture(index + 1)));
  const target = data.matches[27];
  const href = `/?season=${data.season.code}#mecze?match=${target.id}`;
  window.history.replaceState(null, "", href);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      path === `/api/v1/seasons/${data.season.code}/matches`
        ? Response.json(data)
        : new Response(null, { status: 404 }),
    ),
  );

  render(
    <LazyMotion features={domAnimation}>
      <MatchesPage seasonCode={data.season.code} />
    </LazyMotion>,
  );

  const modal = await screen.findByRole("dialog", { name: "FC Północ 28 — Goście 28" });
  fireEvent.click(await within(modal).findByRole("button", { name: "Kopiuj link do meczu" }));
  expect(await within(modal).findByRole("textbox", { name: "Skopiuj link ręcznie" })).toHaveValue(
    new URL(href, window.location.origin).href,
  );
  fireEvent.click(within(modal).getByRole("button", { name: "Zamknij" }));
  await waitFor(() => expect(modal).not.toBeInTheDocument());
  expect(window.location.hash).toBe("#mecze");
  await waitFor(() => expect(screen.getByRole("heading", { name: /Mecze sezonu/ })).toHaveFocus());
  expect(
    screen.queryByRole("article", { name: "FC Północ 28 — Goście 28" }),
  ).not.toBeInTheDocument();
});

it.each([
  ["2027-01-28T09:00:00Z", TournamentStage.League, /trwa\. Terminów następnych meczów jeszcze nie/],
  ["2027-01-30T09:00:00Z", TournamentStage.KnockoutPlayOff, /trwa\. Następne mecze 16 lutego/],
  ["2027-06-06T09:00:00Z", TournamentStage.Final, /archiwum/],
  // An old import can lack the final. Nothing of that season is left to wait for.
  ["2027-09-01T09:00:00Z", TournamentStage.SemiFinal, /archiwum/],
])(
  "calls the season over only after the final or a long silence (%s)",
  async (now, drawnUntil, notice) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    const data = season(seasonSchedule(now, drawnUntil));
    vi.stubGlobal("fetch", async () => Response.json(data));

    render(<MatchesPage seasonCode={data.season.code} />);

    expect(await screen.findByText(/^Sezon 2026\/27/)).toBeVisible();
    expect(screen.getByText(/^Sezon 2026\/27/).parentElement).toHaveTextContent(notice);
    expect(screen.queryAllByText("Zakończony sezon")).toHaveLength(
      notice.source === "archiwum" ? 1 : 0,
    );
  },
);

it("loads a club profile only after opening it and keeps the table available on failure", async () => {
  const match = fixture(1);
  const data = season([match]);
  const profilePath = `/api/v1/seasons/${data.season.code}/teams/${match.homeTeam.id}/profile`;
  const capturedAt = "2026-10-25T18:00:00Z";
  let profileAttempts = 0;
  const request = vi.fn(async (path: string) => {
    if (path === `/api/v1/seasons/${data.season.code}/matches`) return Response.json(data);
    if (path !== profilePath) return new Response(null, { status: 404 });
    if (++profileAttempts === 1) return new Response(null, { status: 503 });
    return Response.json({
      seasonCode: data.season.code,
      team: match.homeTeam,
      profile: {
        country: "Polska",
        code: null,
        founded: 1905,
        stadium: { name: "Stadion Północny", city: "Gdańsk", capacity: 40200, imageUrl: null },
        capturedAt,
      },
      recentMatches: [
        {
          fixtureId: 7,
          opponentName: "Klub Zachód",
          opponentLogoUrl: null,
          competition: "Liga krajowa",
          kickoffAt: "2026-10-18T18:00:00Z",
          goalsFor: 2,
          goalsAgainst: 1,
          result: FormResult.Win,
          penaltyGoalsFor: null,
          penaltyGoalsAgainst: null,
        },
      ],
      recentMatchesCapturedAt: capturedAt,
    });
  });
  window.history.replaceState(null, "", "/#tabela");
  vi.stubGlobal("fetch", request);

  render(
    <LazyMotion features={domAnimation}>
      <MatchesPage seasonCode={data.season.code} />
    </LazyMotion>,
  );

  const trigger = await screen.findByRole("button", { name: "Profil: FC Północ 1" });
  expect(profileAttempts).toBe(0);
  fireEvent.click(trigger);

  const modal = within(await screen.findByRole("dialog", { name: "FC Północ 1" }));
  expect(modal.getByRole("heading", { name: "Faza ligowa" })).toBeVisible();
  expect(await modal.findByText("Nie udało się pobrać danych drużyny.")).toBeVisible();
  fireEvent.click(modal.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await modal.findByText("Stadion Północny")).toBeVisible();
  expect(modal.getByText("Polska")).toBeVisible();
  expect(modal.getByText("1905")).toBeVisible();
  expect(modal.getByText("Klub Zachód")).toBeVisible();
  expect(modal.getByText(/Liga krajowa/)).toBeVisible();
  expect(modal.queryByText("Skrót nazwy")).not.toBeInTheDocument();

  fireEvent.keyDown(modal.getByRole("tab", { name: "Zawodnicy" }), { key: "Enter" });
  expect(
    modal.getByText("Brak zapisanych występów dla tej drużyny w wybranym sezonie."),
  ).toBeVisible();
  fireEvent.keyDown(modal.getByRole("tab", { name: "Trenerzy" }), { key: "Enter" });
  expect(
    modal.getByText("Brak zapisanych trenerów dla tej drużyny w wybranym sezonie."),
  ).toBeVisible();

  fireEvent.keyDown(modal.getByRole("button", { name: "Zamknij" }), { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  await waitFor(() => expect(window.history.state?.dialogs).toBeUndefined());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(profileAttempts).toBe(2);
});

it.each([true, false])(
  "loads a player's career on demand (profile and extra history present: %s)",
  async (hasProfile) => {
    const match = fixture(1);
    const data = season([match]);
    const profilePath = `/api/v1/seasons/${data.season.code}/teams/${match.homeTeam.id}/profile`;
    const careerPath = `/api/v1/seasons/${data.season.code}/teams/${match.homeTeam.id}/players/33/career`;
    const capturedAt = "2026-10-25T18:00:00Z";
    const former = { id: 8, name: "Klub Zachód", logoUrl: null };
    const current = { id: 9, name: match.homeTeam.name, logoUrl: null };
    let careerAttempts = 0;
    const request = vi.fn(async (path: string) => {
      if (path === `/api/v1/seasons/${data.season.code}/matches`) return Response.json(data);
      if (path === careerPath) {
        if (++careerAttempts === 1) return new Response(null, { status: 503 });
        return Response.json({
          playerId: 33,
          profile: hasProfile
            ? {
                firstName: "Paweł",
                lastName: "Polak-Kowalski",
                birthDate: "1998-12-20",
                birthPlace: "Gdańsk",
                birthCountry: "Polska",
                heightCm: 178,
                weightKg: null,
                capturedAt,
              }
            : undefined,
          trophies: hasProfile
            ? {
                capturedAt,
                items: [
                  { competition: "Liga Europy", country: null, season: "2025/2026" },
                  { competition: "Liga krajowa", country: "Polska", season: "2024/2025" },
                  { competition: "Puchar krajowy", country: "Polska", season: "2024/2025" },
                  { competition: "Superpuchar", country: "Polska", season: "2023" },
                  { competition: "Puchar juniorów", country: "Polska", season: "2016/2017" },
                ],
              }
            : undefined,
          absences: hasProfile
            ? {
                capturedAt,
                items: [
                  { reason: "Ankle Injury", startDate: "2025-03-05", endDate: null },
                  { reason: "Suspension", startDate: "2024-12-01", endDate: "2024-12-08" },
                  { reason: "Illness", startDate: "2024-11-03", endDate: "2024-11-03" },
                  { reason: "Unknown", startDate: "2024-10-19", endDate: "2024-10-24" },
                  { reason: "Head injury", startDate: "2024-09-20", endDate: "2024-09-28" },
                ],
              }
            : undefined,
          teams: {
            capturedAt,
            items: [
              { ...former, seasons: [2021, 2019, 2017, 2018] },
              { ...current, seasons: [] },
            ],
          },
          transfers: {
            capturedAt,
            items: [
              { date: "2024-07-01", type: "Free", from: former, to: current },
              { date: "2022-03-01", type: "Loan", from: null, to: former },
            ],
          },
        });
      }
      if (path !== profilePath) return new Response(null, { status: 404 });
      return Response.json({
        seasonCode: data.season.code,
        team: match.homeTeam,
        profile: null,
        recentMatches: [],
        recentMatchesCapturedAt: null,
        squad: hasProfile
          ? {
              capturedAt,
              items: [
                {
                  id: 33,
                  name: "Paweł Polak",
                  photoUrl: null,
                  position: MatchPlayerPosition.Forward,
                  number: 9,
                  age: 27,
                },
                {
                  id: 71,
                  name: "Antoni Nowak",
                  photoUrl: "https://media.api-sports.io/football/players/71.png",
                  position: MatchPlayerPosition.Goalkeeper,
                  number: 31,
                  age: 17,
                },
              ],
            }
          : undefined,
        players: {
          capturedAt,
          items: [
            {
              id: 33,
              name: "Paweł Polak",
              photoUrl: null,
              nationality: "Polska",
              position: MatchPlayerPosition.Forward,
              appearances: 6,
              starts: 3,
              minutes: 344,
              goals: 0,
              assists: 2,
              yellowCards: 1,
              redCards: 0,
              averageRating: null,
            },
          ],
        },
      });
    });
    window.history.replaceState(null, "", "/#tabela");
    vi.stubGlobal("fetch", request);

    render(
      <LazyMotion features={domAnimation}>
        <MatchesPage seasonCode={data.season.code} />
      </LazyMotion>,
    );
    const trigger = await screen.findByRole("button", { name: "Profil: FC Północ 1" });
    expect(request.mock.calls.some(([path]) => path === profilePath)).toBe(false);
    fireEvent.click(trigger);
    const modal = within(await screen.findByRole("dialog", { name: "FC Północ 1" }));
    const summaryTab = modal.getByRole("tab", { name: "Przegląd" });
    const playersTab = modal.getByRole("tab", { name: "Zawodnicy" });
    expect(summaryTab).toHaveAttribute("aria-selected", "true");
    summaryTab.focus();
    fireEvent.keyDown(summaryTab, { key: "ArrowRight" });
    await waitFor(() => expect(playersTab).toHaveFocus());
    expect(playersTab).toHaveAttribute("aria-selected", "false");
    fireEvent.keyDown(playersTab, { key: "Enter" });
    const playerPanel = within(modal.getByRole("tabpanel", { name: "Zawodnicy" }));
    expect(await playerPanel.findByText("Puchar demonstracyjny · 2026/27")).toBeVisible();
    expect(playerPanel.getByText("Napastnik")).toBeVisible();
    expect(playerPanel.getByText("Gole", { exact: false })).toHaveTextContent("0");

    const player = playerPanel.getByText("Paweł Polak").closest("summary");
    expect(player).not.toBeNull();
    fireEvent.click(player!);
    expect(playerPanel.getByText("344")).toBeVisible();
    expect(playerPanel.getByText("brak danych")).toBeInTheDocument();
    const careerButton = playerPanel.getByRole("button", { name: "Kariera: Paweł Polak" });
    expect(careerButton).toBeVisible();
    expect(careerAttempts).toBe(0);

    fireEvent.click(careerButton);
    expect(careerButton).toHaveAttribute("aria-expanded", "true");
    expect(await playerPanel.findByText("Nie udało się pobrać historii kariery.")).toBeVisible();
    fireEvent.click(playerPanel.getByRole("button", { name: "Spróbuj ponownie" }));
    expect(await playerPanel.findByText("2017–2019, 2021")).toBeVisible();
    expect(playerPanel.getByRole("heading", { name: "Cała kariera" })).toBeVisible();
    expect(playerPanel.getByText("Brak danych o sezonach")).toBeVisible();
    expect(playerPanel.getByRole("heading", { name: "Drużyny i reprezentacje" })).toBeVisible();
    expect(playerPanel.getByRole("heading", { name: "Transfery" })).toBeVisible();
    if (hasProfile) {
      const profile = within(playerPanel.getByRole("region", { name: "O zawodniku" }));
      expect(profile.getByText("Paweł Polak-Kowalski")).toBeVisible();
      expect(profile.getByText(/1998/)).toHaveAttribute("datetime", "1998-12-20");
      expect(profile.getByText("Gdańsk, Polska")).toBeVisible();
      expect(profile.getByText("178 cm")).toBeVisible();
      expect(profile.queryByText("Waga")).not.toBeInTheDocument();

      const trophies = within(playerPanel.getByRole("region", { name: "Trofea w karierze" }));
      expect(trophies.getByText("Liga Europy").closest("li")).toHaveTextContent("2025/2026");
      expect(trophies.getByText("Puchar juniorów")).not.toBeVisible();
      fireEvent.click(trophies.getByText("Pozostałe trofea (1)"));
      expect(trophies.getByText("Puchar juniorów")).toBeVisible();

      const absences = within(playerPanel.getByRole("region", { name: "Historia nieobecności" }));
      const ankleInjury = absences.getByText("Uraz kostki").closest("li");
      expect(ankleInjury).toBeVisible();
      expect(ankleInjury).toHaveTextContent("Brak daty zakończenia");
      expect(ankleInjury?.querySelector("time")).toHaveAttribute("datetime", "2025-03-05");
      const suspensionDates = absences
        .getByText("Zawieszenie")
        .closest("li")
        ?.querySelectorAll("time");
      expect(suspensionDates?.[1]).toHaveAttribute("datetime", "2024-12-08");
      expect(absences.getByText("Przyczyna niepodana")).not.toBeVisible();
      fireEvent.click(absences.getByText("Pozostałe nieobecności (2)"));
      expect(absences.getByText("Przyczyna niepodana")).toBeVisible();
      expect(absences.getByText("Head injury")).toBeVisible();
      expect(careerAttempts).toBe(2);
    } else {
      expect(playerPanel.queryByRole("region", { name: "O zawodniku" })).not.toBeInTheDocument();
      expect(
        playerPanel.queryByRole("region", { name: "Trofea w karierze" }),
      ).not.toBeInTheDocument();
      expect(
        playerPanel.queryByRole("region", { name: "Historia nieobecności" }),
      ).not.toBeInTheDocument();
    }
    const freeTransfer = playerPanel.getByText("Wolny transfer").closest("li");
    expect(freeTransfer?.querySelector("time")).toHaveAttribute("datetime", "2024-07-01");
    expect(freeTransfer).toHaveTextContent(/Klub Zachód.*FC Północ 1/);
    expect(playerPanel.getByText("Wypożyczenie").closest("li")).toHaveTextContent("Brak danych");
    fireEvent.click(careerButton);
    expect(careerButton).toHaveAttribute("aria-expanded", "false");
    expect(playerPanel.queryByRole("heading", { name: "Transfery" })).not.toBeInTheDocument();
    fireEvent.click(careerButton);
    expect(playerPanel.getByRole("heading", { name: "Transfery" })).toBeVisible();

    fireEvent.keyDown(summaryTab, { key: "Enter" });
    expect(modal.getByRole("heading", { name: "Faza ligowa" })).toBeVisible();
    fireEvent.keyDown(playersTab, { key: "Enter" });
    const returnedPanel = within(modal.getByRole("tabpanel", { name: "Zawodnicy" }));
    fireEvent.click(returnedPanel.getByText("Paweł Polak").closest("summary")!);
    fireEvent.click(returnedPanel.getByRole("button", { name: "Kariera: Paweł Polak" }));
    expect(await returnedPanel.findByText("Wolny transfer")).toBeVisible();
    if (hasProfile) {
      expect(returnedPanel.queryByText("Antoni Nowak")).not.toBeInTheDocument();
      fireEvent.keyDown(returnedPanel.getByRole("tab", { name: "Aktualna kadra" }), {
        key: "Enter",
      });
      const currentRoster = within(returnedPanel.getByRole("tabpanel", { name: "Aktualna kadra" }));
      const debutant = currentRoster.getByText("Antoni Nowak").closest("li");
      expect(debutant).toBeVisible();
      expect(debutant).toHaveTextContent(/Bramkarz.*Nr 31.*Wiek 17/);
      expect(debutant?.querySelector("img")).toHaveAttribute(
        "src",
        "https://media.api-sports.io/football/players/71.png",
      );
      expect(currentRoster.getByText(/Pobrano/).querySelector("time")).toHaveAttribute(
        "datetime",
        capturedAt,
      );
      expect(currentRoster.queryByRole("button", { name: "Kariera: Antoni Nowak" })).toBeNull();
      fireEvent.click(currentRoster.getByText("Paweł Polak").closest("summary")!);
      fireEvent.click(currentRoster.getByRole("button", { name: "Kariera: Paweł Polak" }));
      expect(await currentRoster.findByText("Wolny transfer")).toBeVisible();
      fireEvent.keyDown(returnedPanel.getByRole("tab", { name: "Występy w sezonie" }), {
        key: "Enter",
      });
      expect(returnedPanel.getByText("Gole", { exact: false })).toHaveTextContent("0");
    } else {
      expect(returnedPanel.queryByRole("tab", { name: "Aktualna kadra" })).not.toBeInTheDocument();
    }
    expect(careerAttempts).toBe(2);
    expect(request.mock.calls.filter(([path]) => path === profilePath)).toHaveLength(1);
  },
);

it("shows coach tenures and expands career trophies from the same club profile", async () => {
  const match = fixture(1);
  const data = season([match]);
  const profilePath = `/api/v1/seasons/${data.season.code}/teams/${match.homeTeam.id}/profile`;
  const request = vi.fn(async (path: string) => {
    if (path === `/api/v1/seasons/${data.season.code}/matches`) return Response.json(data);
    if (path !== profilePath) return new Response(null, { status: 404 });
    return Response.json({
      seasonCode: data.season.code,
      team: match.homeTeam,
      profile: null,
      recentMatches: [],
      recentMatchesCapturedAt: null,
      coaches: [
        {
          id: 21,
          name: "Oskar Bielski",
          photoUrl: null,
          nationality: "Polska",
          startedOn: "2025-06-01",
          endedOn: "2026-09-01",
          trophies: {
            capturedAt: "2026-10-25T18:00:00Z",
            items: [
              { competition: "Superpuchar kraju", country: "Polska", season: "2026" },
              { competition: "Liga krajowa", country: "Polska", season: "2025/2026" },
              { competition: "Puchar krajowy", country: "Polska", season: "2025/2026" },
              { competition: "Puchar Europy", country: null, season: "2024/2025" },
              { competition: "Puchar regionu", country: null, season: "2022/2023" },
            ],
          },
        },
        {
          id: 22,
          name: "Marek Kurtyka",
          photoUrl: null,
          nationality: null,
          startedOn: "2026-09-01",
          endedOn: null,
          trophies: null,
        },
      ],
    });
  });
  window.history.replaceState(null, "", "/#tabela");
  vi.stubGlobal("fetch", request);

  render(
    <LazyMotion features={domAnimation}>
      <MatchesPage seasonCode={data.season.code} />
    </LazyMotion>,
  );
  const trigger = await screen.findByRole("button", { name: "Profil: FC Północ 1" });
  expect(request.mock.calls.some(([path]) => path === profilePath)).toBe(false);
  fireEvent.click(trigger);
  const modal = within(await screen.findByRole("dialog", { name: "FC Północ 1" }));
  fireEvent.keyDown(modal.getByRole("tab", { name: "Trenerzy" }), { key: "Enter" });
  const panel = within(modal.getByRole("tabpanel", { name: "Trenerzy" }));
  expect(await panel.findByRole("heading", { name: "Oskar Bielski" })).toBeVisible();
  expect(panel.getByRole("heading", { name: "Marek Kurtyka" })).toBeVisible();
  expect(panel.getByText("06.2025")).toHaveAttribute("datetime", "2025-06-01");
  expect(panel.getAllByRole("heading", { name: "Trofea w karierze" })).toHaveLength(1);
  expect(panel.getByText("Superpuchar kraju")).toBeVisible();
  expect(panel.getByText("Puchar regionu")).not.toBeVisible();

  fireEvent.click(panel.getByText("Pozostałe trofea (1)"));
  expect(panel.getByText("Puchar regionu")).toBeVisible();
  fireEvent.click(panel.getByText("Pozostałe trofea (1)"));
  expect(panel.getByText("Puchar regionu")).not.toBeVisible();
  fireEvent.keyDown(modal.getByRole("tab", { name: "Przegląd" }), { key: "Enter" });
  expect(modal.getByRole("heading", { name: "Faza ligowa" })).toBeVisible();
  expect(request.mock.calls.filter(([path]) => path === profilePath)).toHaveLength(1);
});

describe("MatchBrowser", () => {
  it("shows nearby Warsaw dates before distant fixtures, even before pagination", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-24T22:30:00Z"));
      render(
        <MatchBrowser
          data={season([
            ...Array.from({ length: 30 }, (_, n) =>
              fixture(n + 10, { kickoffAt: "2027-01-11T19:00:00Z" }),
            ),
            fixture(2, { kickoffAt: "2026-10-24T18:00:00Z" }),
            fixture(1, { kickoffAt: "2026-10-25T18:00:00Z" }),
            fixture(3, { kickoffAt: null }),
          ])}
        />,
      );
      const rows = screen.getAllByRole("article");
      expect(rows[0]).toHaveAccessibleName("FC Północ 1 — Goście 1");
      expect(rows[1]).toHaveAccessibleName("FC Północ 2 — Goście 2");
      expect(rows).toHaveLength(24);
    } finally {
      vi.useRealTimers();
    }
  });

  it("searches Polish team names and recovers from no results by clearing all filters", () => {
    render(<MatchBrowser data={season([fixture(1), matchWithState(2, MatchState.Scheduled)])} />);
    const search = screen.getByRole("searchbox", { name: "Szukaj drużyny lub rundy" });

    fireEvent.click(screen.getByRole("button", { name: "Nadchodzące" }));
    fireEvent.change(search, { target: { value: "POLNOC" } });
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByText("1 mecz po filtrowaniu")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "FC Północ 2 — Goście 2" })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "nieistniejąca drużyna" } });
    expect(
      screen.getByRole("heading", { name: "Nie znaleźliśmy takich meczów" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pokaż wszystkie mecze" }));
    expect(search).toHaveValue("");
    expect(screen.getByRole("button", { name: "Wszystkie" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(
      screen.queryByRole("heading", { name: "Nie znaleźliśmy takich meczów" }),
    ).not.toBeInTheDocument();
  });

  it("switches between finished, upcoming, live and all matches without treating unknown states as upcoming", () => {
    render(
      <MatchBrowser
        data={season([
          fixture(1),
          matchWithState(2, MatchState.Scheduled),
          matchWithState(3, MatchState.TimeUnconfirmed),
          matchWithState(4, MatchState.Live),
          matchWithState(5, MatchState.Break),
          matchWithState(6, MatchState.Postponed),
          matchWithState(7, MatchState.Unknown),
        ])}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Zakończone" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByRole("article", { name: "FC Północ 1 — Goście 1" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Nadchodzące" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText("2 mecze po filtrowaniu")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "FC Północ 2 — Goście 2" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "FC Północ 3 — Goście 3" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Na żywo" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByRole("article", { name: "FC Północ 4 — Goście 4" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "FC Północ 5 — Goście 5" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Wszystkie" }));
    expect(screen.getAllByRole("article")).toHaveLength(7);
    expect(screen.getByText("Status nieznany")).toBeInTheDocument();
    expect(screen.getByText("Przełożony")).toBeInTheDocument();
  });

  it("keeps the open match after full time and drops it from the live filter once closed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const browser = (state: MatchState) => (
      <div id="main-content">
        <main tabIndex={-1}>
          <MatchBrowser data={season([matchWithState(1, state)])} />
        </main>
      </div>
    );
    const { container, rerender } = render(browser(MatchState.Live));
    fireEvent.click(screen.getByRole("button", { name: "Na żywo" }));
    fireEvent.click(screen.getByRole("button", { name: "Szczegóły: FC Północ 1 — Goście 1" }));
    const dialog = await screen.findByRole("dialog", { name: "FC Północ 1 — Goście 1" });

    rerender(browser(MatchState.Finished));
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(dialog).toHaveTextContent("Zakończony");

    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(window.history.state?.dialogs).toBeUndefined());
    expect(screen.getByRole("heading", { name: "Teraz nie trwa żaden mecz" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Wyczyść filtry" })).not.toBeInTheDocument();
    await waitFor(() => expect(container.querySelector("main")).toHaveFocus());
  });

  it("keeps the open match when newly finished ones push it off the visible page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    const earlier = Array.from({ length: 30 }, (_, index) =>
      fixture(index + 1, { kickoffAt: "2026-10-20T19:00:00Z" }),
    );
    const evening = (state: MatchState) =>
      Array.from({ length: 9 }, (_, index) => matchWithState(index + 101, state));
    const { rerender } = render(
      <MatchBrowser data={season([...earlier, ...evening(MatchState.Live)])} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Zakończone" }));
    expect(screen.getAllByRole("article")).toHaveLength(24);
    fireEvent.click(screen.getByRole("button", { name: "Szczegóły: FC Północ 21 — Goście 21" }));
    const dialog = await screen.findByRole("dialog", { name: "FC Północ 21 — Goście 21" });

    rerender(<MatchBrowser data={season([...earlier, ...evening(MatchState.Finished)])} />);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(screen.getByText("Wyświetlono 30 z 39 meczów")).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getAllByRole("article")).toHaveLength(24));
    expect(screen.getByText("Wyświetlono 24 z 39 meczów")).toBeInTheDocument();
  });

  it("keeps the open match when its date moves to another day", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    const browser = (kickoffAt: string) => (
      <MatchBrowser
        data={season([
          { ...matchWithState(1, MatchState.Scheduled), kickoffAt },
          { ...matchWithState(2, MatchState.Scheduled), kickoffAt: "2026-10-22T19:00:00Z" },
        ])}
      />
    );
    const { rerender } = render(browser("2026-10-21T19:00:00Z"));
    fireEvent.click(screen.getByRole("button", { name: "Szczegóły: FC Północ 1 — Goście 1" }));
    const dialog = await screen.findByRole("dialog", { name: "FC Północ 1 — Goście 1" });

    rerender(browser("2026-10-22T19:00:00Z"));
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(dialog).toHaveTextContent("22 października 2026");
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: /21 października/ })).not.toBeInTheDocument(),
    );
  });

  it("reveals the next matches within active filters and starts from the first page when the search changes", () => {
    const upcoming = Array.from({ length: 50 }, (_, index) =>
      matchWithState(index + 1, MatchState.Scheduled),
    );
    const otherTeam = matchWithState(100, MatchState.Scheduled);
    otherTeam.homeTeam.name = "Zachód United";
    render(<MatchBrowser data={season([...upcoming, fixture(99), otherTeam])} />);
    const search = screen.getByRole("searchbox", { name: "Szukaj drużyny lub rundy" });
    const upcomingFilter = screen.getByRole("button", { name: "Nadchodzące" });

    fireEvent.click(upcomingFilter);
    fireEvent.change(search, { target: { value: "Północ" } });
    expect(screen.getAllByRole("article")).toHaveLength(24);
    expect(screen.getByText("Wyświetlono 24 z 50 meczów")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pokaż kolejne mecze" }));
    expect(screen.getAllByRole("article")).toHaveLength(48);
    expect(screen.getByText("Wyświetlono 48 z 50 meczów")).toBeInTheDocument();
    expect(search).toHaveValue("Północ");
    expect(upcomingFilter).toHaveAttribute("aria-pressed", "true");

    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getAllByRole("article")).toHaveLength(24);
    expect(screen.getByText("Wyświetlono 24 z 51 meczów")).toBeInTheDocument();
    expect(upcomingFilter).toHaveAttribute("aria-pressed", "true");
  });

  it("orders kickoff instants consistently across time offsets", () => {
    render(
      <MatchBrowser
        data={season([
          fixture(1, { kickoffAt: "2026-10-25T20:00:00+02:00" }),
          fixture(2, { kickoffAt: "2026-10-25T19:00:00Z" }),
          fixture(3, { kickoffAt: null }),
        ])}
      />,
    );

    expect(screen.getAllByRole("article").map((row) => row.getAttribute("aria-label"))).toEqual([
      "FC Północ 2 — Goście 2",
      "FC Północ 1 — Goście 1",
      "FC Północ 3 — Goście 3",
    ]);
  });

  it("explains an empty season without presenting it as a failed search", () => {
    render(<MatchBrowser data={season([])} />);

    expect(
      screen.getByRole("heading", { name: "Ten sezon jeszcze czeka na mecze" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Wróć tutaj po uzupełnieniu terminarza.")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pokaż kolejne mecze" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pokaż wszystkie mecze" })).not.toBeInTheDocument();
  });
});

describe("MatchRow details", () => {
  it.each([
    { finishType: FinishType.ExtraTime, penalties: false },
    { finishType: FinishType.Penalties, penalties: true },
  ])(
    "keeps the 90-minute result separate for $finishType and restores focus after Escape",
    async ({ finishType, penalties }) => {
      const match = fixture(1, {
        status: { state: MatchState.Finished, finishType, elapsedMinutes: 120, extraMinutes: 7 },
        scores: {
          total: { home: 1, away: 1 },
          halfTime: { home: 0, away: 0 },
          regulationTime: { home: 1, away: 0 },
          extraTime: { home: 0, away: 1 },
          penalties: { home: penalties ? 5 : null, away: penalties ? 4 : null },
        },
      });
      render(<MatchRow match={match} />);

      const row = screen.getByRole("article", { name: "FC Północ 1 — Goście 1" });
      expect(within(row).getByLabelText("Po 90 min: 1 : 0")).toBeInTheDocument();
      const trigger = within(row).getByRole("button", {
        name: "Szczegóły: FC Północ 1 — Goście 1",
      });
      trigger.focus();
      fireEvent.click(trigger);

      const dialog = await screen.findByRole("dialog", { name: "FC Północ 1 — Goście 1" });
      expect(within(dialog).getByText("Do przerwy").nextElementSibling).toHaveTextContent("0 : 0");
      expect(within(dialog).getByText("Po 90 minutach").nextElementSibling).toHaveTextContent(
        "1 : 0",
      );
      expect(within(dialog).getByText("Po dogrywce").nextElementSibling).toHaveTextContent("1 : 1");
      if (penalties) {
        expect(within(dialog).getByText("Karne").nextElementSibling).toHaveTextContent("5 : 4");
      } else {
        expect(within(dialog).queryByText("Karne")).not.toBeInTheDocument();
      }

      fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
    },
  );
});

it("shows each leg in home–away order and opens the details of the selected match", async () => {
  const first = fixture(1, { tournamentRound: TournamentStage.RoundOf16 });
  first.scores.total = { home: 2, away: 0 };
  first.scores.regulationTime = first.scores.total;
  const replay = fixture(2, {
    tournamentRound: first.tournamentRound,
    kickoffAt: "2026-11-01T00:30:00Z",
    homeTeam: first.awayTeam,
    awayTeam: first.homeTeam,
  });
  replay.scores.total = { home: 2, away: 1 };
  replay.scores.regulationTime = replay.scores.total;
  render(<KnockoutBracket rounds={buildKnockoutBracket([first, replay])} />);

  const firstButton = screen.getByRole("button", { name: /1\. mecz, FC Północ 1 — Goście 1/ });
  const replayButton = screen.getByRole("button", { name: /Rewanż, Goście 1 — FC Północ 1/ });
  expect(firstButton).toHaveTextContent("2 : 0");
  expect(replayButton).toHaveTextContent("2 : 1");

  fireEvent.click(firstButton);
  const firstDialog = await screen.findByRole("dialog", { name: "FC Północ 1 — Goście 1" });
  fireEvent.keyDown(firstDialog, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(firstButton).toHaveFocus());

  fireEvent.click(replayButton);
  const replayDialog = await screen.findByRole("dialog", { name: "Goście 1 — FC Północ 1" });
  expect(within(replayDialog).getByRole("group", { name: "Wynik meczu" })).toHaveTextContent(
    "2 : 1",
  );
  expect(within(replayDialog).getByText("Do przerwy")).toBeInTheDocument();
  expect(within(replayDialog).queryByText("Po 90 minutach")).not.toBeInTheDocument();
});

it("gives the state of a match in the bracket once its kickoff time says nothing", () => {
  const status = { finishType: null, elapsedMinutes: null, extraMinutes: null };
  const bracket = (...matches: FootballMatch[]) => (
    <KnockoutBracket rounds={buildKnockoutBracket(matches)} />
  );
  const final = fixture(1, { tournamentRound: TournamentStage.Final });
  final.status = { ...status, state: MatchState.Live, elapsedMinutes: 30 };
  final.scores.total = { home: 1, away: 1 };
  const { rerender } = render(bracket(final));
  expect(screen.getByText("Na żywo 1 : 1")).toBeVisible();

  const first = fixture(1, { tournamentRound: TournamentStage.SemiFinal });
  const replay = fixture(2, {
    tournamentRound: first.tournamentRound,
    kickoffAt: "2026-11-01T00:30:00Z",
    homeTeam: first.awayTeam,
    awayTeam: first.homeTeam,
    status: { ...status, state: MatchState.Postponed },
  });
  rerender(bracket(first, replay));
  expect(screen.getByText("Rewanż: przełożony")).toBeVisible();

  const scheduled = { ...replay, status: { ...status, state: MatchState.Scheduled } };
  rerender(bracket(first, scheduled));
  expect(screen.getByText("1 lis, 01:30")).toBeVisible();
});

it("puts the kickoff time in place of the score before a match and no score when it is postponed", () => {
  const status = { finishType: null, elapsedMinutes: null, extraMinutes: null };
  render(
    <>
      <MatchRow match={fixture(1, { status: { ...status, state: MatchState.Scheduled } })} />
      <MatchRow match={fixture(2, { status: { ...status, state: MatchState.Postponed } })} />
    </>,
  );

  const upcoming = screen.getByRole("article", { name: "FC Północ 1 — Goście 1" });
  expect(within(upcoming).getAllByText("02:30")).toHaveLength(1);
  expect(within(upcoming).getByText("Zaplanowany")).toBeInTheDocument();
  expect(within(upcoming).queryByText("Wynik meczu")).not.toBeInTheDocument();
  const postponed = screen.getByRole("article", { name: "FC Północ 2 — Goście 2" });
  expect(within(postponed).getByLabelText("Brak wyniku")).toBeInTheDocument();
  expect(within(postponed).getByText("Przełożony")).toBeInTheDocument();
});
