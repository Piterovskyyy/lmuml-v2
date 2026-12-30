import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchState } from "@/features/matches/model/match-status";
import { PublishedPredictionsPage } from "@/features/predictions/components/PublishedPredictionsPage";
import {
  guest,
  homeMatch,
  homeRound,
  homeSeason,
  matchId,
  roundId,
  serveHome,
  signedIn,
} from "@/test/home-server";
import { goOnline } from "@/test/go-online";
import { mockIntersectionObserver } from "@/test/mock-intersection-observer";
import { mockWebSocket } from "@/test/mock-web-socket";
import { HomePage } from "../HomePage";

const closest = homeRound(4, [
  homeMatch(1, "Arsenal", "2026-10-21T18:45:00Z"),
  homeMatch(2, "Bayern", "2026-10-21T18:45:00Z"),
  homeMatch(3, "Celtic", "2026-10-22T19:00:00Z"),
]);
const later = homeRound(5, [homeMatch(4, "Dinamo", "2026-10-21T20:00:00Z")]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  mockWebSocket();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const screens = [
  { name: "Start", Page: HomePage },
  { name: "My Picks", Page: PublishedPredictionsPage },
];

const renderHome = () => render(<HomePage seasonCode={homeSeason} />);
const goals = (team: string, home: string) =>
  screen.getByRole("textbox", { name: `Gole: ${team}, mecz ${home} — Milan` });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

function pick(home: string, score: [string, string]) {
  type(goals(home, home), score[0]);
  type(goals("Milan", home), score[1]);
}

it("opens the first kickoff with missing picks and saves all kickoffs in one request", async () => {
  const server = serveHome({ rounds: [later, closest], saved: { [matchId(1)]: [2, 1] } });
  renderHome();

  expect(await screen.findByRole("heading", { name: "Brakuje 2 typów" })).toBeVisible();
  const card = within(screen.getByRole("region", { name: "Brakuje 2 typów" }));
  expect(card.getByText(/z 3$/)).toHaveTextContent("Zapisane typy: 1 z 3");
  const first = card.getByRole("button", { name: /20:45.*brakuje 1/ });
  const second = card.getByRole("button", { name: /21:00.*brakuje 1/ });
  expect(first).toHaveAttribute("aria-pressed", "true");
  expect(card.getByText("Typuj do 20:45, zostało 1 godz. 15 min")).toBeVisible();
  expect(goals("Arsenal", "Arsenal")).toHaveValue("2");

  type(goals("Arsenal", "Arsenal"), "3");
  pick("Bayern", ["1", "0"]);
  fireEvent.click(second);
  expect(screen.queryByRole("textbox", { name: /mecz Arsenal/ })).toBeNull();
  pick("Celtic", ["0", "0"]);
  fireEvent.click(card.getByRole("button", { name: "Zapisz typy (3)" }));

  expect(await screen.findByRole("heading", { name: "Masz wszystkie typy" })).toBeVisible();
  const writes = server.requests.filter(({ init }) => init?.method === "POST");
  expect(writes).toHaveLength(1);
  expect(writes[0].path).toBe(`/api/v1/player/betting-rounds/${roundId(4)}/predictions`);
  expect(writes[0].init?.headers).toMatchObject({ "X-CSRF-TOKEN": signedIn.csrfToken });
  const { predictions } = JSON.parse(String(writes[0].init?.body));
  expect(predictions).toMatchObject([
    { matchId: matchId(1), homeGoals: 3, awayGoals: 1, homeTeamId: closest.matches[0].homeTeam.id },
    { matchId: matchId(2), homeGoals: 1, awayGoals: 0, expectedRevision: null },
    { matchId: matchId(3), homeGoals: 0, awayGoals: 0, expectedRevision: null },
  ]);
  expect(predictions[0].expectedRevision).not.toBeNull();
  expect(card.getByRole("link", { name: "Wszystkie typy rundy 4" })).toHaveAttribute(
    "href",
    `#typy?round=${roundId(4)}`,
  );
});

it("moves to the next empty field after a digit and stays put when the player deletes one", async () => {
  serveHome({ rounds: [closest] });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  const home = goals("Arsenal", "Arsenal");
  const away = goals("Milan", "Arsenal");

  home.focus();
  fireEvent.input(home, { target: { value: "2" }, inputType: "insertText" });
  expect(away).toHaveFocus();
  type(away, "12");
  away.focus();
  fireEvent.input(away, { target: { value: "1" }, inputType: "deleteContentBackward" });
  expect(away).toHaveFocus();
});

it("explains the state of each pick", async () => {
  serveHome({ rounds: [closest], saved: { [matchId(1)]: [2, 1] } });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 2 typów" });
  expect(goals("Arsenal", "Arsenal")).toHaveAccessibleDescription("Zapisany");
  expect(goals("Bayern", "Bayern")).toHaveAccessibleDescription("Brak typu");
  type(goals("Bayern", "Bayern"), "1");
  expect(goals("Bayern", "Bayern")).toHaveAccessibleDescription("Wpisz oba wyniki");
  type(goals("Milan", "Bayern"), "1");
  expect(goals("Bayern", "Bayern")).toHaveAccessibleDescription("Niezapisany");
});

it("names unsaved picks before it calls any missing or all of them saved", async () => {
  serveHome({ rounds: [closest], saved: { [matchId(1)]: [2, 1], [matchId(3)]: [0, 0] } });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 1 typu" });
  type(goals("Arsenal", "Arsenal"), "5");
  expect(screen.getByRole("heading", { name: "Niezapisane typy: 1" })).toBeVisible();
  pick("Bayern", ["1", "0"]);
  expect(screen.getByRole("heading", { name: "Niezapisane typy: 2" })).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (2)" }));
  expect(await screen.findByRole("heading", { name: "Masz wszystkie typy" })).toBeVisible();
  type(goals("Bayern", "Bayern"), "3");
  expect(screen.queryByRole("heading", { name: "Masz wszystkie typy" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Niezapisane typy: 1" })).toBeVisible();
});

it.each(screens)(
  "sends a correction typed during a save with the next one on $name",
  async ({ Page }) => {
    const server = serveHome({ rounds: [closest] });
    render(<Page seasonCode={homeSeason} />);
    await screen.findByRole("textbox", { name: "Gole: Bayern, mecz Bayern — Milan" });
    pick("Bayern", ["6", "5"]);
    fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
    type(goals("Bayern", "Bayern"), "7");

    expect(await screen.findByText("Zapisano teraz: 1. Gotowe do zapisania: 1.")).toBeVisible();
    expect(screen.getByText("Niezapisane typy: 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
    expect(await screen.findByText("Zapisano teraz: 1.")).toBeVisible();
    expect(server.state.saved).toEqual({ [matchId(2)]: [7, 5] });
    expect(screen.queryByText("Niezapisane typy: 1")).toBeNull();
  },
);

it.each(screens)(
  "keeps the announced status on $name while a refresh runs in the background",
  async ({ Page }) => {
    const sockets = mockWebSocket();
    serveHome({ rounds: [closest] });
    render(<Page seasonCode={homeSeason} />);
    await screen.findByRole("textbox", { name: "Gole: Bayern, mecz Bayern — Milan" });
    pick("Bayern", ["2", "2"]);
    const status = screen.getByText("Gotowe do zapisania: 1.");

    const respond = fetch;
    const unanswered = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) =>
      path.endsWith("/predictions") ? unanswered() : respond(path, init),
    );
    act(() => sockets.at(-1)!.open());
    act(() => sockets.at(-1)!.fixtures("2026-10-21T17:40:00Z", null, 2));
    await waitFor(() => expect(unanswered).toHaveBeenCalled());
    expect(status).toHaveTextContent("Gotowe do zapisania: 1.");
  },
);

it.each(screens)("returns to the field being typed in after a break on $name", async ({ Page }) => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const look = (away: boolean) =>
    act(async () => {
      hidden.mockReturnValue(away);
      document.dispatchEvent(new Event("visibilitychange"));
    });
  serveHome({ rounds: [closest] });
  render(
    <>
      <a href="#ranking">Ranking</a>
      <Page seasonCode={homeSeason} />
    </>,
  );
  await screen.findByRole("textbox", { name: "Gole: Bayern, mecz Bayern — Milan" });
  const field = goals("Bayern", "Bayern");
  field.focus();
  type(field, "2");

  await look(true);
  // A browser takes the focus from a hidden field. This environment has to be told.
  screen.getByRole("main").focus();
  await look(false);
  await waitFor(() => expect(field).toHaveFocus());
  expect(field).toHaveValue("2");

  await look(true);
  const elsewhere = screen.getByText("Ranking", { selector: "a" });
  elsewhere.focus();
  await look(false);
  await waitFor(() => expect(field).toBeVisible());
  expect(elsewhere).toHaveFocus();
  hidden.mockRestore();
});

it("still points to missing picks after a break when their card is off the screen", async () => {
  const showOnScreen = mockIntersectionObserver();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const look = (away: boolean) =>
    act(async () => {
      hidden.mockReturnValue(away);
      document.dispatchEvent(new Event("visibilitychange"));
    });
  const live = homeMatch(9, "Dinamo", "2026-10-21T17:00:00Z", MatchState.Live, [0, 0]);
  const { state } = serveHome({ rounds: [closest, homeRound(3, [live])] });
  renderHome();
  await screen.findByRole("textbox", { name: "Gole: Bayern, mecz Bayern — Milan" });
  const field = goals("Bayern", "Bayern");
  act(() => field.focus());
  pick("Bayern", ["2", "2"]);
  showOnScreen(screen.getByRole("form", { name: "Szybkie typowanie" }).parentElement!, false);
  vi.spyOn(field, "getBoundingClientRect").mockReturnValue({
    top: 2_000,
    bottom: 2_048,
  } as DOMRect);
  expect(screen.getByRole("button", { name: "Przejdź do zapisu" })).toBeVisible();

  await look(true);
  act(() => screen.getByRole("main").focus());
  // The same score is saved on another device in the meantime.
  state.saved = { [matchId(2)]: [2, 2] };
  await look(false);
  expect(await screen.findByRole("button", { name: "Wpisz typy" })).toBeVisible();
  hidden.mockRestore();
});

it.each(screens)(
  "keeps the focus on the button that saved the picks on $name",
  async ({ Page }) => {
    const server = serveHome({ rounds: [closest] });
    render(<Page seasonCode={homeSeason} />);
    await screen.findByRole("textbox", { name: "Gole: Bayern, mecz Bayern — Milan" });
    const button = screen.getByRole("button", { name: "Zapisz typy" });
    expect(button).toBeDisabled();
    pick("Bayern", ["2", "2"]);
    button.focus();
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByText("Zapisano teraz: 1.")).toBeVisible();

    // A disabled button would drop the focus and the next key would start from the top.
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(screen.getByText("Zapisano teraz: 1.")).toBeVisible();
    expect(server.requests.filter(({ init }) => init?.method === "POST")).toHaveLength(1);

    act(() => goals("Bayern", "Bayern").focus());
    expect(button).toBeDisabled();
  },
);

it("counts unsaved picks with the same words in My Picks", async () => {
  serveHome({ rounds: [closest] });
  const home = renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  pick("Bayern", ["2", "2"]);
  expect(screen.getByText("Niezapisane typy: 1")).toBeVisible();
  expect(screen.getByText("Gotowe do zapisania: 1.")).toBeVisible();
  home.unmount();

  render(<PublishedPredictionsPage seasonCode={homeSeason} />);
  expect(await screen.findByText("Niezapisane typy: 1")).toBeInTheDocument();
  expect(screen.getByText("Gotowe do zapisania: 1.")).toBeVisible();
});

it("keeps the round being typed in and its draft when some of its matches kick off", async () => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  serveHome({ rounds: [later, closest] });
  await act(async () => renderHome());
  await act(async () => vi.advanceTimersByTimeAsync(1));
  pick("Bayern", ["2", "2"]);
  fireEvent.click(screen.getByRole("button", { name: /21:00/ }));
  type(goals("Celtic", "Celtic"), "4");

  await act(async () => vi.advanceTimersByTimeAsync(75 * 60_000));
  // Round 5 is the closest one now, but the player is in the middle of round 4.
  expect(screen.getByRole("heading", { level: 1, name: /Na żywo/ })).toBeVisible();
  expect(goals("Celtic", "Celtic")).toHaveValue("4");
  expect(screen.getByText(/^Bayern – Milan:/)).toBeVisible();
  expect(screen.queryByRole("textbox", { name: /mecz Dinamo/ })).toBeNull();
});

describe.each(screens)("another open round on $name", ({ Page }) => {
  // The new date of a postponed match keeps an old round closer than the new one.
  const postponed = homeRound(3, [homeMatch(1, "Arsenal", "2026-10-21T18:45:00Z")]);
  const next = homeRound(5, [
    homeMatch(2, "Bayern", "2026-10-21T18:50:00Z"),
    homeMatch(3, "Celtic", "2026-10-22T19:00:00Z"),
    homeMatch(4, "Dinamo", "2026-10-22T19:00:00Z"),
  ]);
  const reminder = () => screen.queryByRole("link", { name: /^W rundzie/ });
  const saved = (...numbers: number[]) =>
    Object.fromEntries(
      numbers.map((number): [string, [number, number]] => [matchId(number), [2, 1]]),
    );

  it("is named with the number of its missing picks", async () => {
    serveHome({ rounds: [next, postponed], saved: saved(1, 3) });
    render(<Page seasonCode={homeSeason} />);
    expect(await screen.findByText("Wszystkie typy zapisane.")).toBeVisible();
    const link = await screen.findByRole("link", { name: "W rundzie 5 brakuje 2 typów" });
    expect(link).toHaveAttribute("href", `#typy?round=${roundId(5)}`);
  });

  it("is not named without missing picks or without an answer", async () => {
    const server = serveHome({ rounds: [next, postponed], saved: saved(1, 2, 3, 4) });
    const view = render(<Page seasonCode={homeSeason} />);
    expect(await screen.findByText("Wszystkie typy zapisane.")).toBeVisible();
    await waitFor(() => expect(server.countRequests("/predictions")).toBe(2));
    expect(reminder()).toBeNull();
    view.unmount();

    server.state.saved = {};
    server.state.failing = ["picks"];
    render(<Page seasonCode={homeSeason} />);
    await waitFor(() => expect(server.countRequests("/predictions")).toBeGreaterThan(3));
    expect(reminder()).toBeNull();
  });

  it("is named with a pick that is typed in but not saved", async () => {
    serveHome({ rounds: [next, postponed], saved: saved(1, 2, 3, 4) });
    window.history.replaceState(null, "", `#typy?round=${roundId(5)}`);
    const editor = render(<PublishedPredictionsPage seasonCode={homeSeason} />);
    type(await screen.findByRole("textbox", { name: /^Gole: Celtic, mecz Celtic/ }), "4");
    editor.unmount();
    window.history.replaceState(null, "", "#typy");

    render(<Page seasonCode={homeSeason} />);
    const link = await screen.findByRole("link", { name: "W rundzie 5 masz 1 niezapisany typ" });
    expect(link).toHaveAttribute("href", `#typy?round=${roundId(5)}`);
  });

  it("does not come or go above the fields while the player types", async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
    const later = { ...postponed.matches[0], kickoffAt: "2026-10-21T19:30:00Z" };
    const single = homeRound(5, [homeMatch(2, "Bayern", "2026-10-21T18:45:00Z")]);
    const server = serveHome({ rounds: [homeRound(3, [later])], saved: saved(1) });
    render(<Page seasonCode={homeSeason} />);
    const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
    await wait(1);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    const turnAway = async () => {
      for (const value of [true, false]) {
        hidden.mockReturnValue(value);
        await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
      }
      await wait(1);
    };

    // The organiser publishes a round while the player corrects a pick.
    window.history.replaceState(null, "", `#typy?round=${roundId(3)}`);
    act(() => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    type(goals("Arsenal", "Arsenal"), "4");
    server.state.rounds = [homeRound(3, [later]), single];
    await wait(66 * 60_000);
    expect(goals("Arsenal", "Arsenal")).toHaveValue("4");
    expect(reminder()).toBeNull();
    await turnAway();
    expect(goals("Arsenal", "Arsenal")).toHaveValue("4");
    expect(reminder()).toHaveTextContent("W rundzie 5 brakuje 1 typu");

    // Its only match kicks off during the next correction.
    type(goals("Arsenal", "Arsenal"), "5");
    await wait(20 * 60_000);
    expect(goals("Arsenal", "Arsenal")).toHaveValue("5");
    expect(reminder()).toHaveTextContent("W rundzie 5 brakuje 1 typu");
    await turnAway();
    expect(reminder()).toBeNull();
  });
});

it("reports a pick that was not saved before the last kickoff of the round", async () => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  serveHome({ rounds: [homeRound(4, closest.matches.slice(0, 2))] });
  const open = async () => {
    const view = renderHome();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    await act(async () => vi.advanceTimersByTimeAsync(1));
    return view;
  };
  const visit = await open();
  pick("Bayern", ["2", "2"]);

  await act(async () => vi.advanceTimersByTimeAsync(75 * 60_000));
  expect(screen.getByText(/^Bayern – Milan:/)).toBeVisible();

  // The score is only on this device, so a reload must not hide that it was not saved.
  visit.unmount();
  await open();
  expect(screen.getByText(/^Bayern – Milan:/)).toBeVisible();
  expect(screen.queryByText(/^Arsenal – Milan:/)).toBeNull();
  expect(screen.getByRole("heading", { name: "Nie wszystkie typy są zapisane" })).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Wpisz typy" })).toBeNull();
});

it.each(screens)(
  "says on $name that a change missed the kickoff, for as long as that match is on",
  async ({ Page }) => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
    const saved = Object.fromEntries(
      closest.matches.map(({ id }): [string, [number, number]] => [id, [2, 1]]),
    );
    const server = serveHome({ rounds: [closest], saved });
    const open = async () => {
      const view = render(<Page seasonCode={homeSeason} />);
      await act(async () => vi.advanceTimersByTimeAsync(1));
      return view;
    };
    const view = await open();
    expect(screen.getByText("Wszystkie typy zapisane.")).toBeVisible();
    type(goals("Bayern", "Bayern"), "9");

    await act(async () => vi.advanceTimersByTimeAsync(75 * 60_000));
    const missed = "Nie zapisano zmiany przed meczem: 1. Liczy się poprzedni typ.";
    expect(screen.getByText(missed)).toBeVisible();
    expect(screen.queryByText("Wszystkie typy zapisane.")).toBeNull();
    type(goals("Celtic", "Celtic"), "0");
    expect(screen.getByText(`Gotowe do zapisania: 1. ${missed}`)).toBeVisible();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" })));
    expect(screen.getByText(`Zapisano teraz: 1. ${missed}`)).toBeVisible();

    view.unmount();
    const [arsenal, , celtic] = closest.matches;
    const bayern = homeMatch(2, "Bayern", "2026-10-21T18:45:00Z", MatchState.Finished, [1, 0]);
    server.state.rounds = [homeRound(4, [arsenal, bayern, celtic])];
    await open();
    expect(screen.getByText("Wszystkie typy zapisane.")).toBeVisible();
  },
);

it("keeps a missed kickoff in the save bar of My Picks while the player types on a short phone", async () => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  serveHome({ rounds: [closest] });
  await act(async () => render(<PublishedPredictionsPage seasonCode={homeSeason} />));
  await act(async () => vi.advanceTimersByTimeAsync(1));
  // A short screen hides the status while the player types, so the bar needs a line of its own.
  const missed = () =>
    screen.queryByText("Nie zapisano przed meczem: 1.", { ignore: "[role=status]" });
  pick("Bayern", ["2", "2"]);
  expect(missed()).toBeNull();

  await act(async () => vi.advanceTimersByTimeAsync(75 * 60_000));
  expect(missed()).toBeNull();
  type(goals("Celtic", "Celtic"), "4");
  expect(missed()?.parentElement).toHaveAttribute("data-editing", "true");
  // The hidden status still says it to a screen reader, so the visible copy must not repeat it.
  expect(missed()).toHaveAttribute("aria-hidden", "true");
  expect(screen.getByRole("status")).toHaveTextContent(/^Nie zapisano przed meczem: 1\./);
});

it.each(screens)("counts a pick refused at kickoff once on $name", async ({ Page }) => {
  serveHome({ rounds: [closest] });
  render(<Page seasonCode={homeSeason} />);
  await screen.findByRole("textbox", { name: "Gole: Bayern, mecz Bayern — Milan" });
  pick("Bayern", ["2", "2"]);
  const serve = globalThis.fetch;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    if (options?.method !== "POST") return serve(path, options);
    const serverNow = "2026-10-21T18:45:01Z";
    vi.setSystemTime(new Date(serverNow));
    const rejected = [{ matchId: matchId(2), reason: "LOCKED" }];
    return Response.json({ saved: [], rejected, serverNow });
  });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));

  expect(await screen.findByText("Nie zapisano przed meczem: 1.")).toBeVisible();
  expect(screen.queryByText(/Odrzucone typy/)).toBeNull();
  type(goals("Celtic", "Celtic"), "4");
  const status = { selector: "[role=status]" };
  expect(await screen.findByText(/^Nie zapisano przed meczem: 1\./, status)).toBeInTheDocument();
});

it("says in My Picks that a change missed the last kickoff of the round", async () => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T17:30:00Z"));
  serveHome({ rounds: [homeRound(4, closest.matches.slice(0, 2))] });
  await act(async () => render(<PublishedPredictionsPage seasonCode={homeSeason} />));
  await act(async () => vi.advanceTimersByTimeAsync(1));
  pick("Bayern", ["2", "2"]);

  await act(async () => vi.advanceTimersByTimeAsync(75 * 60_000));
  expect(screen.getByText("Nie zapisano przed meczem: 1.")).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Zapisz typy/ })).toBeNull();
});

describe("when the card moves to another round at the last kickoff of the edited one", () => {
  const moved = homeRound(3, [homeMatch(1, "Arsenal", "2026-10-21T18:45:00Z")]);
  const next = homeRound(5, [homeMatch(4, "Dinamo", "2026-10-22T19:00:00Z")]);
  const wait = (milliseconds: number) => act(async () => vi.advanceTimersByTimeAsync(milliseconds));

  async function editMovedRound(state: Parameters<typeof serveHome>[0] = {}) {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-21T18:44:00Z"));
    const server = serveHome({ rounds: [next, moved], ...state });
    await act(async () => renderHome());
    await act(() => vi.dynamicImportSettled());
    await wait(1);
    pick("Arsenal", ["4", "1"]);
    return server;
  }

  it("still says which picks were not saved in time", async () => {
    await editMovedRound();
    expect(screen.queryByText(/Nie zapisano przed meczem/)).toBeNull();

    await wait(61_000);
    const missed = "Nie zapisano przed meczem: Arsenal – Milan.";
    expect(screen.getByText(missed)).toBeVisible();
    pick("Dinamo", ["2", "0"]);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" })));
    expect(screen.getByText(missed)).toBeVisible();
  });

  it("says that the earlier pick counts when only its change was not saved", async () => {
    await editMovedRound({ saved: { [matchId(1)]: [2, 1] } });
    await wait(61_000);
    expect(
      screen.getByText(
        "Nie zapisano zmiany przed meczem: Arsenal – Milan. Liczy się poprzedni typ.",
      ),
    ).toBeVisible();
  });

  it("stops reading the closed round once its match is over", async () => {
    const server = await editMovedRound();
    await wait(61_000);
    const reads = () => server.requests.filter(({ path }) => path.includes(roundId(3))).length;
    const refresh = async (state: MatchState, minute: number) => {
      const kickoff = "2026-10-21T18:45:00Z";
      server.state.rounds = [next, homeRound(3, [homeMatch(1, "Arsenal", kickoff, state, [1, 0])])];
      server.state.capturedAt = `2026-10-21T20:${minute}:00Z`;
      await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
      await wait(1_000);
    };
    await refresh(MatchState.Live, 10);
    expect(screen.getByText(/Nie zapisano przed meczem/)).toBeVisible();
    await refresh(MatchState.Finished, 40);
    expect(screen.queryByText(/Nie zapisano przed meczem/)).toBeNull();

    const before = reads();
    await refresh(MatchState.Finished, 41);
    await refresh(MatchState.Finished, 42);
    expect(reads() - before).toBe(0);
  });

  it("does not report a pick that was saved although the answer got lost", async () => {
    const server = await editMovedRound();
    const serve = globalThis.fetch;
    vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
      const response = await serve(path, options);
      if (options?.method !== "POST") return response;
      await new Promise((resolve) => setTimeout(resolve, 70_000));
      throw new TypeError("Failed to fetch");
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" })));

    await wait(61_000);
    expect(goals("Dinamo", "Dinamo")).toBeVisible();
    expect(screen.queryByText(/Nie zapisano przed meczem/)).toBeNull();
    await wait(20_000);
    expect(server.state.saved).toEqual({ [matchId(1)]: [4, 1] });
    expect(goals("Dinamo", "Dinamo")).toBeVisible();
    expect(screen.queryByText(/Nie zapisano przed meczem/)).toBeNull();
  });
});

it("keeps the draft when moving from Start to My Picks", async () => {
  serveHome({ rounds: [later, closest] });
  const home = renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  type(goals("Bayern", "Bayern"), "3");
  home.unmount();

  render(<PublishedPredictionsPage seasonCode={homeSeason} />);
  expect(await screen.findByRole("combobox", { name: "Wybierz rundę" })).toHaveValue(roundId(4));
  expect(await screen.findByRole("textbox", { name: /^Gole: Bayern/ })).toHaveValue("3");
});

it("offers a retry when the player's picks cannot be read", async () => {
  const server = serveHome({ rounds: [closest], failing: ["picks"] });
  renderHome();
  const retry = await screen.findByRole("button", { name: "Spróbuj ponownie" });
  expect(screen.queryByRole("textbox")).toBeNull();
  server.state.failing = [];
  fireEvent.click(retry);
  expect(await screen.findByRole("heading", { name: "Brakuje 3 typów" })).toBeVisible();
});

it("shows the whole message to a player who loses the server while saving", async () => {
  const server = serveHome({ rounds: [closest] });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  pick("Bayern", ["2", "2"]);
  const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView);
  scroll.mockClear();
  server.state.failing = ["save", "session"];
  // WebKit does not focus a tapped button. The view around it gets focus instead.
  screen.getByRole("main").focus();
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Brak połączenia z serwerem.");
  expect(screen.getByRole("button", { name: "Spróbuj ponownie" })).toHaveFocus();
  expect(scroll.mock.contexts).toEqual([alert.parentElement]);

  server.state.failing = [];
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await screen.findByRole("heading", { name: "Niezapisane typy: 1" })).toBeVisible();
  expect(goals("Bayern", "Bayern")).toHaveValue("2");
});

it.each([
  { place: "near the top", scrolled: 200, scrolls: 1 },
  { place: "far below", scrolled: 2_000, scrolls: 0 },
])("shows the top of Start to a player $place when the server returns", async (example) => {
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  vi.stubGlobal("scrollY", example.scrolled);
  const server = serveHome({ rounds: [closest] });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  pick("Bayern", ["2", "2"]);
  server.state.failing = ["save", "session"];
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  await screen.findByRole("alert");
  expect(scrollTo).not.toHaveBeenCalled();

  server.state.failing = [];
  await goOnline();
  expect(await screen.findByRole("heading", { name: "Niezapisane typy: 1" })).toBeVisible();
  expect(scrollTo).toHaveBeenCalledTimes(example.scrolls);

  // Another check of the session changes nothing above the fields, so the page stays still.
  type(goals("Bayern", "Bayern"), "3");
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  expect(await screen.findByText("Zapisano teraz: 1.")).toBeVisible();
  expect(scrollTo).toHaveBeenCalledTimes(example.scrolls);
});

it.each([
  { match: "finished", number: 7, scrolls: 0 },
  { match: "live", number: 8, scrolls: 1 },
])("counts a draft of a $match match when the server returns: $scrolls", async (example) => {
  const played = homeRound(3, [
    homeMatch(7, "Dinamo", "2026-09-16T19:00:00Z", MatchState.Finished, [1, 1]),
    homeMatch(8, "Everton", "2026-10-21T17:00:00Z", MatchState.Live, [0, 0]),
  ]);
  const { homeTeam, awayTeam } = played.matches.find(({ id }) => id === matchId(example.number))!;
  const draft = {
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    expectedRevision: null,
    score: { home: "1", away: "0" },
  };
  localStorage.setItem(
    `lmuml.round-drafts.v1.${signedIn.player!.id}.${played.id}`,
    JSON.stringify({ [matchId(example.number)]: draft }),
  );
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  const server = serveHome({ rounds: [closest, played] });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  server.state.failing = ["session"];
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  hidden.mockReturnValue(false);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  await screen.findByRole("alert");

  server.state.failing = [];
  await goOnline();
  expect(await screen.findByRole("heading", { name: "Brakuje 3 typów" })).toBeVisible();
  expect(scrollTo).toHaveBeenCalledTimes(example.scrolls);
  hidden.mockRestore();
});

it("does not call a pick unsaved or missing while Start checks a save that lost its answer", async () => {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-21T18:44:55Z"));
  const showOnScreen = mockIntersectionObserver();
  const live = homeMatch(1, "Arsenal", "2026-10-21T17:00:00Z", MatchState.Live, [1, 0]);
  serveHome({ rounds: [homeRound(4, [live, ...closest.matches.slice(1)])] });
  const wait = (milliseconds: number) => act(async () => vi.advanceTimersByTimeAsync(milliseconds));
  await act(async () => renderHome());
  await act(() => vi.dynamicImportSettled());
  await wait(1);
  pick("Bayern", ["2", "2"]);
  showOnScreen(screen.getByRole("form", { name: "Szybkie typowanie" }).parentElement!, false);
  expect(screen.getByRole("button", { name: "Przejdź do zapisu" })).toBeVisible();

  const serve = globalThis.fetch;
  let finishRead: (() => void) | undefined;
  let answerLost = false;
  vi.stubGlobal("fetch", async (path: string, options?: RequestInit) => {
    const response = await serve(path, options);
    if (options?.method === "POST") {
      answerLost = true;
      throw new TypeError("Failed to fetch");
    }
    if (answerLost && path.endsWith(`${roundId(4)}/predictions`)) {
      await new Promise<void>((resolve) => (finishRead = resolve));
    }
    return response;
  });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));
  await wait(1);
  expect(finishRead).toBeDefined();
  expect(screen.getByRole("heading", { name: "Twoje typy" })).toBeVisible();
  const row = within(screen.getByRole("group", { name: "Twój typ: Bayern – Milan" }));
  expect(row.getByText("Sprawdzam zapis…")).toBeVisible();
  for (const claim of screen.queryAllByText(/Niezapisan|Brakuje \d+ typ/)) {
    expect(claim).not.toBeVisible();
  }
  expect(screen.queryByRole("button", { name: /Przejdź do zapisu|Wpisz typy/ })).toBeNull();

  // The match kicks off before the stored picks are known.
  await wait(6_000);
  expect(screen.getByText(/^Bayern – Milan:/)).toHaveTextContent(
    "Bayern – Milan: Sprawdzam zapis…",
  );
  await act(async () => finishRead?.());
  await wait(1);
  expect(screen.getByRole("heading", { name: "Brakuje 1 typu" })).toBeVisible();
  expect(screen.queryByText(/^Bayern – Milan:/)).toBeNull();
});

it("tells a player on Start that the session ended and that the typed scores are kept", async () => {
  const server = serveHome({ rounds: [closest] });
  renderHome();
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  pick("Bayern", ["2", "2"]);
  const scroll = vi.mocked(HTMLElement.prototype.scrollIntoView);
  scroll.mockClear();
  server.state.failing = ["save"];
  server.state.session = guest;
  screen.getByRole("main").focus();
  fireEvent.click(screen.getByRole("button", { name: "Zapisz typy (1)" }));

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    "Sesja zakończona. Zaloguj się ponownie, aby wrócić do swoich typów. Wpisane wyniki są nadal na tym urządzeniu.",
  );
  const signIn = screen.getByRole("link", { name: "Zaloguj się" });
  expect(signIn).toHaveAttribute("href", `#konto?round=${roundId(4)}`);
  expect(signIn).toHaveFocus();
  expect(scroll.mock.contexts).toEqual([alert.parentElement]);
  expect(screen.queryByRole("link", { name: "Załóż konto" })).toBeNull();
});

it("does not take focus from another part of the page when the connection drops", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const server = serveHome({ rounds: [closest] });
  render(
    <>
      <a href="#konto">Konto</a>
      <HomePage seasonCode={homeSeason} />
    </>,
  );
  await screen.findByRole("heading", { name: "Brakuje 3 typów" });
  const link = screen.getByRole("link", { name: "Konto" });
  link.focus();
  server.state.failing = ["session"];
  for (const away of [true, false]) {
    hidden.mockReturnValue(away);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  }
  expect(await screen.findByRole("alert")).toHaveTextContent("Brak połączenia z serwerem.");
  expect(link).toHaveFocus();
});
