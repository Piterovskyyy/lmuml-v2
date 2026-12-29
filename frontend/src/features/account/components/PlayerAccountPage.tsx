import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { commonCopy } from "@/lib/common-copy";
import { HttpStatus } from "@/lib/http-status";
import { LoginLimitError } from "@/lib/login-limit";
import { useKeptFocus } from "@/lib/use-kept-focus";
import { useLoginCooldown } from "@/lib/use-login-cooldown";
import { usePlayerHash, writePlayerHash } from "@/lib/player-location";
import { opensRegistration, readPredictionReturnHash } from "@/lib/player-routes";
import { AccountField, type AccountFieldIssue, type AccountFormFeedback } from "../account-field";
import {
  AccountAction,
  AccountMode,
  actionError,
  actionFieldIssue,
  maximumNameLength,
  minimumNameLength,
} from "../account-presentation";
import { PlayerAccountError, playerAccountApi, type PlayerSession } from "../api/player-account";
import { isValidPlayerPassword, newPasswordError, passwordPolicyError } from "../password-policy";
import { consumePasswordResetLink } from "../password-reset-link";
import { PlayerPasswordForm } from "./PlayerPasswordForm";
import { PlayerCredentialsForm } from "./PlayerCredentialsForm";
import { clearPlayerDrafts, hasPlayerDrafts } from "@/features/predictions/model/round-draft-store";
import { clearLastVisit } from "@/features/home/model/last-visit";
import { PracticeNotice } from "./PracticeNotice";
import { CloseAccountDialog } from "./CloseAccountDialog";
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
  " znaków. Nie używaj znaków niewidocznych.";

export function PlayerAccountPage({ preferences }: { preferences?: ReactNode }) {
  const hash = usePlayerHash();
  const returnHash = readPredictionReturnHash(hash);
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const [checkingProfile, setCheckingProfile] = useState(false);
  const [mode, setMode] = useState<AccountMode>(() =>
    opensRegistration(hash) ? AccountMode.Register : AccountMode.Login,
  );
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const cooldown = useLoginCooldown(email);
  const [working, setWorking] = useState<AccountAction | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [fieldIssue, setFieldIssue] = useState<AccountFieldIssue | null>(null);
  const pending = useRef(false);
  const focusOnReturn = useRef(false);
  const emailField = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const loginModeButton = useRef<HTMLButtonElement>(null);
  const profileHeading = useRef<HTMLHeadingElement>(null);
  const profile = useRef<HTMLElement>(null);
  useKeptFocus(profile, !checkingProfile);

  const loadSession = useCallback(async (signal?: AbortSignal, keepForm = false) => {
    if (!keepForm) setState({ status: "loading" });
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
      setFieldIssue(null);
    }
    captureResetLink();
    window.addEventListener("hashchange", captureResetLink);
    return () => window.removeEventListener("hashchange", captureResetLink);
  }, []);

  useEffect(() => {
    if (!feedback || working) return;
    if (feedback.focusPassword) passwordField.current?.focus({ preventScroll: true });
    notice.current?.scrollIntoView?.({ block: "nearest" });
  }, [feedback, working]);

  useEffect(() => {
    if (!fieldIssue || working) return;
    const control = formRef.current?.elements.namedItem(fieldIssue.field);
    if (control instanceof HTMLInputElement) control.focus();
  }, [fieldIssue, working]);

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
    setFieldIssue(null);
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
    setFieldIssue(null);
    try {
      await operation();
      await onSuccess();
    } catch (error) {
      if (error instanceof LoginLimitError) {
        if (passwordField.current) passwordField.current.value = "";
        cooldown.start(error.seconds);
        return;
      }
      const status = error instanceof PlayerAccountError ? error.status : undefined;
      const passwordSessionMayHaveChanged =
        action === AccountAction.ChangePassword &&
        (status === HttpStatus.Unauthorized || status === HttpStatus.Conflict);
      if (status === HttpStatus.Forbidden || passwordSessionMayHaveChanged) {
        // An expired token should not clear a completed sign-in or registration form.
        const refreshed = await loadSession(undefined, !session?.authenticated);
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
        const issue = actionFieldIssue(action, status);
        if (issue) {
          if (action === AccountAction.Login && passwordField.current) {
            passwordField.current.value = "";
          }
          setFieldIssue(issue);
        } else {
          setFeedback({ kind: "error", text: actionError(action, status) });
        }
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

  useEffect(() => {
    if (!session?.authenticated || working || confirmingReset || requestingReset) return;
    let check: AbortController | undefined;
    async function verifyProfile() {
      check?.abort();
      if (pending.current) return;
      setCheckingProfile(true);
      if (document.hidden) return;
      check = new AbortController();
      const { signal } = check;
      try {
        const current = await playerAccountApi.session(signal);
        if (signal.aborted) return;
        if (!current.authenticated || current.player.id !== session?.player?.id) {
          setEmail("");
          setFieldIssue(null);
          setFeedback(
            current.authenticated
              ? null
              : {
                  kind: "error",
                  text: "Sesja zakończona. Zaloguj się ponownie.",
                },
          );
        }
        setState({ status: "ready", session: current });
      } catch {
        if (!signal.aborted) setState({ status: "error" });
      } finally {
        if (!signal.aborted) setCheckingProfile(false);
      }
    }
    document.addEventListener("visibilitychange", verifyProfile);
    return () => {
      check?.abort();
      document.removeEventListener("visibilitychange", verifyProfile);
    };
  }, [session, working, confirmingReset, requestingReset]);

  const formFeedback: AccountFormFeedback = {
    formRef,
    issue: fieldIssue,
    onChange(event) {
      if (!(event.target instanceof HTMLInputElement) || !fieldIssue) return;
      const field = event.target.name;
      const revisesLoginEmail =
        mode === AccountMode.Login &&
        fieldIssue.field === AccountField.Password &&
        field === AccountField.Email;
      const revisesPasswordConfirmation =
        fieldIssue.field === AccountField.RepeatPassword && field === AccountField.NewPassword;
      if (field === fieldIssue.field || revisesLoginEmail || revisesPasswordConfirmation) {
        setFieldIssue(null);
      }
    },
  };

  function showFieldIssue(issue: AccountFieldIssue) {
    setFeedback(null);
    setFieldIssue(issue);
  }

  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || pending.current) return;
    if (mode === AccountMode.Login && cooldown.label) return;
    const normalizedEmail = email.trim();
    if (!normalizedEmail || emailField.current?.validity.typeMismatch) {
      showFieldIssue({ field: AccountField.Email, message: "Podaj poprawny adres e-mail." });
      return;
    }
    if (requestingReset) {
      void submit(
        AccountAction.RequestPasswordReset,
        () => playerAccountApi.requestPasswordReset(session.csrfToken, normalizedEmail),
        () => {
          setFeedback({
            kind: "success",
            text: "Sprawdź pocztę i folder spam. Jeśli masz konto, użyj najnowszego linku do zmiany hasła. Kolejna prośba może nie wysłać nowej wiadomości.",
          });
        },
      );
      return;
    }
    if (session.authenticated) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get(AccountField.Password) ?? "");
    const displayName = String(data.get(AccountField.DisplayName) ?? "").trim();
    if (registering) {
      // Native length limits use UTF-16 units. The server validates Unicode code points.
      const nameLength = Array.from(displayName).length;
      if (
        nameLength < minimumNameLength ||
        nameLength > maximumNameLength ||
        /\p{Cc}/u.test(displayName)
      ) {
        showFieldIssue({ field: AccountField.DisplayName, message: playerNameError });
        return;
      }
      if (!isValidPlayerPassword(password)) {
        showFieldIssue({ field: AccountField.Password, message: passwordPolicyError });
        return;
      }
      if (data.get(AccountField.PrivacyNotice) !== "on") {
        showFieldIssue({
          field: AccountField.PrivacyNotice,
          message: "Potwierdź zapoznanie się z polityką prywatności.",
        });
        return;
      }
    }
    if (!password) {
      showFieldIssue({ field: AccountField.Password, message: "Wpisz hasło do konta." });
      return;
    }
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
        () =>
          playerAccountApi.login(
            session.csrfToken,
            normalizedEmail,
            password,
            data.get(AccountField.RememberMe) === "on",
          ),
        async () => {
          const refreshed = await loadSession();
          focusOnReturn.current = refreshed !== null;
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
    const newPassword = String(data.get(AccountField.NewPassword) ?? "");
    const issue = newPasswordError(newPassword, data.get(AccountField.RepeatPassword));
    if (issue) {
      showFieldIssue(issue);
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

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.authenticated || pending.current) return;
    const data = new FormData(event.currentTarget);
    const currentPassword = String(data.get(AccountField.CurrentPassword) ?? "");
    const newPassword = String(data.get(AccountField.NewPassword) ?? "");
    if (!currentPassword) {
      showFieldIssue({ field: AccountField.CurrentPassword, message: "Wpisz obecne hasło." });
      return;
    }
    const issue = newPasswordError(newPassword, data.get(AccountField.RepeatPassword));
    if (issue) {
      showFieldIssue(issue);
      return;
    }
    setEmail(session.player.email);
    setMode(AccountMode.Login);
    void submit(
      AccountAction.ChangePassword,
      () => playerAccountApi.changePassword(session.csrfToken, { currentPassword, newPassword }),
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

  function signOut(action: AccountAction.Logout | AccountAction.LogoutAll) {
    if (!session?.authenticated) return;
    const everywhere = action === AccountAction.LogoutAll;
    void submit(
      action,
      () =>
        everywhere
          ? playerAccountApi.logoutAll(session.csrfToken)
          : playerAccountApi.logout(session.csrfToken),
      async () => {
        clearPlayerDrafts(session.player.id);
        clearLastVisit(session.player.id);
        const refreshed = await loadSession();
        if (refreshed?.authenticated) {
          setFeedback({ kind: "error", text: actionError(action) });
        } else if (refreshed) {
          setEmail("");
          setMode(AccountMode.Login);
          setFeedback({
            kind: "success",
            text: everywhere ? "Wylogowano Cię ze wszystkich urządzeń." : "Wylogowano Cię.",
          });
        }
      },
    );
  }

  if (session?.readOnly) {
    return (
      <main className="page-container player-account" tabIndex={-1}>
        <h1 className="text-4xl font-bold">Konto</h1>
        <div className="player-account-panel">
          <PracticeNotice />
        </div>
        {preferences && <div className="player-account-panel">{preferences}</div>}
      </main>
    );
  }

  return (
    <main
      tabIndex={-1}
      className="page-container player-account"
      aria-labelledby="player-account-title"
    >
      <header className="player-account-header">
        <h1 id="player-account-title" className="page-title">
          Twoje konto
        </h1>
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
              ref={notice}
              className="player-account-feedback"
              data-kind={feedback.kind}
              role={feedback.kind === "error" ? "alert" : "status"}
            >
              {feedback.text}
            </p>
          )}
          {(state.status === "loading" || checkingProfile) && <p role="status">Sprawdzam sesję…</p>}
          {state.status === "disabled" && <p>Logowanie jest teraz niedostępne.</p>}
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
              {...formFeedback}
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
            <section
              ref={profile}
              key={session.player.id}
              hidden={checkingProfile}
              className="player-account-details"
              aria-labelledby="player-account-profile"
            >
              <div className="player-account-profile">
                <h2 ref={profileHeading} id="player-account-profile" tabIndex={-1}>
                  Cześć, {session.player.displayName}!
                </h2>
                <p>{session.player.email}</p>
              </div>
              <div className="player-account-details-actions">
                {returnHash && (
                  <Button asChild variant="outline">
                    <a href={returnHash}>Wróć do rundy</a>
                  </Button>
                )}
                <PlayerPasswordForm
                  {...formFeedback}
                  email={session.player.email}
                  disabled={!!working}
                  saving={working === AccountAction.ChangePassword}
                  onSave={changePassword}
                  onClose={() => setFieldIssue(null)}
                />
                {!checkingProfile &&
                  (hasPlayerDrafts(session.player.id) ? (
                    <ConfirmAction
                      label="Wyloguj się"
                      title="Wylogować się i usunąć szkice?"
                      description="Niezapisane typy z tej przeglądarki znikną. Wróć do Moich typów, jeśli chcesz je zapisać."
                      icon={<LogOut aria-hidden="true" />}
                      busy={!!working}
                      onConfirm={() => signOut(AccountAction.Logout)}
                    />
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!!working}
                      onClick={() => signOut(AccountAction.Logout)}
                    >
                      <LogOut aria-hidden="true" />
                      {working === AccountAction.Logout ? "Wylogowywanie…" : "Wyloguj się"}
                    </Button>
                  ))}
                {!checkingProfile && (
                  <ConfirmAction
                    label="Wyloguj ze wszystkich urządzeń"
                    title="Wylogować się wszędzie?"
                    description="Zakończysz wszystkie sesje, także w tej przeglądarce. Niezapisane szkice z tej przeglądarki znikną. Przy następnym logowaniu trzeba będzie podać hasło."
                    triggerVariant="ghost"
                    busy={!!working}
                    onConfirm={() => signOut(AccountAction.LogoutAll)}
                  />
                )}
                {!checkingProfile && (
                  <CloseAccountDialog
                    session={session}
                    disabled={!!working}
                    onFinish={(closed) => {
                      setEmail("");
                      setMode(AccountMode.Login);
                      setFieldIssue(null);
                      setFeedback(
                        closed
                          ? {
                              kind: "success",
                              text: "Konto zostało usunięte. Wyniki pozostają pod losową nazwą.",
                            }
                          : {
                              kind: "error",
                              text: "Sesja się zmieniła. Sprawdź konto przed ponowną próbą.",
                            },
                      );
                      void loadSession();
                    }}
                  />
                )}
              </div>
            </section>
          )}
          {session && !confirmingReset && (!session.authenticated || requestingReset) && (
            <PlayerCredentialsForm
              key={mode}
              {...formFeedback}
              cooldownLabel={mode === AccountMode.Login ? cooldown.label : null}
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
      {preferences && <div className="player-account-panel">{preferences}</div>}
    </main>
  );
}
