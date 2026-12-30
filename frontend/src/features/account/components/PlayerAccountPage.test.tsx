import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppPage, PLAYER_PAGES, readPlayerRouteId, registrationHref } from "@/lib/player-routes";
import type { PlayerSession } from "../api/player-account";
import { PlayerAccountPage } from "./PlayerAccountPage";

const signedOut: PlayerSession = {
  authenticated: false,
  csrfToken: "csrf-before-login",
  player: null,
};
const signedIn: PlayerSession = {
  authenticated: true,
  csrfToken: "csrf-after-login",
  player: {
    id: "40000000-0000-0000-0000-000000000001",
    displayName: "Gracz testowy",
    email: "gracz@example.test",
  },
};
const accountPath = "/api/v1/player";
const testPassword = "test-only-password";
const resetToken = "a".repeat(43);

function submittedCsrf(init?: RequestInit) {
  return new Headers(init?.headers).get("X-CSRF-TOKEN");
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it("rechecks the profile on resume and leaves a valid password form intact", async () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let session: PlayerSession = signedIn;
  const fetchMock = vi.fn(async () => Response.json(session));
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Zmień hasło" }));
  fireEvent.change(screen.getByLabelText("Obecne hasło"), { target: { value: testPassword } });
  async function visibility(value: boolean) {
    hidden.mockReturnValue(value);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  screen.getByLabelText("Obecne hasło").focus();
  await visibility(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  // A browser takes the focus from a hidden field. This environment has to be told.
  screen.getByRole("main").focus();
  await visibility(false);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText("Obecne hasło")).toHaveValue(testPassword);
  expect(screen.getByLabelText("Obecne hasło")).toHaveFocus();

  await visibility(true);
  session = signedOut;
  await visibility(false);
  expect(screen.queryByText(signedIn.player.email)).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("Sesja zakończona");
  expect(screen.getByLabelText("Hasło")).toHaveValue("");
  expect(screen.getByLabelText("Adres e-mail")).toHaveValue("");
  await visibility(true);
  await visibility(false);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("keeps the login cooldown scoped to the email and leaves recovery available", async () => {
  const fetchMock = vi.fn(async (url: string) => {
    if (url === `${accountPath}/session`) return Response.json(signedOut);
    return new Response(null, { status: 429, headers: { "Retry-After": "9" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);
  const login = await screen.findByRole("button", { name: "Zaloguj się" });
  vi.useFakeTimers();
  const email = screen.getByLabelText("Adres e-mail");
  fireEvent.change(email, { target: { value: signedIn.player.email } });
  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: testPassword } });
  await act(async () => {
    fireEvent.click(login);
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Za dużo prób logowania");
  expect(screen.getByLabelText("Hasło")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Spróbuj za 9 s" })).toBeDisabled();
  fireEvent.change(email, { target: { value: "inny@example.test" } });
  expect(login).toBeEnabled();
  fireEvent.change(email, { target: { value: signedIn.player.email.toUpperCase() } });
  expect(login).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Nie pamiętam hasła" }));
  expect(screen.getByRole("button", { name: "Wyślij link do ustawienia hasła" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Wróć do logowania" }));
  act(() => {
    vi.advanceTimersByTime(8000);
  });
  expect(screen.getByRole("button", { name: "Spróbuj za 1 s" })).toBeDisabled();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole("button", { name: "Zaloguj się" })).toBeEnabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it.each([
  [`#konto?round=${signedIn.player.id}`, `#typy?round=${signedIn.player.id}`],
  ["#konto?round=https%3A%2F%2Fexample.test", "#konto?round=https%3A%2F%2Fexample.test"],
])("returns only to a round from the account hash %s after login", async (hash, expectedHash) => {
  window.history.replaceState(null, "", `/?season=demo-2026${hash}`);
  let session: PlayerSession = signedOut;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === `${accountPath}/login`) {
        session = signedIn;
        return new Response(null, { status: 204 });
      }
      return Response.json(session);
    }),
  );
  render(<PlayerAccountPage />);

  const login = await screen.findByRole("button", { name: "Zaloguj się" });
  fireEvent.change(screen.getByLabelText("Adres e-mail"), {
    target: { value: signedIn.player.email },
  });
  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: testPassword } });
  fireEvent.click(login);

  await screen.findByRole("heading", { name: "Cześć, Gracz testowy!" });
  expect(window.location.hash).toBe(expectedHash);
  expect(window.location.search).toBe("?season=demo-2026");
});

it("opens registration from a link and still returns to the linked round", async () => {
  window.history.replaceState(null, "", `/${registrationHref(signedIn.player.id)}`);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(signedOut)),
  );
  render(<PlayerAccountPage />);
  expect(
    await screen.findByRole("button", { name: "Rejestracja", pressed: true }),
  ).toBeInTheDocument();
  expect(readPlayerRouteId(window.location.hash, PLAYER_PAGES[AppPage.Account].href, "round")).toBe(
    signedIn.player.id,
  );
});

it("closes the privacy policy on Back and keeps the filled registration form", async () => {
  window.history.pushState(null, "", "/#start");
  window.history.pushState(null, "", "/#konto");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(signedOut)),
  );
  render(<PlayerAccountPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Rejestracja", pressed: false }));
  const filled = [
    ["Adres e-mail", signedIn.player.email],
    ["Nazwa gracza", signedIn.player.displayName],
    ["Hasło", testPassword],
  ];
  for (const [label, value] of filled) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  const policy = screen.getByRole("button", { name: "Polityka prywatności" });
  const closed = async () => {
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(window.history.state?.dialogs).toBeUndefined());
    expect(window.location.hash).toBe("#konto");
    expect(screen.getByRole("button", { name: "Rejestracja", pressed: true })).toBeVisible();
    for (const [label, value] of filled) expect(screen.getByLabelText(label)).toHaveValue(value);
  };

  fireEvent.click(policy);
  expect(screen.getByRole("dialog", { name: "Prywatność w LMuML" })).toBeVisible();
  act(() => window.history.back());
  await closed();

  act(() => window.history.forward());
  const reopened = await screen.findByRole("dialog", { name: "Prywatność w LMuML" });
  fireEvent.keyDown(reopened, { key: "Escape" });
  await closed();
});

it.each([6, 100])("registers a password with %i emoji and returns to login", async (emojiCount) => {
  const registrationPassword = ` ${"🏆".repeat(emojiCount)} `;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `${accountPath}/session`) return Response.json(signedOut);
    if (url === `${accountPath}/register` && init?.method === "POST") {
      return new Response(null, { status: 201 });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);

  fireEvent.click(await screen.findByRole("button", { name: "Rejestracja", pressed: false }));
  expect(screen.getByRole("button", { name: "Rejestracja", pressed: true })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Adres e-mail"), {
    target: { value: signedIn.player.email },
  });
  fireEvent.change(screen.getByLabelText("Nazwa gracza"), {
    target: { value: signedIn.player.displayName },
  });
  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: registrationPassword } });
  const privacyNotice = screen.getByRole("checkbox", { name: /potwierdzam zapoznanie/i });
  expect(privacyNotice).toBeRequired();
  fireEvent.click(screen.getByRole("button", { name: "Polityka prywatności" }));
  expect(await screen.findByRole("dialog", { name: "Prywatność w LMuML" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
  fireEvent.click(privacyNotice);
  fireEvent.click(screen.getByRole("button", { name: "Załóż konto" }));

  expect(await screen.findByText(/Konto zostało utworzone/)).toBeInTheDocument();
  expect(screen.getByLabelText("Adres e-mail")).toHaveValue(signedIn.player.email);
  expect(screen.getByLabelText("Hasło")).toHaveValue("");
  await waitFor(() => expect(screen.getByLabelText("Hasło")).toHaveFocus());
  const [, registration] = fetchMock.mock.calls.find(([url]) => url === `${accountPath}/register`)!;
  expect(submittedCsrf(registration)).toBe(signedOut.csrfToken);
  expect(JSON.parse(String(registration?.body))).toEqual({
    email: signedIn.player.email,
    displayName: signedIn.player.displayName,
    password: registrationPassword,
    privacyNoticeRead: true,
  });
  expect(fetchMock.mock.calls.some(([url]) => url === `${accountPath}/login`)).toBe(false);
});

it("keeps the completed registration when an expired session needs a new token", async () => {
  const newToken = "csrf-after-expiry";
  let finishRefresh!: (response: Response) => void;
  const refreshedSession = new Promise<Response>((resolve) => {
    finishRefresh = resolve;
  });
  const readSession = vi
    .fn()
    .mockResolvedValueOnce(Response.json(signedOut))
    .mockReturnValueOnce(refreshedSession);
  const register = vi.fn(async (init?: RequestInit) => {
    return new Response(null, { status: submittedCsrf(init) === newToken ? 201 : 403 });
  });
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url === `${accountPath}/register` ? register(init) : readSession(),
  );
  render(<PlayerAccountPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Rejestracja" }));
  fireEvent.change(screen.getByLabelText("Adres e-mail"), {
    target: { value: signedIn.player.email },
  });
  fireEvent.change(screen.getByLabelText("Nazwa gracza"), {
    target: { value: signedIn.player.displayName },
  });
  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: testPassword } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Załóż konto" }));

  await waitFor(() => expect(readSession).toHaveBeenCalledTimes(2));
  await act(async () => {
    finishRefresh(Response.json({ ...signedOut, csrfToken: newToken }));
  });
  expect(screen.getByRole("alert")).toHaveTextContent("Odświeżono sesję");
  expect(screen.getByLabelText("Nazwa gracza")).toHaveValue(signedIn.player.displayName);
  expect(screen.getByLabelText("Hasło")).toHaveValue(testPassword);
  expect(screen.getByRole("checkbox")).toBeChecked();

  fireEvent.click(screen.getByRole("button", { name: "Załóż konto" }));
  expect(await screen.findByText(/Konto zostało utworzone/)).toBeVisible();
  expect(register).toHaveBeenCalledTimes(2);
});

it("closes only the current account and clears only its local drafts after confirmation", async () => {
  const account = signedIn.player!;
  const key = `lmuml.round-drafts.v1.${account.id}.round`;
  const other = "lmuml.round-drafts.v1.someone-else.round";
  localStorage.setItem(key, "draft");
  localStorage.setItem(other, "other draft");
  const visit = `lmuml.last-visit.v1.${account.id}`;
  localStorage.setItem(visit, "visit");
  let closed = false;
  const requests = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === accountPath + "/session") return Response.json(closed ? signedOut : signedIn);
    if (url !== accountPath + "/account/close") return new Response(null, { status: 404 });
    expect(submittedCsrf(init)).toBe(signedIn.csrfToken);
    expect(JSON.parse(String(init?.body))).toEqual({
      expectedPlayerId: account.id,
      currentPassword: testPassword,
    });
    closed = true;
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", requests);
  try {
    render(<PlayerAccountPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Usuń konto" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(requests).toHaveBeenCalledOnce();
    expect(dialog.getByLabelText("Obecne hasło")).toHaveFocus();
    fireEvent.change(dialog.getByLabelText("Obecne hasło"), { target: { value: testPassword } });
    fireEvent.click(dialog.getByRole("button", { name: "Usuń konto na zawsze" }));
    expect(await screen.findByText(/Konto zostało usunięte/)).toBeVisible();
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(visit)).toBeNull();
    expect(localStorage.getItem(other)).toBe("other draft");
  } finally {
    localStorage.removeItem(key);
    localStorage.removeItem(other);
  }
});

it("returns to the password field when it does not confirm closing the account", async () => {
  vi.stubGlobal("fetch", async (url: string) =>
    url === accountPath + "/session"
      ? Response.json(signedIn)
      : new Response(null, { status: 422 }),
  );
  render(<PlayerAccountPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Usuń konto" }));
  const password = screen.getByLabelText("Obecne hasło");
  fireEvent.change(password, { target: { value: testPassword } });
  const close = screen.getByRole("button", { name: "Usuń konto na zawsze" });
  close.focus();
  fireEvent.click(close);
  expect(await screen.findByRole("alert")).toHaveTextContent("Obecne hasło jest nieprawidłowe.");
  expect(password).toHaveValue("");
  await waitFor(() => expect(password).toHaveFocus());
});

it("remembers a device only by choice and asks for confirmation before ending all sessions", async () => {
  let session: PlayerSession = signedOut;
  const requests = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === accountPath + "/session") return Response.json(session);
    if (init?.method !== "POST") return new Response(null, { status: 405 });
    session = url === accountPath + "/login" ? signedIn : signedOut;
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", requests);
  render(<PlayerAccountPage />);
  const remember = await screen.findByRole("checkbox", { name: /Zapamiętaj mnie/ });
  expect(remember).not.toBeChecked();
  fireEvent.click(remember);
  fireEvent.change(screen.getByLabelText("Adres e-mail"), {
    target: { value: signedIn.player.email },
  });
  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: testPassword } });
  fireEvent.click(screen.getByRole("button", { name: "Zaloguj się" }));
  const name = "Wyloguj ze wszystkich urządzeń";
  const logoutAll = await screen.findByRole("button", { name });
  await waitFor(() => expect(screen.getByRole("heading", { name: /^Cześć/ })).toHaveFocus());
  const login = requests.mock.calls.find(([url]) => url.endsWith("/login"))!;
  expect((login[1]?.body as URLSearchParams).get("rememberMe")).toBe("true");
  fireEvent.click(logoutAll);
  fireEvent.click(screen.getByRole("button", { name: "Anuluj" }));
  expect(requests.mock.calls.some(([url]) => url.endsWith("/logout-all"))).toBe(false);
  fireEvent.click(logoutAll);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
  expect(await screen.findByText("Wylogowano Cię ze wszystkich urządzeń.")).toBeInTheDocument();
  const logout = requests.mock.calls.find(([url]) => url.endsWith("/logout-all"))!;
  expect(submittedCsrf(logout[1])).toBe(signedIn.csrfToken);
  expect(screen.getByRole("checkbox", { name: /Zapamiętaj mnie/ })).not.toBeChecked();
});

it("keeps a wrong password generic, then uses the refreshed CSRF token to sign out", async () => {
  let session: PlayerSession = signedOut;
  const loginResponses = [401, 204];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `${accountPath}/session`) return Response.json(session);
    if (url === `${accountPath}/login` && init?.method === "POST") {
      const status = loginResponses.shift();
      if (status === 204) session = signedIn;
      return new Response(null, { status });
    }
    if (url === `${accountPath}/logout` && init?.method === "POST") {
      session = signedOut;
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);

  const login = await screen.findByRole("button", { name: "Zaloguj się" });
  fireEvent.change(screen.getByLabelText("Adres e-mail"), {
    target: { value: signedIn.player.email },
  });
  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: testPassword } });
  fireEvent.click(login);
  expect(await screen.findByRole("alert")).toHaveTextContent("Nieprawidłowy e-mail lub hasło.");
  expect(screen.getByLabelText("Hasło")).toHaveValue("");
  expect(screen.getByLabelText("Hasło")).toHaveAccessibleDescription(
    "Nieprawidłowy e-mail lub hasło.",
  );
  // The alert is committed before the effect that returns focus to the field.
  await waitFor(() => expect(screen.getByLabelText("Hasło")).toHaveFocus());

  fireEvent.change(screen.getByLabelText("Hasło"), { target: { value: testPassword } });
  fireEvent.click(login);
  expect(await screen.findByRole("heading", { name: "Cześć, Gracz testowy!" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Wyloguj się" }));
  expect(await screen.findByText("Wylogowano Cię.")).toBeInTheDocument();
  const [, loginRequest] = fetchMock.mock.calls.find(([url]) => url === `${accountPath}/login`)!;
  expect(submittedCsrf(loginRequest)).toBe(signedOut.csrfToken);
  expect(loginRequest?.body).toEqual(
    new URLSearchParams({
      username: signedIn.player.email,
      password: testPassword,
    }),
  );
  const [, logoutRequest] = fetchMock.mock.calls.find(([url]) => url === `${accountPath}/logout`)!;
  expect(submittedCsrf(logoutRequest)).toBe(signedIn.csrfToken);
  expect(screen.queryByText(signedIn.player.email)).not.toBeInTheDocument();
});

it("links invalid registration fields to their errors and clears them when switching form", async () => {
  const fetchMock = vi.fn(async () => Response.json(signedOut));
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);

  fireEvent.click(await screen.findByRole("button", { name: "Rejestracja" }));
  const email = screen.getByLabelText("Adres e-mail");
  const password = screen.getByLabelText("Hasło");
  const register = screen.getByRole("button", { name: "Załóż konto" });

  fireEvent.change(email, { target: { value: "niepoprawny-e-mail" } });
  fireEvent.click(register);
  expect(email).toHaveFocus();
  expect(email).toHaveAttribute("aria-invalid", "true");
  expect(email).toHaveAccessibleDescription("Podaj poprawny adres e-mail.");

  fireEvent.change(email, { target: { value: signedIn.player.email } });
  fireEvent.change(screen.getByLabelText("Nazwa gracza"), {
    target: { value: signedIn.player.displayName },
  });
  fireEvent.change(password, { target: { value: "krótkie" } });
  fireEvent.click(register);
  expect(email).not.toHaveAttribute("aria-invalid");
  expect(password).toHaveFocus();
  expect(password).toHaveAccessibleDescription(/Hasło musi mieć/);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Pokaż hasło" }));
  expect(password).toHaveAttribute("type", "text");
  expect(password).toHaveValue("krótkie");
  fireEvent.click(screen.getByRole("button", { name: "Ukryj hasło" }));
  expect(password).toHaveAttribute("type", "password");

  fireEvent.click(screen.getByRole("button", { name: "Logowanie" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Hasło")).toHaveValue("");
  expect(screen.getByLabelText("Hasło")).toHaveAttribute("type", "password");
});

it("checks password confirmation, handles an incorrect current password and returns to login after saving", async () => {
  let session: PlayerSession = signedIn;
  const changeStatuses = [422, 204];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `${accountPath}/session`) return Response.json(session);
    if (url === `${accountPath}/password` && init?.method === "POST") {
      const status = changeStatuses.shift();
      if (status === 204) session = signedOut;
      return new Response(null, { status });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);

  fireEvent.click(await screen.findByRole("button", { name: "Zmień hasło" }));
  const newPassword = " nowe 🏆 ";
  fireEvent.change(screen.getByLabelText("Obecne hasło"), { target: { value: "niepoprawne" } });
  fireEvent.change(screen.getByLabelText("Nowe hasło"), { target: { value: newPassword } });
  fireEvent.change(screen.getByLabelText("Powtórz nowe hasło"), { target: { value: "różne" } });
  const save = screen.getByRole("button", { name: "Zapisz nowe hasło" });
  fireEvent.click(save);
  expect(screen.getByRole("alert")).toHaveTextContent("Nowe hasła różnią się.");
  expect(screen.getByLabelText("Powtórz nowe hasło")).toHaveFocus();
  expect(screen.getByLabelText("Powtórz nowe hasło")).toHaveAccessibleDescription(
    /Nowe hasła różnią się/,
  );
  expect(fetchMock.mock.calls.some(([url]) => url === `${accountPath}/password`)).toBe(false);

  fireEvent.change(screen.getByLabelText("Powtórz nowe hasło"), { target: { value: newPassword } });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("Obecne hasło jest nieprawidłowe.");
  await waitFor(() => expect(screen.getByLabelText("Obecne hasło")).toHaveFocus());

  fireEvent.change(screen.getByLabelText("Obecne hasło"), { target: { value: testPassword } });
  fireEvent.click(save);
  expect(await screen.findByText(/Hasło zostało zmienione/)).toBeInTheDocument();
  expect(screen.getByLabelText("Adres e-mail")).toHaveValue(signedIn.player.email);
  expect(screen.getByLabelText("Hasło")).toHaveValue("");
  await waitFor(() => expect(screen.getByLabelText("Hasło")).toHaveFocus());

  const [, changeRequest] = fetchMock.mock.calls
    .filter(([url]) => url === `${accountPath}/password`)
    .at(-1)!;
  expect(submittedCsrf(changeRequest)).toBe(signedIn.csrfToken);
  expect(JSON.parse(String(changeRequest?.body))).toEqual({
    currentPassword: testPassword,
    newPassword,
  });
});

it("shows the disabled environment without exposing the account form", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  render(<PlayerAccountPage />);

  expect(await screen.findByText(/Logowanie jest teraz niedostępne/)).toBeInTheDocument();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

it("requests a reset link without exposing whether the account exists", async () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `${accountPath}/session`) return Response.json(signedOut);
    if (url === `${accountPath}/password-reset/request` && init?.method === "POST") {
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<PlayerAccountPage />);

  const forgot = await screen.findByRole("button", { name: "Nie pamiętam hasła" });
  fireEvent.change(screen.getByLabelText("Adres e-mail"), {
    target: { value: signedIn.player.email },
  });
  fireEvent.click(forgot);
  expect(screen.getByLabelText("Adres e-mail")).toHaveFocus();
  expect(screen.getByLabelText("Adres e-mail")).toHaveValue(signedIn.player.email);
  expect(screen.queryByLabelText("Hasło")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Wyślij link do ustawienia hasła" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Sprawdź pocztę i folder spam. Jeśli masz konto, użyj najnowszego linku do zmiany hasła.",
  );
  const [, request] = fetchMock.mock.calls.find(([url]) => url.endsWith("password-reset/request"))!;
  expect(submittedCsrf(request)).toBe(signedOut.csrfToken);
  expect(JSON.parse(String(request?.body))).toEqual({ email: signedIn.player.email });
});

it("removes the reset token from the address, then saves a password only after explicit confirmation", async () => {
  let session: PlayerSession = signedIn;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `${accountPath}/session`) return Response.json(session);
    if (url === `${accountPath}/password-reset/confirm` && init?.method === "POST") {
      session = signedOut;
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  window.history.replaceState(null, "", `/#konto?reset=${resetToken}`);
  render(
    <StrictMode>
      <PlayerAccountPage />
    </StrictMode>,
  );

  const save = await screen.findByRole("button", { name: "Zapisz nowe hasło" });
  expect(window.location.hash).toBe("#konto");
  expect(screen.queryByText(resetToken)).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);
  const newPassword = " nowe 🏆 ";
  fireEvent.change(screen.getByLabelText("Nowe hasło"), { target: { value: newPassword } });
  fireEvent.change(screen.getByLabelText("Powtórz nowe hasło"), { target: { value: "różne" } });
  fireEvent.click(save);
  expect(screen.getByRole("alert")).toHaveTextContent("Nowe hasła różnią się.");
  expect(fetchMock.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);

  fireEvent.change(screen.getByLabelText("Powtórz nowe hasło"), { target: { value: newPassword } });
  fireEvent.click(save);
  expect(await screen.findByText(/Nowe hasło zostało zapisane/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Zaloguj się" })).toBeInTheDocument();
  const [, confirm] = fetchMock.mock.calls.find(([url]) => url.endsWith("password-reset/confirm"))!;
  expect(submittedCsrf(confirm)).toBe(signedIn.csrfToken);
  expect(JSON.parse(String(confirm?.body))).toEqual({ token: resetToken, newPassword });
});

it("allows requesting another link after an expired or used token is rejected", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === `${accountPath}/session`
        ? Response.json(signedOut)
        : new Response(null, { status: 400 }),
    ),
  );
  render(<PlayerAccountPage />);
  await screen.findByRole("heading", { name: "Zaloguj się" });
  act(() => {
    window.history.replaceState(null, "", `/#konto?reset=${resetToken}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  fireEvent.change(screen.getByLabelText("Nowe hasło"), { target: { value: testPassword } });
  fireEvent.change(screen.getByLabelText("Powtórz nowe hasło"), {
    target: { value: testPassword },
  });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz nowe hasło" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("wygasł lub został już użyty");
  fireEvent.click(screen.getByRole("button", { name: "Poproś o nowy link" }));
  expect(screen.getByRole("heading", { name: "Odzyskaj dostęp" })).toBeInTheDocument();
  expect(window.location.hash).toBe("#konto");
});

it("shows readability settings to a visitor who is not signed in", async () => {
  vi.stubGlobal("fetch", async () => Response.json(signedOut));
  render(<PlayerAccountPage preferences={<p>Ustawienia testowe</p>} />);
  expect(await screen.findByLabelText("Hasło")).toBeInTheDocument();
  expect(screen.getByText("Ustawienia testowe")).toBeInTheDocument();
});

it("offers practice instead of account forms behind the read-only gateway", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json(signedOut, { headers: { "X-LMuML-Read-Only": "true" } }),
  );
  render(<PlayerAccountPage preferences={<p>Ustawienia testowe</p>} />);
  expect(await screen.findByRole("link", { name: "Wypróbuj typowanie" })).toHaveAttribute(
    "href",
    "?season=portfolio-2026&demo=1#typy",
  );
  expect(screen.queryByLabelText("Hasło")).toBeNull();
  expect(screen.getByText("Ustawienia testowe")).toBeInTheDocument();
});

it("unmounts the password confirmation before a delayed session check completes", async () => {
  let first = true;
  vi.stubGlobal("fetch", async () => {
    if (!first) return new Promise<Response>(() => {});
    first = false;
    return Response.json(signedIn);
  });
  render(<PlayerAccountPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Usuń konto" }));
  const password = await screen.findByLabelText("Obecne hasło");
  fireEvent.change(password, { target: { value: testPassword } });
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(password).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
});
