import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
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
