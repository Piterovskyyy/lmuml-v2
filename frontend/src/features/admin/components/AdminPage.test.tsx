import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { chooseOption } from "@/test/choose-option";
import AdminPage from "./AdminPage";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("ignores an older session response after the latest read confirms a guest", async () => {
  let finishFirstRead: (response: Response) => void = () => {
    throw new Error("The first session read was not started");
  };
  const firstRead = new Promise<Response>((resolve) => {
    finishFirstRead = resolve;
  });
  const fetchMock = vi
    .fn<(path: string, options?: RequestInit) => Promise<Response>>()
    .mockReturnValueOnce(firstRead)
    .mockResolvedValueOnce(Response.json({ authenticated: false, csrfToken: "latest" }));
  vi.stubGlobal("fetch", fetchMock);

  render(
    <StrictMode>
      <AdminPage />
    </StrictMode>,
  );
  expect(await screen.findByRole("heading", { name: "Zaloguj się do panelu" })).toBeInTheDocument();
  const firstOptions = fetchMock.mock.calls[0]?.[1];
  expect(firstOptions?.signal?.aborted).toBe(true);

  await act(async () => {
    finishFirstRead(Response.json({ authenticated: true, csrfToken: "outdated" }));
  });

  expect(screen.getByRole("heading", { name: "Zaloguj się do panelu" })).toBeInTheDocument();
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
    "/api/admin/session",
    "/api/admin/session",
  ]);
});

it("shows a countdown for throttled admin login and resumes without an automatic retry", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === "/api/admin/session")
      return Response.json({ authenticated: false, csrfToken: "csrf" });
    return new Response(null, { status: 429, headers: { "Retry-After": "3" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<AdminPage />);
  const submit = await screen.findByRole("button", { name: "Zaloguj się" });
  vi.useFakeTimers();
  const password = screen.getByLabelText("Hasło administratora");
  fireEvent.change(password, { target: { value: "test-password" } });
  await act(async () => {
    fireEvent.click(submit);
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Za dużo prób logowania");
  expect(password).toHaveValue("");
  expect(screen.getByRole("button", { name: "Spróbuj za 3 s" })).toBeDisabled();
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  expect(submit).toBeEnabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it.each([
  ["an expired session", 401, "Sesja wygasła. Szkic nie został zapisany. Zaloguj się ponownie."],
  ["a token replaced in another tab", 403, "Szkic nie został zapisany. Spróbuj ponownie."],
])("says what was lost after %s and keeps the selection", async (_, status, message) => {
  const seasons = [
    { code: "sample-2027", name: "Nowszy sezon" },
    { code: "sample-2026", name: "Wybrany sezon" },
  ];
  let authenticated = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/session") return Response.json({ authenticated, csrfToken: "csrf" });
      if (url === "/api/admin/login") {
        authenticated = true;
        return new Response(null, { status: 204 });
      }
      if (init?.method === "POST") {
        authenticated = status !== 401;
        return new Response(null, { status });
      }
      if (url === "/api/admin/rounds/seasons") return Response.json(seasons);
      if (url === "/api/v1/seasons/active") return Response.json({ seasonCode: null });
      if (url.endsWith("/sync-status")) {
        return Response.json({ lastSuccessfulAt: null, lastAttempt: null });
      }
      const season = seasons.find(({ code }) => url.endsWith(code));
      return Response.json({
        season,
        nextNumber: 1,
        rounds: [],
        groups: [
          {
            key: "block",
            label: "Faza ligowa · kolejka 7",
            tournamentRound: "League Stage - 7",
            assignedRoundId: null,
            matches: [
              {
                id: "30000000-0000-4000-8000-000000000001",
                kickoffAt: "2027-01-19T17:45:00Z",
                homeTeam: "Inter",
                awayTeam: "Arsenal",
              },
            ],
          },
        ],
      });
    }),
  );
  render(<AdminPage />);
  chooseOption(await screen.findByRole("combobox", { name: "Sezon" }), "Wybrany sezon");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Faza ligowa · kolejka 7" }));
  fireEvent.change(screen.getByRole("spinbutton", { name: "Numer rundy" }), {
    target: { value: "12" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz szkic" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  if (status === 401) {
    fireEvent.change(screen.getByLabelText("Hasło administratora"), {
      target: { value: "test-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Zaloguj się" }));
  }
  const block = await screen.findByRole("checkbox", { name: "Faza ligowa · kolejka 7" });
  expect(block).toBeChecked();
  expect(screen.getByRole("spinbutton", { name: "Numer rundy" })).toHaveValue(12);
  expect(screen.getByRole("combobox", { name: "Sezon" })).toHaveValue("sample-2026");
  if (status === 401) {
    await waitFor(() => expect(screen.queryByText(/Sesja wygasła/)).not.toBeInTheDocument());
  }
});
