import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TestRoundsWorkspace } from "@/test/TestRoundsWorkspace";
import { RoundStatus, type RoundWorkspace } from "../api/admin-rounds";

afterEach(() => vi.unstubAllGlobals());

const season = { code: "sample-2026", name: "Sezon testowy" };
const draftId = "40000000-0000-4000-8000-000000000001";
const block = (matchday: number) => `round:League Stage - ${matchday}`;

function group(matchday: number, ids: string[]): RoundWorkspace["groups"][number] {
  return {
    key: block(matchday),
    label: `Faza ligowa · kolejka ${matchday}`,
    tournamentRound: `League Stage - ${matchday}`,
    assignedRoundId: null,
    matches: ids.map((id, index) => ({
      id,
      kickoffAt: "2027-01-19T17:45:00Z",
      homeTeam: `Gospodarz ${index}`,
      awayTeam: `Gość ${index}`,
    })),
  };
}

const first = "30000000-0000-4000-8000-000000000001";
const second = "30000000-0000-4000-8000-000000000002";

function workspace(changes: Partial<RoundWorkspace> = {}): RoundWorkspace {
  return {
    season,
    nextNumber: 4,
    groups: [group(7, [first, second]), group(8, ["30000000-0000-4000-8000-000000000003"])],
    rounds: [],
    calendar: [],
    proposal: {
      draftId: null,
      number: 4,
      groupKeys: [block(7)],
      firstKickoffAt: "2027-01-19T17:45:00Z",
      obstacle: null,
    },
    noProposalReason: null,
    problems: [],
    ...changes,
  };
}

function publishedRound(number: number) {
  return Response.json({
    id: draftId,
    number,
    name: `Runda ${number}`,
    status: RoundStatus.Published,
    groupKeys: [block(7)],
    matchCount: 2,
    publishedAt: "2027-01-14T12:00:00Z",
    awaitingFinal: false,
    pendingFinalMatch: null,
  });
}

function open(read: () => RoundWorkspace, write: () => Response = () => publishedRound(4)) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") return write();
    if (url === "/api/admin/rounds/seasons") return Response.json([season]);
    if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: season.code });
    if (url.endsWith("/sync-status")) {
      return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
    }
    return Response.json(read());
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<TestRoundsWorkspace onSessionExpired={vi.fn()} />);
  return () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
}

const nextRound = async () => within(await screen.findByRole("region", { name: "Następna runda" }));

it("approves exactly the listed matches after one confirmation", async () => {
  let approved = false;
  const writes = open(
    () =>
      approved ? workspace({ proposal: null, noProposalReason: "Zostaje finał." }) : workspace(),
    () => {
      approved = true;
      return publishedRound(4);
    },
  );
  const panel = await nextRound();
  expect(
    panel.getByRole("heading", { name: "Runda 4: Faza ligowa · kolejka 7" }),
  ).toBeInTheDocument();
  expect(panel.getByText("2 mecze")).toBeInTheDocument();
  expect(panel.getByText(/Pierwszy mecz: 19.01.2027, 18:45.*przed tą godziną/)).toBeInTheDocument();
  expect(panel.getByText("Gospodarz 1 – Gość 1")).toBeVisible();

  fireEvent.click(panel.getByRole("button", { name: "Zatwierdź rundę" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Publikacji nie można cofnąć.");
  expect(writes()).toHaveLength(0);
  const confirm = within(dialog).getByRole("button", { name: "Zatwierdź rundę" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);

  expect(await screen.findByText("Runda 4 została opublikowana.")).toBeInTheDocument();
  expect(await screen.findByText("Zostaje finał.")).toBeInTheDocument();
  expect(writes()).toHaveLength(1);
  const [[url, init]] = writes();
  expect(url).toBe("/api/admin/rounds/approve");
  expect(new Headers(init?.headers).get("X-CSRF-TOKEN")).toBe("test-csrf");
  expect(JSON.parse(String(init?.body))).toEqual({
    seasonCode: season.code,
    number: 4,
    groups: [{ key: block(7), matchIds: [first, second] }],
  });
});

it("publishes a saved draft with the matches on the screen", async () => {
  const data = workspace();
  const writes = open(() => ({ ...data, proposal: { ...data.proposal!, draftId } }));
  const panel = await nextRound();
  expect(panel.getByText("2 mecze, zapisany szkic")).toBeInTheDocument();
  fireEvent.click(panel.getByRole("button", { name: "Zatwierdź rundę" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Zatwierdź rundę" }));
  await waitFor(() => expect(writes()).toHaveLength(1));
  const [[url, init]] = writes();
  expect(url).toBe(`/api/admin/rounds/${draftId}/publish`);
  expect(JSON.parse(String(init?.body))).toEqual({
    groups: [{ key: block(7), matchIds: [first, second] }],
  });
});

it("names the round that the server published, also when another tab chose its number", async () => {
  open(
    () => workspace(),
    () => publishedRound(7),
  );
  const panel = await nextRound();
  fireEvent.click(panel.getByRole("button", { name: "Zatwierdź rundę" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Zatwierdź rundę" }));
  expect(await screen.findByText("Runda 7 została opublikowana.")).toBeInTheDocument();
});

it("asks for a refresh when the schedule changed before the approval", async () => {
  open(
    () => workspace(),
    () => Response.json({ code: "CONFLICT" }, { status: 409 }),
  );
  const panel = await nextRound();
  fireEvent.click(panel.getByRole("button", { name: "Zatwierdź rundę" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Zatwierdź rundę" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Odśwież widok");
  expect(panel.getByRole("button", { name: "Zatwierdź rundę" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Odśwież dane" }));
  await waitFor(() => expect(panel.getByRole("button", { name: "Zatwierdź rundę" })).toBeEnabled());
});

it("shows problems and repeats the warning of an incomplete block before the approval", async () => {
  const warning = "Bez meczu w tej kolejce: Porto, Slavia.";
  const data = workspace();
  const [proposed, other] = data.groups;
  const problem = "Nieznana nazwa etapu „Semi-Finals”, liczba meczów: 2.";
  open(() => ({
    ...data,
    groups: [{ ...proposed!, warning }, other!],
    problems: [
      { message: "Terminarz ma mecz bez godziny.", urgent: false },
      { message: problem, urgent: true },
    ],
  }));
  const panel = await nextRound();
  const problems = within(panel.getByRole("list", { name: "Do sprawdzenia" }));
  expect(problems.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    problem,
    "Terminarz ma mecz bez godziny.",
  ]);
  expect(panel.getByText(warning)).toBeInTheDocument();
  expect(
    within(screen.getByRole("group", { name: "Bloki meczowe" })).getByText(warning),
  ).toBeInTheDocument();
  fireEvent.click(panel.getByRole("button", { name: "Zatwierdź rundę" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(`Uwaga, Faza ligowa · kolejka 7: ${warning}`);
  expect(within(dialog).getByRole("button", { name: "Zatwierdź rundę" })).toBeEnabled();
});

it("gives the real reason when no kickoff is confirmed", async () => {
  open(
    () => workspace(),
    () => Response.json({ code: "NO_CONFIRMED_KICKOFF" }, { status: 409 }),
  );
  const panel = await nextRound();
  fireEvent.click(panel.getByRole("button", { name: "Zatwierdź rundę" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Zatwierdź rundę" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("potwierdzonej godziny");
});

it("gives the deadline for adding the reserved final", async () => {
  open(() =>
    workspace({
      rounds: [
        {
          id: draftId,
          number: 9,
          name: "Runda 9",
          status: RoundStatus.Published,
          groupKeys: ["final"],
          matchCount: 0,
          publishedAt: "2027-04-20T12:00:00Z",
          awaitingFinal: true,
          pendingFinalMatch: {
            id: first,
            kickoffAt: "2027-06-05T19:00:00Z",
            homeTeam: "Inter",
            awayTeam: "Arsenal",
          },
        },
      ],
    }),
  );
  expect(
    await screen.findByText(
      "Finał do dodania: Inter – Arsenal. Dodaj go przed 5.06.2027, 21:00, potem się nie da.",
    ),
  ).toBeInTheDocument();
});

it("explains a proposal that cannot be approved yet and a missing one", async () => {
  const data = workspace();
  let current: RoundWorkspace = {
    ...data,
    remindersEnabled: false,
    proposal: { ...data.proposal!, obstacle: "Żaden mecz nie ma jeszcze potwierdzonej godziny." },
  };
  open(() => current);
  const panel = await nextRound();
  expect(panel.getByText(/Przypomnienia e-mail są wyłączone/)).toBeInTheDocument();
  expect(panel.getByText(/potwierdzonej godziny/)).toBeInTheDocument();
  expect(panel.getByText("Pierwszy mecz: 19.01.2027, 18:45.")).toBeInTheDocument();
  expect(panel.queryByRole("button")).not.toBeInTheDocument();

  current = workspace({
    remindersEnabled: true,
    proposal: null,
    noProposalReason: "Baraże: w terminarzu nie ma pary.",
  });
  fireEvent.click(screen.getByRole("button", { name: "Odśwież dane" }));
  expect(await panel.findByText("Baraże: w terminarzu nie ma pary.")).toBeInTheDocument();
  expect(panel.queryByText(/Przypomnienia e-mail/)).not.toBeInTheDocument();

  current = workspace({
    remindersEnabled: false,
    remindersProblem: "LMUML_ADMIN_REMINDER_EMAIL musi być jednym adresem e-mail.",
  });
  fireEvent.click(screen.getByRole("button", { name: "Odśwież dane" }));
  expect(
    await panel.findByText(
      "Przypomnienia e-mail nie działają. LMUML_ADMIN_REMINDER_EMAIL musi być jednym adresem e-mail.",
    ),
  ).toBeInTheDocument();
  expect(panel.queryByText(/są wyłączone/)).not.toBeInTheDocument();
});
