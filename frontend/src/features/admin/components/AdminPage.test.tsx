import { StrictMode } from "react";
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminPage from "./AdminPage";

afterEach(() => vi.unstubAllGlobals());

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
