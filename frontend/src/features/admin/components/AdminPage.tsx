import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { LogOut } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HttpStatus } from "@/lib/http-status";
import { LoginLimitError } from "@/lib/login-limit";
import { loginLimitMessage, useLoginCooldown } from "@/lib/use-login-cooldown";
import { ADMIN_USERNAME, AdminApiError, adminApi, type AdminSession } from "../api/admin-rounds";
import { noChoices, RoundsWorkspace } from "./RoundsWorkspace";
import "../admin.css";

enum AdminSessionStatus {
  Loading = "loading",
  Ready = "ready",
  Error = "error",
}

type AdminSessionState =
  | { status: AdminSessionStatus.Loading }
  | { status: AdminSessionStatus.Ready; session: AdminSession }
  | { status: AdminSessionStatus.Error; message: string };

const panelTitle = "Panel administratora";

export default function AdminPage() {
  const [state, setState] = useState<AdminSessionState>({ status: AdminSessionStatus.Loading });
  const [operationError, setOperationError] = useState("");
  const [working, setWorking] = useState(false);
  // Checking the session unmounts the workspace, so its choices live here.
  const [choices, setChoices] = useState(noChoices);
  const cooldown = useLoginCooldown(ADMIN_USERNAME);
  const sessionRead = useRef<AbortController | null>(null);
  const pendingAction = useRef(false);
  const session = state.status === AdminSessionStatus.Ready ? state.session : null;
  const sessionError = state.status === AdminSessionStatus.Error ? state.message : operationError;

  const loadSession = useCallback(async () => {
    sessionRead.current?.abort();
    const controller = new AbortController();
    sessionRead.current = controller;
    setOperationError("");
    setState({ status: AdminSessionStatus.Loading });
    try {
      const session = await adminApi.session(controller.signal);
      if (controller.signal.aborted) return null;
      setState({ status: AdminSessionStatus.Ready, session });
      return session;
    } catch (error) {
      if (controller.signal.aborted) return null;
      setState({
        status: AdminSessionStatus.Error,
        message:
          error instanceof AdminApiError && error.status === HttpStatus.NotFound
            ? "Panel administratora jest wyłączony w tym środowisku."
            : "Nie udało się sprawdzić sesji. Spróbuj ponownie.",
      });
      return null;
    }
  }, []);

  const sessionExpired = useCallback(
    async (lostOperation = "") => {
      const current = await loadSession();
      if (!current) return;
      setOperationError(
        (current.authenticated
          ? [lostOperation, "Spróbuj ponownie."]
          : ["Sesja wygasła.", lostOperation, "Zaloguj się ponownie."]
        )
          .filter(Boolean)
          .join(" "),
      );
    },
    [loadSession],
  );

  useEffect(() => {
    document.title = panelTitle + " · LMuML";
    void loadSession();
    return () => sessionRead.current?.abort();
  }, [loadSession]);

  async function changeSession(operation: () => Promise<Response>, failureMessage: string) {
    if (pendingAction.current) return;
    pendingAction.current = true;
    setWorking(true);
    setOperationError("");
    try {
      await operation();
      if (!sessionRead.current?.signal.aborted) await loadSession();
    } catch (error) {
      if (sessionRead.current?.signal.aborted) return;
      if (error instanceof LoginLimitError) {
        cooldown.start(error.seconds);
      } else if (error instanceof AdminApiError && error.status === HttpStatus.Forbidden) {
        if (await loadSession()) setOperationError("Sesja wygasła. Spróbuj ponownie.");
      } else {
        setOperationError(failureMessage);
      }
    } finally {
      pendingAction.current = false;
      setWorking(false);
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || working || cooldown.label) return;
    const form = event.currentTarget;
    const password = new FormData(form).get("password");
    if (typeof password !== "string" || !password) return;
    form.reset();
    void changeSession(
      () => adminApi.login(session.csrfToken, password),
      "Logowanie nie powiodło się. Sprawdź hasło i spróbuj ponownie.",
    );
  }

  return (
    <main className="page-container admin-page" aria-labelledby="admin-title">
      <header className="admin-header">
        <a className="brand" href="/" aria-label="LMuML — wróć do aplikacji">
          <BrandMark />
          <span>LMuML</span>
        </a>
        {session?.authenticated && (
          <Button
            type="button"
            variant="outline"
            disabled={working}
            onClick={() =>
              void changeSession(
                () => adminApi.logout(session.csrfToken),
                "Nie udało się wylogować. Spróbuj ponownie.",
              )
            }
          >
            <LogOut aria-hidden="true" /> Wyloguj się
          </Button>
        )}
      </header>
      <h1 id="admin-title">{panelTitle}</h1>
      {sessionError && (
        <p className="admin-error" role="alert">
          {sessionError}
        </p>
      )}
      {state.status === AdminSessionStatus.Loading ? (
        <p role="status">Sprawdzam dostęp do panelu…</p>
      ) : session?.authenticated ? (
        <RoundsWorkspace
          csrfToken={session.csrfToken}
          choices={choices}
          onChoicesChange={setChoices}
          onSessionExpired={sessionExpired}
        />
      ) : session ? (
        <form className="admin-panel admin-login" onSubmit={login}>
          <h2>Zaloguj się do panelu</h2>
          <label className="admin-field">
            Nazwa użytkownika
            <Input name="username" autoComplete="username" value={ADMIN_USERNAME} readOnly />
          </label>
          <label className="admin-field">
            Hasło administratora
            <Input name="password" type="password" autoComplete="current-password" required />
          </label>
          {cooldown.label && (
            <p className="admin-error" role="alert">
              {loginLimitMessage}
            </p>
          )}
          <Button
            type="submit"
            className={cooldown.label ? "disabled:opacity-80" : undefined}
            disabled={working || !!cooldown.label}
          >
            {cooldown.label ?? (working ? "Logowanie…" : "Zaloguj się")}
          </Button>
        </form>
      ) : (
        <Button type="button" variant="outline" onClick={() => void loadSession()}>
          Sprawdź ponownie
        </Button>
      )}
    </main>
  );
}
