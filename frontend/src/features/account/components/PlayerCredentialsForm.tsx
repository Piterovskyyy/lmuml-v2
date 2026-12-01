import type { FormEventHandler, RefObject } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AccountMode,
  accountForms,
  maximumNameLength,
  type AccountAction,
} from "../account-presentation";
import { maximumPasswordLength, passwordLengthHint } from "../password-policy";
import { PlayerPrivacyNotice } from "./PlayerPrivacyNotice";

type PlayerCredentialsFormProps = {
  mode: AccountMode;
  working: AccountAction | null;
  email: string;
  onEmailChange: (email: string) => void;
  emailField: RefObject<HTMLInputElement | null>;
  passwordField: RefObject<HTMLInputElement | null>;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onForgotPassword: () => void;
  onCancel: () => void;
  backLabel: string;
};

export function PlayerCredentialsForm({
  mode,
  working,
  email,
  onEmailChange,
  emailField,
  passwordField,
  onSubmit,
  onForgotPassword,
  onCancel,
  backLabel,
}: PlayerCredentialsFormProps) {
  const registering = mode === AccountMode.Register;
  const requestingReset = mode === AccountMode.ForgotPassword;
  const accountForm = accountForms[mode];
  const disabled = working !== null;

  return (
    <form
      className="player-account-form"
      onSubmit={onSubmit}
      aria-labelledby="player-account-form-title"
    >
      <div className="player-account-form-heading">
        <h2 id="player-account-form-title">{accountForm.title}</h2>
        <p>{accountForm.description}</p>
      </div>
      <label>
        Adres e-mail
        <Input
          ref={emailField}
          name="email"
          type="email"
          autoComplete={mode === AccountMode.Login ? "username" : "email"}
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          maxLength={254}
          required
          disabled={disabled}
        />
      </label>
      {registering && (
        <label>
          Nazwa gracza
          <Input
            name="displayName"
            autoComplete="nickname"
            maxLength={maximumNameLength * 2}
            required
            disabled={disabled}
          />
        </label>
      )}
      {!requestingReset && (
        <div className="player-account-password-field">
          <label htmlFor="player-password">Hasło</label>
          <Input
            ref={passwordField}
            id="player-password"
            name="password"
            type="password"
            autoComplete={registering ? "new-password" : "current-password"}
            maxLength={maximumPasswordLength * 2}
            aria-describedby={registering ? "player-password-hint" : undefined}
            required
            disabled={disabled}
          />
          {mode === AccountMode.Login && (
            <Button
              className="player-account-forgot"
              type="button"
              variant="link"
              disabled={disabled}
              onClick={onForgotPassword}
            >
              Nie pamiętam hasła
            </Button>
          )}
          {registering && <p id="player-password-hint">{passwordLengthHint}</p>}
        </div>
      )}
      {registering && <PlayerPrivacyNotice disabled={disabled} />}
      <div className="player-account-form-actions">
        <Button type="submit" disabled={disabled}>
          {working === accountForm.action ? accountForm.pending : accountForm.submit}
          <ArrowRight aria-hidden="true" />
        </Button>
        {requestingReset && (
          <Button
            className="player-account-back"
            type="button"
            variant="ghost"
            disabled={disabled}
            onClick={onCancel}
          >
            <ArrowLeft aria-hidden="true" /> {backLabel}
          </Button>
        )}
      </div>
    </form>
  );
}
