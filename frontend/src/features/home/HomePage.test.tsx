import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import {
  guest,
  homeMatch,
  homeRound,
  homeSeason,
  inExtraTime,
  matchId,
  playerId,
  rankingEntry,
  roundId,
  serveHome,
  signedIn,
  standings,
} from "@/test/home-server";
import { mockIntersectionObserver } from "@/test/mock-intersection-observer";
import { mockWebSocket } from "@/test/mock-web-socket";
import type { RoundRecap } from "./api/round-recap";
import { HomePage } from "./HomePage";

const { Awarded, Cancelled, Finished, Live, Postponed, Suspended } = MatchState;
const latestScoredRound = { id: roundId(3), number: 3, name: "Runda 3" };
const recap: RoundRecap = {
  round: latestScoredRound,
  winners: [
    { displayName: "Marek", points: 71 },
    { displayName: "Nina", points: 71 },
    { displayName: "Olek", points: 71 },
  ],
  biggestClimbers: [{ displayName: "Jan z trybun", placesGained: 2 }],
  personal: {
    points: 56,
    position: 14,
    previousPosition: 6,
    bestMatch: {
      matchId: matchId(1),
      homeTeamName: "Bayern",
      awayTeamName: "Milan",
      points: 10,
    },
  },
};
const played = homeRound(3, [homeMatch(1, "Bayern", "2026-10-20T19:00:00Z", Finished, [2, 1])]);
const upcoming = homeRound(4, [
  homeMatch(2, "Arsenal", "2026-10-21T18:45:00Z"),
  homeMatch(3, "Barcelona", "2026-10-21T19:00:00Z"),
]);
const liveRound = homeRound(4, [
  homeMatch(2, "Arsenal", "2026-10-21T17:00:00Z", Live, [1, 0]),
  homeMatch(3, "Barcelona", "2026-10-21T19:00:00Z"),
]);

let sockets: ReturnType<typeof mockWebSocket>;
let showOnScreen: ReturnType<typeof mockIntersectionObserver>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  sockets = mockWebSocket();
  showOnScreen = mockIntersectionObserver();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const renderHome = (seasonCode = homeSeason) => render(<HomePage seasonCode={seasonCode} />);
const title = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const region = async (name: string) => within(await screen.findByRole("region", { name }));

const goals = (team: string, home: string) =>
  screen.getByRole("textbox", { name: `Gole: ${team}, mecz ${home} — Milan` });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const shortcut = (action = /Wpisz typy|Przejdź do zapisu/) =>
  screen.queryByRole("button", { name: action })?.parentElement;
const scrollPicks = (onScreen: boolean) =>
  showOnScreen(screen.getByRole("form", { name: "Szybkie typowanie" }).parentElement!, onScreen);

async function receiveResults(revision: number) {
  await act(async () => {
    sockets[0].open();
    sockets[0].fixtures("2026-10-21T17:40:00Z", undefined, revision);
  });
}

it("tells a player their place, the distance to the next one and what is left to pick", async () => {
  const { countRequests } = serveHome({
    rounds: [upcoming, played],
    ranking: { latestScoredRound },
  });
  renderHome();

  expect(await title("Jesteś na 4. miejscu")).toBeVisible();
  expect(screen.getByText(/Do 3\. miejsca brakuje Ci 2\spkt\./)).toBeVisible();
  expect(await screen.findByRole("heading", { name: "Brakuje 2 typów" })).toBeVisible();

  const ranking = await region("Ranking");
  expect(ranking.getByRole("row", { name: "4. Ala 40 Ty" })).toBeVisible();
  expect(ranking.getByRole("link", { name: "Pojedynek: Bartek" })).toHaveAttribute(
    "href",
    `#pojedynek?round=${roundId(3)}&player=${playerId(2)}`,
  );
  expect(ranking.getByRole("link", { name: /Dokładne wyniki.*miejsce/ })).toHaveAttribute(
    "href",
    "#ranking?sort=EXACT_SCORES",
  );
  for (const path of ["/session", "/betting-rounds", "/ranking", "/round-recap"]) {
    expect(countRequests(path)).toBe(1);
  }
  expect(countRequests("/players-predictions")).toBe(0);
});

it("shows the live place next to the official one and leads to the missing picks", async () => {
  const live = [
    ...standings.slice(0, 2),
    rankingEntry(3, 1, "Ala", 48),
    rankingEntry(4, 2, "Bartek", 42),
  ].map((entry) => ({
    ...entry,
    officialPosition: entry.playerId === playerId(1) ? 4 : entry.position,
    livePoints: entry.playerId === playerId(1) ? 8 : 0,
    livePredictions: 1,
  }));
  serveHome({
    rounds: [liveRound, played],
    ranking: { projectedEntries: live, latestScoredRound },
    shared: [
      {
        id: playerId(1),
        displayName: "Ala",
        isCurrentPlayer: true,
        predictions: [
          { matchId: matchId(2), homeGoals: 2, awayGoals: 1, points: null, provisionalPoints: 8 },
        ],
      },
    ],
  });
  renderHome();

  expect(await title(/Na żywo: 3\.\smiejsce/)).toBeVisible();
  expect(screen.getByText("Oficjalnie 4. miejsce.")).toBeVisible();
  const matches = await region("Teraz grają");
  expect(await matches.findByText(/Twój typ/)).toHaveTextContent(/Twój typ 2 : 1, 8\spkt/);
  expect(matches.getByText("30. min")).toBeVisible();
  const ranking = await region("Ranking na żywo");
  expect(ranking.getByRole("row", { name: "3. Ala 48 40" })).toBeVisible();

  fireEvent.click(await screen.findByRole("button", { name: "Wpisz typy" }));
  expect(
    screen.getByRole("textbox", { name: "Gole: Barcelona, mecz Barcelona — Milan" }),
  ).toHaveFocus();
});

it("says which score gives the points in extra time", async () => {
  const match = inExtraTime(liveRound.matches[0], [1, 1], [2, 1]);
  serveHome({
    rounds: [homeRound(4, [match]), played],
    shared: [
      {
        id: playerId(1),
        displayName: "Ala",
        isCurrentPlayer: true,
        predictions: [
          { matchId: match.id, homeGoals: 2, awayGoals: 1, points: null, provisionalPoints: 4 },
        ],
      },
    ],
  });
  renderHome();
  const matches = await region("Teraz grają");
  expect(await matches.findByText(/Twój typ/)).toHaveTextContent(
    /^Twój typ 2 : 1, 4\spkt za wynik po 90 min \(1 : 1\)$/,
  );
});

it("leads from the top of Start to saving once a pick is typed in", async () => {
  const round = homeRound(4, [
    ...liveRound.matches,
    homeMatch(4, "Celtic", "2026-10-22T19:00:00Z"),
  ]);
  serveHome({ rounds: [round, played], saved: { [matchId(3)]: [1, 1] } });
  renderHome();
  await screen.findByRole("button", { name: "Wpisz typy" });
  expect(shortcut()).toHaveTextContent(/Brakuje 1 typuTypuj do 22 października, 21:00/);
  fireEvent.click(screen.getByRole("button", { name: /21:00.*1 z 1/ }));
  type(goals("Barcelona", "Barcelona"), "");
  scrollPicks(false);
  expect(shortcut()).toHaveTextContent(/Niezapisane typy: 1Typuj do 21:00/);
  // An incomplete score cannot be saved yet, so the empty field comes first.
  fireEvent.click(screen.getByRole("button", { name: "Przejdź do zapisu" }));
  expect(goals("Barcelona", "Barcelona")).toHaveFocus();

  type(goals("Barcelona", "Barcelona"), "4");
  fireEvent.click(screen.getByRole("button", { name: "Przejdź do zapisu" }));
  const save = screen.getByRole("button", { name: "Zapisz typy (1)" });
  expect(save).toHaveFocus();
  fireEvent.click(save);
  expect(await screen.findByText("Zapisano teraz: 1.")).toBeVisible();
  scrollPicks(false);
  expect(shortcut()).toHaveTextContent(/^Brakuje 1 typuTypuj do 22 października, 21:00/);
});

it("leads from the top of Start to a pick that has to be confirmed before saving", async () => {
  const [arsenal, barcelona] = liveRound.matches;
  const celtic = homeMatch(4, "Celtic", "2026-10-21T19:00:00Z");
  const server = serveHome({ rounds: [homeRound(4, [arsenal, celtic, barcelona]), played] });
  renderHome();
  await screen.findByRole("button", { name: "Wpisz typy" });
  type(goals("Barcelona", "Barcelona"), "2");
  type(goals("Milan", "Barcelona"), "2");
  scrollPicks(false);
  // Another device saves a different score, so this draft needs the player's decision.
  server.state.saved[matchId(3)] = [1, 1];
  await receiveResults(1);
  const confirm = await screen.findByRole("button", { name: "Potwierdź swój szkic" });

  fireEvent.click(screen.getByRole("button", { name: "Przejdź do zapisu" }));
  expect(confirm).toHaveFocus();
  expect(vi.mocked(HTMLElement.prototype.scrollIntoView).mock.contexts.at(-1)).toBe(confirm);
  fireEvent.click(confirm);
  fireEvent.click(screen.getByRole("button", { name: "Przejdź do zapisu" }));
  expect(screen.getByRole("button", { name: "Zapisz typy (1)" })).toHaveFocus();
});

it("keeps pointing to an unsaved pick after a failed refresh, but not to a missing one", async () => {
  const server = serveHome({ rounds: [liveRound, played] });
  renderHome();
  expect(await screen.findByRole("button", { name: "Wpisz typy" })).toBeVisible();
  server.state.failing = ["picks"];
  await receiveResults(1);
  expect(await screen.findByText("Nie udało się odświeżyć Twoich typów.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Wpisz typy" })).toBeNull();
  type(goals("Barcelona", "Barcelona"), "2");
  scrollPicks(false);
  expect(screen.getByRole("button", { name: "Przejdź do zapisu" })).toBeVisible();
});

// WebKit does not make up for a change above the fields, so the next tap lands in another match.
it.each([
  ["the card leaves the screen", () => scrollPicks(false)],
  [
    "the player leaves the tab",
    () => {
      const hidden = vi.spyOn(document, "hidden", "get");
      for (const value of [true, false]) {
        hidden.mockReturnValue(value);
        act(() => void document.dispatchEvent(new Event("visibilitychange")));
      }
    },
  ],
])("adds nothing above the picks during a change until %s", async (_, leave) => {
  serveHome({ rounds: [liveRound, played], saved: { [matchId(3)]: [1, 0] } });
  renderHome();
  expect(await screen.findByRole("heading", { name: "Masz wszystkie typy" })).toBeVisible();
  scrollPicks(true);
  type(goals("Barcelona", "Barcelona"), "4");
  expect(screen.getByRole("heading", { name: "Niezapisane typy: 1" })).toBeVisible();
  expect(shortcut()).toBeUndefined();
  type(goals("Milan", "Barcelona"), "3");
  expect(shortcut()).toBeUndefined();

  leave();
  expect(await screen.findByRole("button", { name: "Przejdź do zapisu" })).toBeVisible();
  expect(shortcut()).toHaveTextContent(/^Niezapisane typy: 1/);
});

it.each([
  ["the last missing pick", "Wpisz typy"],
  ["picks typed on an earlier visit", "Przejdź do zapisu"],
])("keeps the space above the card after saving %s", async (name, action) => {
  const celtic = homeMatch(4, "Celtic", "2026-10-21T19:00:00Z");
  const server = serveHome({
    rounds: [homeRound(4, [...liveRound.matches, celtic]), played],
    saved: { [matchId(4)]: [1, 0] },
  });
  const visit = renderHome();
  await screen.findByRole("button", { name: "Wpisz typy" });
  type(goals("Barcelona", "Barcelona"), "2");
  type(goals("Milan", "Barcelona"), "2");
  if (name !== "the last missing pick") {
    visit.unmount();
    renderHome();
  }
  const place = (await screen.findByRole("button", { name: action })).parentElement;
  scrollPicks(true);
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(await screen.findByText("Zapisano teraz: 1.")).toBeVisible();
  expect(server.state.saved).toEqual({ [matchId(3)]: [2, 2], [matchId(4)]: [1, 0] });

  // There is nothing left to report, but the next tap must still land in the field it aims at.
  expect(place).toBeInTheDocument();
  expect(place).not.toBeVisible();
  act(() => goals("Celtic", "Celtic").focus());
  expect(place).toBeInTheDocument();
  expect(place).not.toBeVisible();

  scrollPicks(false);
  expect(place).not.toBeInTheDocument();
});

it("adds nothing above the picks when a change is saved without leaving them", async () => {
  const server = serveHome({ rounds: [liveRound, played], saved: { [matchId(3)]: [1, 0] } });
  renderHome();
  await screen.findByRole("heading", { name: "Masz wszystkie typy" });
  type(goals("Barcelona", "Barcelona"), "4");
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(shortcut()).toBeUndefined();
  expect(await screen.findByText("Zapisano teraz: 1.")).toBeVisible();
  expect(shortcut()).toBeUndefined();
  scrollPicks(false);
  expect(shortcut()).toBeUndefined();
  expect(server.state.saved).toEqual({ [matchId(3)]: [4, 0] });
});

it("keeps counting missing picks above the card while the player types them in", async () => {
  const celtic = homeMatch(4, "Celtic", "2026-10-22T19:00:00Z");
  serveHome({ rounds: [homeRound(4, [...liveRound.matches, celtic]), played] });
  renderHome();
  await screen.findByRole("button", { name: "Wpisz typy" });
  const before = shortcut()?.textContent;
  expect(before).toMatch(/^Brakuje 2 typówTypuj do 21:00/);
  type(goals("Barcelona", "Barcelona"), "4");
  type(goals("Milan", "Barcelona"), "3");
  expect(shortcut()?.textContent).toBe(before);

  // The first kickoff is filled in, so the shortcut leads to the next empty field.
  fireEvent.click(screen.getByRole("button", { name: "Wpisz typy" }));
  expect(goals("Celtic", "Celtic")).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(await screen.findByText(/^Zapisano teraz: 1\./)).toBeVisible();
  expect(shortcut()).toHaveTextContent(/^Brakuje 1 typuTypuj do 22 października, 21:00/);

  type(goals("Celtic", "Celtic"), "1");
  scrollPicks(false);
  expect(shortcut()).toHaveTextContent(/^Niezapisane typy: 1/);
});

it("points to unsaved picks from an earlier visit at once and keeps their place while typing", async () => {
  const celtic = homeMatch(4, "Celtic", "2026-10-22T19:00:00Z");
  serveHome({
    rounds: [homeRound(4, [...liveRound.matches, celtic]), played],
    saved: { [matchId(3)]: [1, 0], [matchId(4)]: [1, 0] },
  });
  const visit = renderHome();
  await screen.findByRole("heading", { name: "Masz wszystkie typy" });
  fireEvent.click(screen.getByRole("button", { name: /22 paź/ }));
  type(goals("Celtic", "Celtic"), "4");
  visit.unmount();

  renderHome();
  await screen.findByRole("button", { name: "Przejdź do zapisu" });
  scrollPicks(true);
  const deadline = /Typuj do 22 października, 21:00/;
  expect(shortcut()).toHaveTextContent(/^Niezapisane typy: 1/);
  expect(shortcut()).toHaveTextContent(deadline);

  // Another kickoff joins, but its shorter deadline must not change the height now.
  type(goals("Barcelona", "Barcelona"), "2");
  expect(shortcut()).toHaveTextContent(/^Niezapisane typy: 2/);
  expect(shortcut()).toHaveTextContent(deadline);

  // With the saved scores typed back there is nothing to report. Only the space stays.
  type(goals("Barcelona", "Barcelona"), "1");
  fireEvent.click(screen.getByRole("button", { name: /22 paź/ }));
  const place = screen.getByRole("button", { name: "Przejdź do zapisu" }).parentElement;
  type(goals("Celtic", "Celtic"), "1");
  expect(place).toBeInTheDocument();
  expect(place).not.toBeVisible();
  scrollPicks(false);
  expect(place).not.toBeInTheDocument();
});

describe("while the player edits the picks", () => {
  /** Lays out the picks at a place in the document, on a page that does not scroll by itself. */
  async function editPicks(scrolled: number, end = 2_000) {
    const layouts = new Map<Element, () => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly notify: () => void) {}
        observe = (element: Element) => void layouts.set(element, this.notify);
        disconnect = () => layouts.clear();
      },
    );
    const { style } = document.documentElement;
    const view = { scrolled, picks: 550, content: end + window.innerHeight };
    /** The browser never leaves the page scrolled below its end. */
    const scrollTo = (top: number) => {
      const height = Math.max(view.content, parseFloat(style.minHeight) || 0);
      view.scrolled = Math.min(Math.max(0, top), height - window.innerHeight);
    };
    vi.spyOn(window, "scrollY", "get").mockImplementation(() => {
      scrollTo(view.scrolled);
      return view.scrolled;
    });
    vi.spyOn(window, "scrollBy").mockImplementation((options) =>
      scrollTo(view.scrolled + ((options as ScrollToOptions).top ?? 0)),
    );
    vi.spyOn(document.body, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, -view.scrolled, 300, view.content),
    );
    const server = serveHome({ rounds: [liveRound, played] });
    renderHome();
    await screen.findByRole("button", { name: "Wpisz typy" });
    const page = screen.getByRole("form", { name: "Szybkie typowanie" }).closest(".home-start")!;
    const list = page.querySelector(".home-pick-list")!;
    vi.spyOn(list, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, view.picks - view.scrolled, 300, 200),
    );
    const move = (picks: number) => {
      view.content += picks - view.picks;
      view.picks = picks;
      scrollTo(view.scrolled);
    };
    /** Several layouts can come before the browser calls the observers. */
    const layOut = (picks: number, { before = picks, resized = document.body as Element } = {}) => {
      move(before);
      move(picks);
      layouts.get(resized)?.();
      scrollTo(view.scrolled);
    };
    act(() => goals("Barcelona", "Barcelona").focus());
    return { server, view, page, layOut, scrollTo };
  }

  it("scrolls by as much as the page above the picks changes", async () => {
    const { server, view, layOut } = await editPicks(200);
    server.state.failing = ["ranking"];
    await receiveResults(1);
    expect(await screen.findByText(/^Nie udało się odświeżyć wyników/)).toBeVisible();
    layOut(660);
    expect(view.scrolled).toBe(310);
    layOut(660);
    expect(view.scrolled).toBe(310);
    // The notice goes away with the next good answer.
    layOut(550);
    expect(view.scrolled).toBe(200);

    // Two mechanisms at once would scroll twice.
    const { style } = document.documentElement;
    expect(style.getPropertyValue("overflow-anchor")).toBe("none");
    scrollPicks(false);
    expect(style.getPropertyValue("overflow-anchor")).toBe("");
    expect(style.minHeight).toBe("");
    layOut(700);
    expect(view.scrolled).toBe(200);
  });

  it("stays at the top when content above the picks goes away and comes back", async () => {
    const { view, layOut } = await editPicks(0);
    layOut(460);
    layOut(550);
    expect(view.scrolled).toBe(0);
  });

  it("forgets the distance it could not scroll once the player scrolls", async () => {
    const { view, layOut, scrollTo } = await editPicks(0);
    layOut(460);
    scrollTo(300);
    layOut(480);
    expect(view.scrolled).toBe(320);
  });

  it("keeps the place near the end of a page that gets shorter", async () => {
    const { view, layOut } = await editPicks(1_000, 1_060);
    layOut(356);
    expect(view.scrolled).toBe(806);
    // Nothing is left of the old height below the page.
    expect(document.documentElement.style.minHeight).toBe(`${view.content}px`);
  });

  it("keeps the place when content goes away and comes back at the end of the page", async () => {
    const { view, layOut } = await editPicks(1_060, 1_060);
    layOut(540, { before: 356 });
    expect(view.scrolled).toBe(1_050);
    layOut(550, { before: 340 });
    expect(view.scrolled).toBe(1_060);
  });

  it("takes the place from the next tap when a save shortened the end of the page", async () => {
    const { view, layOut } = await editPicks(1_060, 1_060);
    view.content -= 30;
    layOut(550);
    expect(view.scrolled).toBe(1_030);
    fireEvent.pointerDown(goals("Barcelona", "Barcelona"));
    view.content += 30;
    layOut(550);
    expect(view.scrolled).toBe(1_030);
  });

  it("lets the app go to the top while the page gets shorter", async () => {
    const { view, layOut } = await editPicks(400);
    view.scrolled = 0;
    layOut(500);
    expect(view.scrolled).toBe(0);
  });

  it("follows the player who scrolls while the results change", async () => {
    const { view, layOut, scrollTo } = await editPicks(200);
    scrollTo(290);
    layOut(600);
    expect(view.scrolled).toBe(340);
  });

  it("leaves the place to the browser when the phone is turned", async () => {
    const { view, page, layOut } = await editPicks(200);
    vi.spyOn(page, "clientWidth", "get").mockReturnValue(800);
    layOut(400);
    expect(view.scrolled).toBe(200);
    layOut(420);
    expect(view.scrolled).toBe(220);
  });

  it("follows the height of every card, also one added after the first tap", async () => {
    const { view, page, layOut } = await editPicks(200);
    layOut(560, { resized: page.children[0] });
    expect(view.scrolled).toBe(210);
    const live = page.insertBefore(document.createElement("section"), page.firstChild);
    await act(async () => {});
    layOut(580, { resized: live });
    expect(view.scrolled).toBe(230);
    live.remove();
  });
});

it("says which goal helps the most and what the other one costs", async () => {
  const live = [
    ...standings.slice(0, 3),
    { ...rankingEntry(4, 1, "Ala", 41), latestRoundPoints: null },
  ].map((entry) => ({
    ...entry,
    officialPosition: entry.position,
    livePoints: 1,
    livePredictions: 1,
  }));
  const nextGoal = {
    matchId: matchId(2),
    homeGoals: 1,
    awayGoals: 0,
    home: { position: 3, points: 45 },
    away: { position: 5, points: 34 },
  };
  const server = serveHome({
    rounds: [liveRound, played],
    ranking: { projectedEntries: live, nextGoals: [nextGoal] },
  });
  renderHome();

  const card = await region("Komu kibicować");
  expect(card.getByText("Gol drużyny Arsenal da Ci 3. miejsce.")).toBeVisible();
  expect(card.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "Gol: Arsenal3. miejsce+4 pkt",
    "Gol: Milan5. miejsce-7 pkt",
  ]);

  // The ranking answered before the goal that the match already shows.
  server.state.ranking.nextGoals = [{ ...nextGoal, homeGoals: 0 }];
  await receiveResults(1);
  expect(await region("Teraz grają")).toBeTruthy();
  expect(screen.queryByText(/Gol drużyny/)).toBeNull();
});

it.each([
  { visitor: "a player", session: signedIn },
  { visitor: "a guest", session: guest },
])("announces only a changed score to $visitor", async ({ session }) => {
  const { state } = serveHome({ rounds: [liveRound], session });
  renderHome();
  await screen.findByRole("button", { name: /Arsenal/ });
  const announcement = document.querySelector("[data-score-announcement]");
  expect(announcement).toBeEmptyDOMElement();

  const [arsenal, barcelona] = liveRound.matches;
  const kickoff = { ...barcelona, status: { ...arsenal.status } };
  kickoff.scores = { ...barcelona.scores, total: { home: 0, away: 0 } };
  state.rounds = [homeRound(4, [arsenal, kickoff])];
  await receiveResults(2);
  expect(announcement).toBeEmptyDOMElement();

  const goal = homeMatch(2, "Arsenal", "2026-10-21T17:00:00Z", Live, [1, 1]);
  state.rounds = [homeRound(4, [goal, kickoff])];
  await receiveResults(3);
  await waitFor(() => expect(announcement).toHaveTextContent("Arsenal 1 : 1 Milan"));
});

it.each([
  { who: "a player", session: signedIn, later: [] },
  { who: "a player with open picks", session: signedIn, later: [upcoming] },
  { who: "a guest", session: guest, later: [] },
])("keeps the open match after full time until $who closes it", async ({ session, later }) => {
  const match = homeMatch(1, "Bayern", "2026-10-21T17:00:00Z", Live, [1, 0]);
  const server = serveHome({ session, rounds: [...later, homeRound(3, [match])] });
  renderHome();
  const typed = later.length > 0 && (await screen.findByRole("textbox", { name: /Gole: Arsenal/ }));
  if (typed) type(typed, "3");
  fireEvent.click(await screen.findByRole("button", { name: /Bayern.*Milan/ }));
  const dialog = await screen.findByRole("dialog", { name: "Bayern — Milan" });

  const finished = homeMatch(1, "Bayern", "2026-10-21T17:00:00Z", Finished, [2, 0]);
  server.state.rounds = [...later, homeRound(3, [finished])];
  await receiveResults(2);
  await waitFor(() => expect(dialog).toHaveTextContent("Zakończony"));
  expect(screen.getByRole("dialog")).toBe(dialog);
  expect(dialog).toHaveTextContent("2 : 0");

  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(screen.queryByRole("button", { name: /Bayern.*Milan/ })).toBeNull());
  if (typed) expect(goals("Arsenal", "Arsenal")).toBe(typed);
  if (typed) expect(typed).toHaveValue("3");
});

it("treats a match as live from kickoff, before the first result arrives", async () => {
  serveHome({ rounds: [homeRound(4, [homeMatch(2, "Arsenal", "2026-10-21T17:29:00Z")]), played] });
  renderHome();
  expect(await title(/Na żywo: 4\.\smiejsce/)).toBeVisible();
  expect(screen.getByText("Oficjalnie też 4. miejsce.")).toBeVisible();
  expect((await region("Teraz grają")).getByText("Arsenal")).toBeVisible();
});

it("does not call a pick missing before the server reveals it at kickoff", async () => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  const pick = (number: number) => ({
    matchId: matchId(number),
    homeGoals: 2,
    awayGoals: 1,
    points: null,
  });
  const ala = { id: playerId(1), displayName: "Ala", isCurrentPlayer: true };
  const server = serveHome({ rounds: [liveRound], shared: [{ ...ala, predictions: [pick(2)] }] });
  await act(async () => renderHome());
  await act(async () => vi.advanceTimersByTimeAsync(1));
  const live = within(screen.getByRole("region", { name: "Teraz grają" }));
  expect(live.getAllByText(/Twój typ/)).toHaveLength(1);
  // Keep the connection open, so nothing but the kickoff itself can refresh the picks.
  await receiveResults(1);

  server.state.shared = [{ ...ala, predictions: [pick(2), pick(3)] }];
  await act(async () => vi.advanceTimersByTimeAsync(90 * 60_000 - 2));
  expect(live.queryByText("Barcelona")).toBeNull();
  const reads = server.countRequests("/players-predictions");
  await act(async () => vi.advanceTimersByTimeAsync(1_000));
  expect(live.getByText("Barcelona")).toBeVisible();
  expect(server.countRequests("/players-predictions")).toBe(reads + 1);
  expect(live.getAllByText(/Twój typ/)).toHaveLength(2);
  expect(live.queryByText("Brak typu")).toBeNull();
});

it("shows the place without claiming that nothing is open when matches cannot be read", async () => {
  const server = serveHome({ rounds: [upcoming], failing: ["rounds"] });
  renderHome();
  expect(await title("Jesteś na 4. miejscu")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Nie udało się pobrać meczów.");
  expect(screen.queryByText(/nie ma meczów do typowania/)).toBeNull();
  server.state.failing = [];
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await screen.findByRole("heading", { name: "Brakuje 2 typów" })).toBeVisible();
});

it("sums up a finished round and compares the picks of all players", async () => {
  const pick = (homeGoals: number, awayGoals: number) => [
    { matchId: matchId(1), homeGoals, awayGoals, points: 0 },
  ];
  serveHome({
    rounds: [played],
    recap,
    ranking: { latestScoredRound },
    shared: [
      { id: playerId(1), displayName: "Ala", isCurrentPlayer: true, predictions: pick(2, 1) },
      { id: playerId(2), displayName: "Bartek", isCurrentPlayer: false, predictions: pick(1, 1) },
      { id: playerId(3), displayName: "Celina", isCurrentPlayer: false, predictions: pick(1, 1) },
    ],
  });
  renderHome();

  expect(await title(/4\. miejsce po rundzie\s3/)).toBeVisible();
  expect(
    screen.getByText(
      /Runda dała Ci 56\spkt, to 14\. wynik\. Przed nią było 6\. miejsce\. Teraz nie ma meczów/,
    ),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Porównaj ze znajomym" })).toHaveAttribute(
    "href",
    `#pojedynek?round=${roundId(3)}&player=${playerId(2)}`,
  );
  const summary = await region("Runda 3, podsumowanie");
  expect(summary.getByText(/Marek, Nina i jeszcze 1, 71\spkt/)).toBeVisible();
  expect(summary.getByText(/Jan z trybun, o\s2\smiejsca/)).toBeVisible();
  expect(summary.getByRole("link", { name: /Bayern – Milan, 10\spkt/ })).toHaveAttribute(
    "href",
    `#mecze?match=${matchId(1)}`,
  );
  // The header has already given it.
  expect(summary.queryByText("Twój wynik")).toBeNull();

  const spread = await region("Jak typowali gracze");
  expect(spread.getByText("Dokładny wynik 2 : 1 trafiło 1 z 3 osób.")).toBeVisible();
  expect(spread.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "1 : 12 osoby",
    "2 : 11 osobawynik meczu, Twój typ",
  ]);
});

it("says which match is still missing from an unfinished round", async () => {
  const postponed = homeMatch(9, "Inter", "2026-10-20T19:00:00Z", Postponed);
  serveHome({
    rounds: [{ ...played, matches: [...played.matches, postponed] }],
    recap: { ...recap, round: { id: roundId(2), number: 2, name: "Runda 2" } },
    ranking: { latestScoredRound },
  });
  renderHome();
  expect(await title("Jesteś na 4. miejscu")).toBeVisible();
  expect(
    screen.getByText(/Runda 3 dała Ci na razie 9\spkt\. Mecz Inter – Milan przełożono/),
  ).toBeVisible();
  expect((await region("Runda 2, podsumowanie")).getByText("Twój wynik")).toBeVisible();
});

describe("points of a round that is not over", () => {
  const evening = "2026-10-20T19:00:00Z";
  // The provider went silent before the kickoff, so the match never started here.
  const silent = homeMatch(9, "Inter", evening);
  const stopped = homeMatch(10, "Lyon", evening, Suspended, [1, 0]);
  const unscored = homeMatch(11, "Porto", evening, Finished);
  const cancelled = homeMatch(12, "Roma", evening, Cancelled);
  const awarded = homeMatch(13, "Sporting", evening, Awarded, [3, 0]);

  it.each([
    { left: [silent], sentence: /na razie 9\spkt\. 1 mecz czeka jeszcze na wynik\. Teraz/ },
    { left: [silent, stopped, unscored], sentence: /9\spkt\. 3 mecze czekają jeszcze na wynik\./ },
    { left: [], awaitingFinal: true, sentence: /9\spkt\. Do tej rundy dojdzie jeszcze finał\./ },
    { left: [cancelled, awarded], sentence: /Runda 3 dała Ci 9\spkt\. Teraz nie ma meczów/ },
  ])("reads $sentence", async ({ left, awaitingFinal = false, sentence }) => {
    serveHome({
      rounds: [{ ...played, awaitingFinal, matches: [...played.matches, ...left] }],
      ranking: { latestScoredRound },
    });
    renderHome();
    expect(await title("Jesteś na 4. miejscu")).toBeVisible();
    expect(screen.getByText(sentence)).toBeVisible();
  });

  it("is over once the server has summed the round up", async () => {
    // The recap and the list of matches are read apart, so the list can be older.
    serveHome({
      rounds: [{ ...played, matches: [...played.matches, unscored] }],
      ranking: { latestScoredRound },
      recap,
    });
    renderHome();
    expect(await title(/^4\. miejsce po rundzie\s3$/)).toBeVisible();
    expect(screen.getByText(/Runda dała Ci 56\spkt/)).toBeVisible();
    expect(screen.queryByText(/jeszcze na wynik/)).not.toBeInTheDocument();
  });
});

it("welcomes a new player who has no place yet", async () => {
  serveHome({ rounds: [upcoming], ranking: { entries: standings.slice(0, 3) } });
  renderHome();
  expect(await title("Nie masz jeszcze miejsca w rankingu")).toBeVisible();
  expect(screen.getByText("Pojawi się po rozliczeniu pierwszego typu.")).toBeVisible();
  expect(await screen.findByRole("heading", { name: "Brakuje 2 typów" })).toBeVisible();
  expect((await region("Ranking")).getByRole("row", { name: /1\. .*Daria 60 1/ })).toBeVisible();
});

it("lets a guest open registration, try the scoring and see the ranking without personal data", async () => {
  const { countRequests } = serveHome({ session: guest, rounds: [upcoming, played], recap });
  renderHome();

  expect(await title("Typuj wyniki meczów ze znajomymi")).toBeVisible();
  expect(await screen.findByText("Najbliższe mecze")).toBeVisible();
  expect(screen.getByRole("link", { name: "Załóż konto" })).toHaveAttribute(
    "href",
    `#konto?view=register&round=${roundId(4)}`,
  );
  expect(screen.getByRole("link", { name: "Zaloguj się" })).toHaveAttribute(
    "href",
    `#konto?round=${roundId(4)}`,
  );
  const scoring = await region("Sprawdź, ile dałby Twój typ");
  expect(scoring.getByRole("status")).toHaveTextContent(
    /Taki typ dałby 10\spkt: 10 za trafionego zwycięzcę\./,
  );
  fireEvent.change(scoring.getByRole("textbox", { name: "Typ na próbę, gole: Milan" }), {
    target: { value: "4" },
  });
  expect(scoring.getByRole("status")).toHaveTextContent(
    /dałby 2\spkt: 5, bo nie trafia zwycięzcy, minus 3 za różnicę w golach\./,
  );
  const summary = await region("Runda 3, podsumowanie");
  expect(summary.queryByText(/Twój/)).toBeNull();
  expect(summary.getByRole("link", { name: "Ranking rundy" })).toHaveAttribute(
    "href",
    `#ranking?round=${roundId(3)}`,
  );
  expect((await region("Ranking")).queryByRole("link", { name: /Pojedynek/ })).toBeNull();
  expect(countRequests("/session")).toBe(1);
  expect(countRequests("/predictions")).toBe(0);
});

it("offers practice instead of an account in the portfolio demo", async () => {
  serveHome({ session: guest, rounds: [upcoming] });
  renderHome("portfolio-2026");
  expect(await screen.findByRole("link", { name: "Wypróbuj typowanie" })).toHaveAttribute(
    "href",
    "?season=portfolio-2026&demo=1#typy",
  );
  expect(screen.queryByRole("link", { name: "Załóż konto" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Zaloguj się" })).toBeNull();
});

it("refreshes everything after new results and keeps the last ones when that fails", async () => {
  const server = serveHome({ rounds: [liveRound, played] });
  renderHome();
  expect(await title(/Na żywo: 4\.\smiejsce/)).toBeVisible();

  server.state.failing = ["ranking"];
  await receiveResults(2);
  expect(await title(/O 19:29: 4\.\smiejsce/)).toBeVisible();
  expect(
    screen.getByText(/Nie udało się odświeżyć wyników\. Pokazujemy dane z 19:29\./),
  ).toBeVisible();

  server.state.failing = [];
  server.state.ranking = { entries: [rankingEntry(1, 1, "Ala", 90), ...standings.slice(0, 2)] };
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await title(/Na żywo: 1\.\smiejsce/)).toBeVisible();
  expect(screen.queryByText(/Nie udało się/)).toBeNull();
  expect(server.countRequests("/session")).toBe(1);
});

it("gives the time of the results when the provider stops answering during a match", async () => {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  const entry = { ...rankingEntry(1, 1, "Ala", 48), officialPosition: 1, livePoints: 8 };
  const goal = { matchId: matchId(2), homeGoals: 1, awayGoals: 0 };
  const server = serveHome({
    rounds: [liveRound, played],
    capturedAt: "2026-10-21T17:29:00Z",
    ranking: {
      projectedEntries: [{ ...entry, livePredictions: 1 }],
      nextGoals: [
        { ...goal, home: { points: 50, position: 1 }, away: { points: 40, position: 2 } },
      ],
    },
  });
  renderHome();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Na żywo: 1\.\smiejsce$/);
  expect(screen.getByRole("heading", { name: "Komu kibicować" })).toBeVisible();

  // The connection to our own server stays open and has nothing new to say.
  await act(async () => {
    sockets[0].open();
    sockets[0].fixtures("2026-10-21T17:29:00Z", undefined, 1);
  });
  await act(async () => vi.advanceTimersByTimeAsync(5 * 60_000));
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^O 19:29: 1\.\smiejsce$/);
  expect(screen.getByText(/Czekamy na nowsze wyniki\./)).toBeVisible();
  expect(screen.getByRole("heading", { name: "Ranking o 19:29" })).toBeVisible();
  expect(screen.queryByText(/kibicować|Gol:|Na żywo|Teraz grają/)).toBeNull();
  const matches = within(screen.getByRole("region", { name: "Wyniki z 19:29" }));
  fireEvent.click(matches.getByRole("button", { name: /Arsenal/ }));
  expect(within(screen.getByRole("dialog")).getByText(/^Dane z 19:29/)).toBeVisible();

  server.state.capturedAt = "2026-10-21T17:35:30Z";
  await act(async () => {
    sockets.at(-1)!.open();
    sockets.at(-1)!.fixtures("2026-10-21T17:35:30Z", undefined, 2);
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(screen.getByText(/^Na żywo: 1\.\smiejsce$/)).toBeInTheDocument();
});

it.each([
  { who: "a player", session: signedIn, failing: [] },
  { who: "a guest", session: guest, failing: [] },
  { who: "a player without the ranking", session: signedIn, failing: ["ranking" as const] },
])("judges the delay for $who by the server clock, not by the phone", async (viewer) => {
  const { session, failing } = viewer;
  // The phone says 19:30. The results are a minute old for a server that says 19:20.
  const state = { session, failing: [...failing], rounds: [liveRound] };
  serveHome({ ...state, serverAheadBy: -10, capturedAt: "2026-10-21T17:19:00Z" });
  const fast = renderHome();
  expect(await screen.findByRole("button", { name: /Arsenal/ })).toHaveTextContent("30. min");
  expect(document.body).not.toHaveTextContent(/Wyniki z|O 19:19|Czekamy/);
  fast.unmount();

  // A slow phone sees results from its future, although the provider has been silent for 9 minutes.
  serveHome({ ...state, serverAheadBy: 10, capturedAt: "2026-10-21T17:31:00Z" });
  renderHome();
  expect(await screen.findByRole("heading", { name: "Wyniki z 19:31" })).toBeVisible();
});

it("shows a guest the time of delayed results", async () => {
  serveHome({ session: guest, rounds: [liveRound], capturedAt: "2026-10-21T17:21:00Z" });
  renderHome();
  expect(await screen.findByRole("heading", { name: "Wyniki z 19:21" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Ranking o 19:21" })).toBeVisible();
  const scoring = await region("Sprawdź, ile dałby Twój typ");
  expect(scoring.getByText("Trwa, wynik z 19:21")).toBeVisible();
  expect(scoring.getByRole("status")).toHaveTextContent(/^Taki typ dałby/);
});

it("compares live points with the player's previous visit", async () => {
  localStorage.setItem(
    `lmuml.last-visit.v1.${playerId(1)}`,
    JSON.stringify({
      latest: {
        at: Date.parse("2026-10-21T17:05:00Z"),
        roundId: roundId(4),
        goals: 0,
        points: 46,
      },
    }),
  );
  serveHome({ rounds: [liveRound] });
  const home = renderHome();
  expect(await screen.findByText(/Od Twojej wizyty o 19:05: 1 gol, 6\spkt mniej\./)).toBeVisible();
  home.unmount();
  const stored = JSON.parse(localStorage.getItem(`lmuml.last-visit.v1.${playerId(1)}`) ?? "");
  expect(stored.latest).toMatchObject({ goals: 1, points: 40, at: Date.now() });
});

it("hides personal data and offers a retry when the session cannot be checked", async () => {
  const server = serveHome({ rounds: [upcoming, played], recap, failing: ["session"] });
  renderHome();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Nie udało się sprawdzić sesji gracza.",
  );
  expect(screen.queryByRole("link", { name: "Załóż konto" })).toBeNull();
  expect((await region("Runda 3, podsumowanie")).queryByText(/Twój/)).toBeNull();
  expect((await region("Ranking")).queryByText("Ty")).toBeNull();

  server.state.failing = [];
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await title("Jesteś na 4. miejscu")).toBeVisible();
});
