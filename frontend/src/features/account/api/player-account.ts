import { z } from "zod";
import { checkLoginLimit } from "@/lib/login-limit";
import { notifySessionChange } from "./session-changes";

const csrfToken = z.string().min(1);
const playerSchema = z.object({
  id: z.guid(),
  displayName: z.string().min(1),
  email: z.string().min(1),
});
const sessionSchema = z.discriminatedUnion("authenticated", [
  z.object({ authenticated: z.literal(false), csrfToken, player: z.null() }),
  z.object({ authenticated: z.literal(true), csrfToken, player: playerSchema }),
]);

export type PlayerSession = z.infer<typeof sessionSchema> & { readOnly?: boolean };
export type PlayerRegistration = {
  email: string;
  displayName: string;
  password: string;
  privacyNoticeRead: true;
};
export type PlayerPasswordChange = {
  currentPassword: string;
  newPassword: string;
};

export class PlayerAccountError extends Error {
  constructor(readonly status: number) {
    super("Nie udało się wykonać operacji na koncie.");
  }
}

async function request(
  path:
    | "session"
    | "login"
    | "register"
    | "account/close"
    | "password"
    | "password-reset/request"
    | "password-reset/confirm"
    | "logout"
    | "logout-all",
  options?: RequestInit,
) {
  const timeout = AbortSignal.timeout(12_000);
  const response = await fetch(`/api/v1/player/${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    ...options,
    signal: options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
  if (path === "login") checkLoginLimit(response);
  if (!response.ok) throw new PlayerAccountError(response.status);
  if (
    path === "login" ||
    path === "logout" ||
    path === "logout-all" ||
    path === "account/close" ||
    path === "password" ||
    path === "password-reset/confirm"
  )
    notifySessionChange();
  return response;
}

export const playerAccountApi = {
  async session(signal?: AbortSignal): Promise<PlayerSession> {
    const response = await request("session", { headers: { Accept: "application/json" }, signal });
    const session = sessionSchema.parse(await response.json());
    return response.headers.get("X-LMuML-Read-Only") === "true"
      ? { ...session, readOnly: true }
      : session;
  },
  login(token: string, email: string, password: string, rememberMe = false) {
    const body = new URLSearchParams({ username: email, password });
    if (rememberMe) body.set("rememberMe", "true");
    return request("login", {
      method: "POST",
      headers: { "X-CSRF-TOKEN": token },
      body,
    });
  },
  register(token: string, registration: PlayerRegistration) {
    return request("register", {
      method: "POST",
      headers: { "X-CSRF-TOKEN": token, "Content-Type": "application/json" },
      body: JSON.stringify(registration),
    });
  },
  changePassword(token: string, change: PlayerPasswordChange) {
    return request("password", {
      method: "POST",
      headers: { "X-CSRF-TOKEN": token, "Content-Type": "application/json" },
      body: JSON.stringify(change),
    });
  },
  closeAccount(token: string, expectedPlayerId: string, currentPassword: string) {
    return request("account/close", {
      method: "POST",
      headers: { "X-CSRF-TOKEN": token, "Content-Type": "application/json" },
      body: JSON.stringify({ expectedPlayerId, currentPassword }),
    });
  },
  requestPasswordReset(csrf: string, email: string) {
    return request("password-reset/request", {
      method: "POST",
      headers: { "X-CSRF-TOKEN": csrf, "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
  },
  confirmPasswordReset(csrf: string, token: string, newPassword: string) {
    return request("password-reset/confirm", {
      method: "POST",
      headers: { "X-CSRF-TOKEN": csrf, "Content-Type": "application/json" },
      body: JSON.stringify({ token, newPassword }),
    });
  },
  logout(token: string) {
    return request("logout", { method: "POST", headers: { "X-CSRF-TOKEN": token } });
  },
  logoutAll(token: string) {
    return request("logout-all", { method: "POST", headers: { "X-CSRF-TOKEN": token } });
  },
};
