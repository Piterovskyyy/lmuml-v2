import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { LogOut, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import { HttpStatus } from "@/lib/http-status";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import { readPredictionReturnHash } from "@/lib/player-routes";
import {
  AccountAction,
  AccountMode,
  actionError,
  maximumNameLength,
  minimumNameLength,
} from "../account-presentation";
import {
  PlayerAccountError,
  playerAccountApi,
  type PlayerPasswordChange,
  type PlayerSession,
} from "../api/player-account";
import { isValidPlayerPassword, newPasswordError, passwordPolicyError } from "../password-policy";
import { consumePasswordResetLink } from "../password-reset-link";
import { PlayerPasswordForm } from "./PlayerPasswordForm";
import { PlayerCredentialsForm } from "./PlayerCredentialsForm";
import { PlayerPasswordResetForm } from "./PlayerPasswordResetForm";
import "../player-account.css";

type SessionState =
  { status: "loading" | "disabled" | "error" } | { status: "ready"; session: PlayerSession };
type Feedback = { kind: "error" | "success"; text: string; focusPassword?: true };

const playerNameError =
  "Nazwa gracza musi mieć od " +
  minimumNameLength +
  " do " +
  maximumNameLength +
  " znaków i nie może zawierać znaków sterujących.";

export function PlayerAccountPage() {
  const returnHash = readPredictionReturnHash(usePlayerHash());
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [mode, setMode] = useState<AccountMode>(AccountMode.Login);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [working, setWorking] = useState<AccountAction | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const pending = useRef(false);
  const focusOnReturn = useRef(false);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const loginModeButton = useRef<HTMLButtonElement>(null);
  const profileHeading = useRef<HTMLHeadingElement>(null);

  const loadSession = useCallback(async (signal?: AbortSignal) => {
    setState({ status: "loading" });
    try {
      const session = await playerAccountApi.session(signal);
      if (!signal?.aborted) setState({ status: "ready", session });
      return session;
    } catch (error) {
      if (!signal?.aborted) {
        setState({
          status:
            error instanceof PlayerAccountError && error.status === HttpStatus.NotFound
              ? "disabled"
              : "error",
        });
      }
      return null;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSession(controller.signal);
    return () => controller.abort();
  }, [loadSession]);

  useEffect(() => {
    function captureResetLink() {
      const token = consumePasswordResetLink();
      if (token === null) return;
      setResetToken(token);
      setFeedback(null);
    }
    captureResetLink();
    window.addEventListener("hashchange", captureResetLink);
    return () => window.removeEventListener("hashchange", captureResetLink);
  }, []);

  useEffect(() => {
    if (feedback?.focusPassword && !working) passwordField.current?.focus();
  }, [feedback, working]);

  useEffect(() => {
    if (mode === AccountMode.ForgotPassword && resetToken === null && state.status === "ready") {
      emailField.current?.focus();
    }
  }, [mode, resetToken, state.status]);

  useEffect(() => {
    if (
      !focusOnReturn.current ||
      working ||
      mode !== AccountMode.Login ||
      resetToken !== null ||
      state.status !== "ready"
    ) {
      return;
    }
    focusOnReturn.current = false;
    (state.session.authenticated ? profileHeading.current : loginModeButton.current)?.focus();
  }, [mode, resetToken, state, working]);

  function changeMode(next: AccountMode) {
    if (passwordField.current) passwordField.current.value = "";
    setMode(next);
    setResetToken(null);
    setFeedback(null);
  }

  function returnToAccount() {
    focusOnReturn.current = true;
    changeMode(AccountMode.Login);
  }

  async function submit(
    action: AccountAction,
    operation: () => Promise<Response>,
    onSuccess: () => void | Promise<void>,
  ) {
    if (pending.current) return;
    pending.current = true;
    setWorking(action);
    setFeedback(null);
    try {
      await operation();
      await onSuccess();
    } catch (error) {
      const status = error instanceof PlayerAccountError ? error.status : undefined;
      const passwordSessionMayHaveChanged =
        action === AccountAction.ChangePassword &&
        (status === HttpStatus.Unauthorized || status === HttpStatus.Conflict);
      if (status === HttpStatus.Forbidden || passwordSessionMayHaveChanged) {
        const refreshed = await loadSession();
        if (refreshed) {
          const passwordSessionEnded =
            action === AccountAction.ChangePassword && !refreshed.authenticated;
          let message = actionError(action, status);
          if (status === HttpStatus.Forbidden) message = "Odświeżono sesję. Spróbuj ponownie.";
          if (passwordSessionEnded) message = "Zaloguj się ponownie, aby zmienić hasło.";
          setFeedback({
            kind: "error",
            text: message,
            focusPassword: passwordSessionEnded ? true : undefined,
          });
        }
      } else {
        setFeedback({
          kind: "error",
          text: actionError(action, status),
          focusPassword:
            action === AccountAction.Login && status === HttpStatus.Unauthorized ? true : undefined,
        });
      }
    } finally {
      pending.current = false;
      setWorking(null);
    }
  }

  const session = state.status === "ready" ? state.session : null;
  const registering = mode === AccountMode.Register;
  const requestingReset = mode === AccountMode.ForgotPassword;
  const confirmingReset = resetToken !== null;
  const backLabel = session?.authenticated ? "Wróć do konta" : "Wróć do logowania";

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || pending.current) return;
    const normalizedEmail = email.trim();
    if (!normalizedEmail) return;
    if (requestingReset) {
      void submit(
        AccountAction.RequestPasswordReset,
        () => playerAccountApi.requestPasswordReset(session.csrfToken, normalizedEmail),
        () => {
          setFeedback({
            kind: "success",
            text: "Jeśli ten adres jest przypisany do konta, otrzymasz link do ustawienia nowego hasła. Sprawdź też folder spam.",
          });
        },
      );
      return;
    }
    if (session.authenticated) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const displayName = String(data.get("displayName") ?? "").trim();
    if (registering) {
      if (data.get("privacyNoticeRead") !== "on") {
        setFeedback({ kind: "error", text: "Potwierdź zapoznanie się z polityką prywatności." });
        return;
      }
      // Native length limits use UTF-16 units. The server validates Unicode code points.
      const nameLength = Array.from(displayName).length;
      if (
        nameLength < minimumNameLength ||
        nameLength > maximumNameLength ||
        /\p{Cc}/u.test(displayName)
      ) {
        setFeedback({
          kind: "error",
          text: playerNameError,
        });
        return;
      }
      if (!isValidPlayerPassword(password)) {
        setFeedback({
          kind: "error",
          text: passwordPolicyError,
        });
        return;
      }
    }
    if (!password) return;
    if (passwordField.current) passwordField.current.value = "";
    if (registering) {
      void submit(
        AccountAction.Register,
        () =>
          playerAccountApi.register(session.csrfToken, {
            email: normalizedEmail,
            displayName,
            password,
            privacyNoticeRead: true,
          }),
        () => {
          setEmail(normalizedEmail);
          setMode(AccountMode.Login);
          setFeedback({
            kind: "success",
            text: "Konto zostało utworzone. Zaloguj się, używając swojego hasła.",
            focusPassword: true,
          });
        },
      );
    } else {
      void submit(
        AccountAction.Login,
        () => playerAccountApi.login(session.csrfToken, normalizedEmail, password),
        async () => {
          const refreshed = await loadSession();
          if (refreshed && !refreshed.authenticated) {
            setFeedback({
              kind: "error",
              text: "Nie udało się rozpocząć sesji. Sprawdź ustawienia plików cookie i spróbuj ponownie.",
            });
          } else if (
            refreshed?.authenticated &&
            returnHash &&
            readPredictionReturnHash(window.location.hash) === returnHash
          ) {
            writePlayerHash(returnHash, true);
          }
        },
      );
    }
  }

  function confirmPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !resetToken || pending.current) return;
    const data = new FormData(event.currentTarget);
    const newPassword = String(data.get("newPassword") ?? "");
    const validationError = newPasswordError(newPassword, data.get("repeatPassword"));
    if (validationError) {
      setFeedback({ kind: "error", text: validationError });
      return;
    }
    void submit(
      AccountAction.ConfirmPasswordReset,
      () => playerAccountApi.confirmPasswordReset(session.csrfToken, resetToken, newPassword),
      async () => {
        const refreshed = await loadSession();
        focusOnReturn.current = refreshed !== null;
        setResetToken((activeToken) => (activeToken === resetToken ? null : activeToken));
        setMode(AccountMode.Login);
        setFeedback({
          kind: "success",
          text: refreshed?.authenticated
            ? "Nowe hasło zostało zapisane."
            : "Nowe hasło zostało zapisane. Zaloguj się nowym hasłem.",
        });
      },
    );
  }

  function changePassword(change: PlayerPasswordChange) {
    if (!session?.authenticated || pending.current) return;
    setEmail(session.player.email);
    setMode(AccountMode.Login);
    void submit(
      AccountAction.ChangePassword,
      () => playerAccountApi.changePassword(session.csrfToken, change),
      async () => {
        const refreshed = await loadSession();
        setFeedback({
          kind: "success",
          text: refreshed?.authenticated
            ? "Hasło zostało zmienione."
            : "Hasło zostało zmienione. Zaloguj się nowym hasłem.",
          focusPassword: refreshed?.authenticated === false ? true : undefined,
        });
      },
    );
  }

  function signOut() {
    if (!session?.authenticated) return;
    void submit(
      AccountAction.Logout,
      () => playerAccountApi.logout(session.csrfToken),
      async () => {
        const refreshed = await loadSession();
        if (refreshed?.authenticated) {
          setFeedback({ kind: "error", text: actionError(AccountAction.Logout) });
        } else if (refreshed) {
          setEmail("");
          setMode(AccountMode.Login);
          setFeedback({ kind: "success", text: "Wylogowano Cię." });
        }
      },
    );
  }

  return (
    <main
      tabIndex={-1}
      className="page-container player-account"
      aria-labelledby="player-account-title"
    >
      <header className="player-account-header">
        <p className="section-kicker">
          <span className="line-accent" aria-hidden="true" /> Strefa gracza
        </p>
        <h1 id="player-account-title">
          Twoje <span>konto.</span>
        </h1>
        <p className="player-account-intro">Typowanie meczów w gronie znajomych.</p>
      </header>
      <div className="player-account-panel">
        {session && !session.authenticated && !confirmingReset && !requestingReset && (
          <div className="player-account-modes" role="group" aria-label="Opcje konta">
            <Button
              ref={loginModeButton}
              type="button"
              variant="ghost"
              aria-pressed={mode === AccountMode.Login}
              disabled={!!working}
              onClick={() => mode !== AccountMode.Login && changeMode(AccountMode.Login)}
            >
              Logowanie
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-pressed={mode === AccountMode.Register}
              disabled={!!working}
              onClick={() => mode !== AccountMode.Register && changeMode(AccountMode.Register)}
            >
              Rejestracja
            </Button>
          </div>
        )}
        <div className="player-account-content">
          {feedback && (
            <p
              className="player-account-feedback"
              data-kind={feedback.kind}
              role={feedback.kind === "error" ? "alert" : "status"}
            >
              {feedback.text}
            </p>
          )}
          {state.status === "loading" && <p role="status">Sprawdzam sesję…</p>}
          {state.status === "disabled" && <p>Logowanie graczy jest wyłączone w tym środowisku.</p>}
          {state.status === "error" && (
            <>
              <p role="alert">Nie udało się sprawdzić sesji. Spróbuj ponownie.</p>
              <Button type="button" variant="outline" onClick={() => void loadSession()}>
                {commonCopy.retry}
              </Button>
            </>
          )}
          {session && confirmingReset && (
            <PlayerPasswordResetForm
              validLink={Boolean(resetToken)}
              disabled={!!working}
              saving={working === AccountAction.ConfirmPasswordReset}
              onSave={confirmPasswordReset}
              onRequestLink={() => changeMode(AccountMode.ForgotPassword)}
              onCancel={returnToAccount}
              backLabel={backLabel}
            />
          )}
          {session?.authenticated && !confirmingReset && !requestingReset && (
            <section className="player-account-details" aria-labelledby="player-account-profile">
              <div className="player-account-profile">
                <span className="player-account-avatar">
                  <UserRound aria-hidden="true" />
                </span>
                <div>
                  <h2 ref={profileHeading} id="player-account-profile" tabIndex={-1}>
                    Cześć, {session.player.displayName}!
                  </h2>
                  <p>{session.player.email}</p>
                </div>
              </div>
              <div className="player-account-details-actions">
                {returnHash && (
                  <Button asChild variant="outline">
                    <a href={returnHash}>Wróć do rundy</a>
                  </Button>
                )}
                <PlayerPasswordForm
                  email={session.player.email}
                  disabled={!!working}
                  saving={working === AccountAction.ChangePassword}
                  onSave={changePassword}
                />
                <Button type="button" variant="ghost" disabled={!!working} onClick={signOut}>
                  <LogOut aria-hidden="true" />
                  {working === AccountAction.Logout ? "Wylogowywanie…" : "Wyloguj się"}
                </Button>
              </div>
            </section>
          )}
          {session && !confirmingReset && (!session.authenticated || requestingReset) && (
            <PlayerCredentialsForm
              mode={mode}
              working={working}
              email={email}
              onEmailChange={setEmail}
              emailField={emailField}
              passwordField={passwordField}
              onSubmit={submitForm}
              onForgotPassword={() => changeMode(AccountMode.ForgotPassword)}
              onCancel={returnToAccount}
              backLabel={backLabel}
            />
          )}
        </div>
      </div>
    </main>
  );
}
